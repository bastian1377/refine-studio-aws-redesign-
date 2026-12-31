import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda"

/** An error whose message is written for the salon owner to read. */
export class UserError extends Error {
  constructor(
    message: string,
    // Not 404: CloudFront turns those into the website's "page not found" page.
    readonly status = 400,
    readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}

export function json(
  statusCode: number,
  body: unknown,
  cacheControl = "no-store",
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode,
    headers: { "content-type": "application/json", "cache-control": cacheControl },
    body: JSON.stringify(body),
  }
}
