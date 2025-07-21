import { Hono } from "hono";
import type { HonoContext } from "./ctx";
import { asset } from "./routes/asset";
import { logger } from "hono/logger";
import { poweredBy } from "hono/powered-by";
import { apiMiddleware } from "./middleware/api";
import { docs } from "./routes/docs";
import { openapi } from "./routes/openapi";

const app = new Hono<HonoContext>().basePath("/api/v1");

app.use(poweredBy());
app.use(logger());

app.route("/", docs);
app.route("/", openapi);
app.use(apiMiddleware);
app.route("/assets", asset);

export default app;
