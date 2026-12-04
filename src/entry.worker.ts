import { everyApp } from "@every-app/sdk/server";
import type { Bindings } from "./ctx";
import app from "./index";
import { tools } from "./tools";

/**
 * EveryApp Worker entrypoint (used by cloudflare.config.ts -> everyAppWorker).
 *
 * Wraps the Hono app with EveryApp's identity verification perimeter and
 * exposes ezcdn's MCP agent tools (`src/tools.ts`) to the Gateway.
 */
export default everyApp<Bindings>(async (request, env, ctx) => app.fetch(request, env, ctx), {
	tools,
});
