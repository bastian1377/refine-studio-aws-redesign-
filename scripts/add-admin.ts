/**
 * Creates a dashboard login: npm run add-admin -- you@example.com
 * Cognito emails a temporary password, and the first login asks for a new one.
 */
import { CloudFormationClient, DescribeStacksCommand } from "@aws-sdk/client-cloudformation"
import {
  AdminAddUserToGroupCommand,
  AdminCreateUserCommand,
  CognitoIdentityProviderClient,
  UsernameExistsException,
} from "@aws-sdk/client-cognito-identity-provider"

const email = process.argv[2]
if (!email?.includes("@")) {
  console.error("Usage: npm run add-admin -- you@example.com")
  process.exit(1)
}

const { Stacks } = await new CloudFormationClient({}).send(new DescribeStacksCommand({ StackName: "RefinerySite" }))
const UserPoolId = Stacks?.[0]?.Outputs?.find((output) => output.OutputKey === "UserPoolId")?.OutputValue
if (!UserPoolId) throw new Error("The RefinerySite stack has no user pool. Deploy it first.")

const cognito = new CognitoIdentityProviderClient({})
try {
  await cognito.send(
    new AdminCreateUserCommand({
      UserPoolId,
      Username: email,
      UserAttributes: [
        { Name: "email", Value: email },
        { Name: "email_verified", Value: "true" },
      ],
      DesiredDeliveryMediums: ["EMAIL"],
    }),
  )
  console.log(`A temporary password is on its way to ${email}.`)
} catch (error) {
  if (!(error instanceof UsernameExistsException)) throw error
  console.log(`${email} already has a login.`)
}
await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId, Username: email, GroupName: "admins" }))
console.log(`${email} can use the dashboard.`)
