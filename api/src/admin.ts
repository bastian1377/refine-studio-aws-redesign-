import { createAdminHandler } from "./admin-handler"
import { createPhotos } from "./photos"
import { createStore } from "./store"

export const handler = createAdminHandler(createStore(process.env.TABLE_NAME!), createPhotos(process.env.PHOTO_BUCKET!))
