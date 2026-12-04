import { everyAppWorker } from "@every-app/sdk/cloudflare";
import { defineConfig } from "cf/config";
import manifest from "./everyapp.config.ts";
import * as entrypoint from "./src/entry.worker.ts" with { type: "cf-worker" };

export default defineConfig((ctx) => ({
	worker: everyAppWorker({ manifest, entrypoint, ctx }),
}));
