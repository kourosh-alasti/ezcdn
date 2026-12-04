import { Hono } from "hono";
import type { HonoContext } from "./ctx";
import { getConfig } from "./ctx";
import { requireAuth } from "./middleware/auth";
import { auth } from "./routes/auth";
import { consoleApp, renderConsoleResponse } from "./routes/console";
import { docs } from "./routes/docs";
import { objects, stats } from "./routes/objects";
import { openapi } from "./routes/openapi";
import { CONSOLE_CONTENT_PREFIX, createServeRoute } from "./routes/serve";

const EVERYAPP_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <defs>
    <linearGradient id="ez-bg" x1="0" y1="0" x2="64" y2="64" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#f97316"/>
      <stop offset="100%" stop-color="#ea580c"/>
    </linearGradient>
  </defs>
  <rect width="64" height="64" rx="14" fill="url(#ez-bg)"/>
  <path d="M16 24L32 15L48 24V40L32 49L16 40V24Z" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M16 24L32 33L48 24M32 33V49" stroke="#fff" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const app = new Hono<HonoContext>();

// Log requests without query strings so signed URLs (?expires=...&sig=...) are never exposed in logs
app.use("*", async (ctx, next) => {
	const start = Date.now();
	await next();
	const pathname = new URL(ctx.req.url).pathname;
	console.log(`${ctx.req.method} ${pathname} ${ctx.res.status} ${Date.now() - start}ms`);
});

// App icon for EveryApp app library & browser favicon
app.get("/everyapp-icon.svg", () => {
	return new Response(EVERYAPP_ICON_SVG, {
		status: 200,
		headers: {
			"Content-Type": "image/svg+xml; charset=utf-8",
			"Cache-Control": "public, max-age=86400",
		},
	});
});

// Health endpoint
app.get("/health", (ctx) => {
	const config = getConfig(ctx.env);
	return ctx.json({
		status: "ok",
		service: "ezcdn",
		version: "1.0.0",
		mode: config.isEveryApp ? "everyapp" : "standalone",
		bucket: config.bucketLabel,
		consoleEnabled: config.consoleEnabled,
	});
});

// Root landing: serve Console directly in EveryApp mode, or redirect to /_console in standalone mode
app.get("/", (ctx) => {
	const config = getConfig(ctx.env);
	if (config.isEveryApp) {
		return renderConsoleResponse(config.bucketLabel);
	}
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
api.use("/content/*", requireAuth);
api.use("/content", requireAuth);
api.route("/objects", objects);
api.route("/stats", stats);
api.route("/content", createServeRoute(CONSOLE_CONTENT_PREFIX));

app.route("/api/v1", api);

// Prefixed object serving (EveryApp public `/o/**` route & also works standalone)
app.route("/o", createServeRoute("/o"));

// Direct object serving at custom domain root (standalone e.g. https://assets.example.com/<key>)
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
