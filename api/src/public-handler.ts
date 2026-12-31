import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda"
import { json } from "./http"
import type { Store } from "./store"

/** GET /api/content: everything the public website needs, in one call. */
export function createPublicHandler(store: Pick<Store, "readContent">) {
  return async (): Promise<APIGatewayProxyStructuredResultV2> => {
    try {
      // CloudFront keeps this for 30 seconds, so a busy page costs at most two database reads a minute
      return json(200, await store.readContent(), "public, max-age=0, s-maxage=30")
    } catch (error) {
      console.error("Could not read content", error)
      return json(500, { error: "The website's content could not be loaded." })
    }
  }
}
