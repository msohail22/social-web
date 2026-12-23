import { app, queue, scheduled } from "./app";
import { PostRoom } from "./durable-objects/PostRoom";

export { app, queue, scheduled, PostRoom };

export default {
  fetch: app.fetch,
  queue,
  scheduled,
};
