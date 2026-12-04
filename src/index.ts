import { Hono } from "hono";
import type { HonoContext } from "./ctx";
import { getConfig } from "./ctx";
import { requireAuth } from "./middleware/auth";
import { auth } from "./routes/auth";
import { consoleApp } from "./routes/console";
import { docs } from "./routes/docs";
import { objects, stats } from "./routes/objects";
import { openapi } from "./routes/openapi";
import { createServeRoute } from "./routes/serve";

const app = new Hono<HonoContext>();

// Log requests without query strings so signed URLs (?expires=...&sig=...) are never exposed in logs
app.use("*", async (ctx, next) => {
	const start = Date.now();
	await next();
	const pathname = new URL(ctx.req.url).pathname;
	console.log(`${ctx.req.method} ${pathname} ${ctx.res.status} ${Date.now() - start}ms`);
});

// Health endpoint
app.get("/health", (ctx) => {
	const config = getConfig(ctx.env);
	return ctx.json({
		status: "ok",
		service: "ezcdn",
		version: "1.0.0",
		bucket: config.bucketLabel,
		consoleEnabled: config.consoleEnabled,
	});
});

// Root landing -> redirect to management console when enabled
app.get("/", (ctx) => {
	const config = getConfig(ctx.env);
	if (config.consoleEnabled) {
		return ctx.redirect("/_console", 302);
	}
	return ctx.json({
		service: "ezcdn",
		version: "1.0.0",
		docs: "/api/v1/docs",
		health: "/health",
	});
});

// Built-in self-hosted object store console
app.route("/_console", consoleApp);

// Management API & documentation
const api = new Hono<HonoContext>();
api.route("/docs", docs);
api.route("/openapi.json", openapi);
api.route("/openapi", openapi);
api.route("/auth", auth);

// Authenticated management endpoints
api.use("/objects/*", requireAuth);
api.use("/objects", requireAuth);
api.use("/stats/*", requireAuth);
api.use("/stats", requireAuth);
api.route("/objects", objects);
api.route("/stats", stats);

app.route("/api/v1", api);

// Prefixed & direct root object serving (e.g. https://assets.example.com/<key>)
app.route("/o", createServeRoute("/o"));
app.route("/", createServeRoute());

app.onError((err, ctx) => {
	console.error("[ezcdn] Unhandled error:", err);
	return ctx.json(
		{
			success: false,
			error: "Internal server error",
		},
		500,
	);
});

export default app;
