import { createPublicHandler } from "./public-handler"
import { createStore } from "./store"

export const handler = createPublicHandler(createStore(process.env.TABLE_NAME!))
