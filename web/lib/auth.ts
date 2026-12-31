/**
 * Login with Amazon Cognito. The browser sends the email and password straight to Cognito over HTTPS
 * and gets back a signed token, which every dashboard request then carries. Our own API never sees
 * the password.
 *
 * The token lasts an hour and lives in sessionStorage, so closing the tab logs out. There is no
 * refresh token to steal, at the price of logging in again after an hour.
 */
type Config = { userPoolClientId: string; authUrl: string }
type Session = { token: string; expiresAt: number }

const STORAGE_KEY = "session"
const PROBLEM_KEY = "login-problem"

export type LoginResult =
  | { status: "done" }
  | { status: "new-password"; session: string }
  | { status: "error"; message: string }

let config: Promise<Config> | undefined

/** Written by the CDK stack at deploy time, because the login service does not exist until then. */
function loadConfig() {
  config ??= fetch("/config.json").then((response) => {
    if (!response.ok) throw new Error("config.json is missing")
    return response.json()
  })
  config.catch(() => (config = undefined)) // Try again next time
  return config
}

async function callCognito(action: string, body: object): Promise<LoginResult> {
  try {
    const { userPoolClientId, authUrl } = await loadConfig()
    const response = await fetch(authUrl, {
      method: "POST",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `AWSCognitoIdentityProviderService.${action}`,
      },
      body: JSON.stringify({ ClientId: userPoolClientId, ...body }),
    })
    const data = await response.json()
    if (!response.ok) return { status: "error", message: explain(String(data.__type ?? ""), String(data.message ?? "")) }
    if (data.ChallengeName === "NEW_PASSWORD_REQUIRED") return { status: "new-password", session: data.Session }
    if (!data.AuthenticationResult) {
      return { status: "error", message: "This account needs a login step the dashboard does not support." }
    }

    const { AccessToken: token, ExpiresIn: seconds } = data.AuthenticationResult
    // Only to give a clear message early. The API makes the real check.
    if (!groupsIn(token).includes("admins")) {
      return { status: "error", message: "This account does not have access to the dashboard." }
    }
    const session: Session = { token, expiresAt: Date.now() + seconds * 1000 }
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session))
    return { status: "done" }
  } catch (error) {
    console.error("Login failed", error)
    return { status: "error", message: "Could not log in right now. Try again in a moment." }
  }
}

function explain(type: string, message: string) {
  if (type.includes("InvalidPassword")) return "Use at least 12 characters, with upper and lower case letters and a number."
  if (type.includes("TooManyRequests") || /attempts exceeded/i.test(message)) {
    return "Too many attempts. Wait a few minutes and try again."
  }
  if (/temporary password has expired/i.test(message)) return "Your temporary password has expired. Ask for a new one."
  if (/session/i.test(message)) return "That took too long. Refresh the page and log in again."
  if (type.includes("NotAuthorized") || type.includes("UserNotFound")) return "That email or password is not right."
  return "Could not log in right now. Try again in a moment."
}

function groupsIn(token: string): string[] {
  const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")
  return JSON.parse(atob(payload))["cognito:groups"] ?? []
}

export const signIn = (email: string, password: string) =>
  callCognito("InitiateAuth", {
    AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: email, PASSWORD: password },
  })

/** New accounts start with a temporary password, and Cognito asks for a real one at the first login. */
export const setNewPassword = (email: string, password: string, session: string) =>
  callCognito("RespondToAuthChallenge", {
    ChallengeName: "NEW_PASSWORD_REQUIRED",
    Session: session,
    ChallengeResponses: { USERNAME: email, NEW_PASSWORD: password },
  })

export function getToken(): string | null {
  const session: Session | null = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "null")
  return session && session.expiresAt > Date.now() ? session.token : null
}

export function signOut(problem?: string) {
  sessionStorage.removeItem(STORAGE_KEY)
  if (problem) sessionStorage.setItem(PROBLEM_KEY, problem)
}

/** The reason the last visit was sent back to the login page, shown once. */
export function takeLoginProblem() {
  const problem = sessionStorage.getItem(PROBLEM_KEY)
  sessionStorage.removeItem(PROBLEM_KEY)
  return problem
}
