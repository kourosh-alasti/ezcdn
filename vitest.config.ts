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
						CONSOLE_LOGIN_SECRET: "test-console-login-secret",
						SIGNING_SECRET: "test-signing-secret",
						DEFAULT_VISIBILITY: "private",
						CONSOLE_ENABLED: "true",
						MAX_UPLOAD_SIZE: 104857600,
						BUCKET_LABEL: "test-assets",
					},
				},
			},
		},
	},
});
