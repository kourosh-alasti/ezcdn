import { defineEveryApp } from "@every-app/sdk";

/**
 * EveryApp manifest for ezcdn.
 *
 * Enables one-click installation on any EveryApp Gateway (`everyapp install` or
 * Gateway browser installs) as well as `everyapp deploy` and `everyapp dev`.
 *
 * Public & signed-URL object delivery is exposed under `/o/**` (EveryApp
 * disallows root `/**` catch-alls). The built-in web console and management API
 * stay behind the EveryApp Gateway's sign-in perimeter.
 */
export default defineEveryApp({
	id: "ezcdn",
	name: "ezcdn",
	description: "Self-hosted R2 object store & CDN console for public and private assets.",
	icon: "/everyapp-icon.svg",
	compatibilityDate: "2026-06-01",
	resources: {
		// Lowercase binding name ensures EveryApp's tenant-neutral build sentinel
		// (`every-hosted--sentinel--assets`) satisfies Cloudflare's R2 bucket name rules.
		r2: ["assets"],
	},
	access: "admins",
	public: [
		{ path: "/o/**", methods: ["GET", "HEAD", "OPTIONS"] },
		{ path: "/everyapp-icon.svg", methods: ["GET"] },
	],
	secrets: [
		{
			name: "SIGNING_SECRET",
			generate: true,
			why: "HMAC-SHA256 signing key for time-limited share URLs on private objects.",
		},
	],
	settings: [
		{
			name: "DEFAULT_VISIBILITY",
			why: "Default visibility applied to uploads without an explicit visibility and pre-existing R2 objects.",
			type: "text",
			values: ["private", "public"],
			default: "private",
		},
		{
			name: "PUBLIC_CACHE_CONTROL",
			why: "Default Cache-Control header served for public assets.",
			type: "text",
			default: "public, max-age=3600, s-maxage=86400",
		},
		{
			name: "CORS_ALLOWED_ORIGINS",
			why: "Allowed CORS origins for served objects ('*' or comma-separated list).",
			type: "text",
			default: "*",
		},
		{
			name: "BUCKET_LABEL",
			why: "Display label for the bucket shown in the console UI.",
			type: "text",
			default: "assets",
		},
		{
			name: "MAX_UPLOAD_SIZE",
			why: "Maximum upload size in bytes as a whole number. Set 0 to disable uploads.",
			type: "number",
			default: "104857600",
		},
	],
});
