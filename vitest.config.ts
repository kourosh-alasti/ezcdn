import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
	test: {
		poolOptions: {
			workers: {
				isolatedStorage: false,
				wrangler: { configPath: "./wrangler.jsonc" },
				miniflare: {
					bindings: {
						API_KEY: "test-api-key-secret",
						SIGNING_SECRET: "test-signing-secret",
						DEFAULT_VISIBILITY: "private",
						CONSOLE_ENABLED: "true",
						BUCKET_LABEL: "test-assets",
					},
				},
			},
		},
	},
});
