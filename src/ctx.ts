import type { EveryAppEnv, EveryAppUser } from "@every-app/sdk/server";

export type Visibility = "public" | "private";

export type Bindings = Partial<EveryAppEnv> & {
	/** Standalone Wrangler R2 binding */
	ASSET_BUCKET?: R2Bucket;
	/** EveryApp R2 binding (declared in everyapp.config.ts) */
	assets?: R2Bucket;
	API_KEY?: string;
	CLOUDFLARE_ACCESS_AUD?: string;
	CONSOLE_LOGIN_SECRET?: string;
	SIGNING_SECRET?: string;
	DEFAULT_VISIBILITY?: string;
	PUBLIC_CACHE_CONTROL?: string;
	CONSOLE_ENABLED?: string;
	CORS_ALLOWED_ORIGINS?: string;
	MAX_UPLOAD_SIZE?: string | number;
	PUBLIC_BASE_URL?: string;
	BUCKET_LABEL?: string;
};

export type HonoVariables = {
	authMethod?: "api-key" | "session" | "everyapp" | "cloudflare-access";
	everyAppUser?: EveryAppUser | null;
};

export type HonoContext = {
	Bindings: Bindings;
	Variables: HonoVariables;
};

export type AppConfig = {
	defaultVisibility: Visibility;
	publicCacheControl: string;
	consoleEnabled: boolean;
	corsAllowedOrigins: string;
	maxUploadSize: number;
	publicBaseUrl: string | null;
	bucketLabel: string;
	hasApiKey: boolean;
	isEveryApp: boolean;
	objectUrlPrefix: string;
};

const DEFAULT_PUBLIC_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";
const DEFAULT_MAX_UPLOAD_SIZE = 100 * 1024 * 1024; // 100 MiB

export function isEveryAppRuntime(env: Bindings): boolean {
	return Boolean(env.EVERYAPP_APP_ID && env.EVERYAPP_APP_ID.trim().length > 0);
}

export function getCloudflareAccessAudience(env: Bindings): string | undefined {
	return isEveryAppRuntime(env) ? undefined : env.CLOUDFLARE_ACCESS_AUD?.trim() || undefined;
}

export function getBucket(env: Bindings): R2Bucket {
	const bucket = env.ASSET_BUCKET ?? env.assets;
	if (!bucket) {
		throw new Error("R2 bucket binding is not configured (expected ASSET_BUCKET or assets).");
	}
	return bucket;
}

export function getObjectUrlPrefix(env: Bindings): string {
	return isEveryAppRuntime(env) ? "/o" : "";
}

export function parseVisibility(value: string | null | undefined): Visibility | null {
	if (!value) return null;
	const normalized = value.trim().toLowerCase();
	if (normalized === "public" || normalized === "private") {
		return normalized;
	}
	return null;
}

export function getConfig(env: Bindings): AppConfig {
	const defaultVisibility = parseVisibility(env.DEFAULT_VISIBILITY) ?? "private";
	const publicCacheControl = env.PUBLIC_CACHE_CONTROL?.trim() || DEFAULT_PUBLIC_CACHE_CONTROL;
	const consoleEnabled = env.CONSOLE_ENABLED?.trim().toLowerCase() !== "false";
	const corsAllowedOrigins = env.CORS_ALLOWED_ORIGINS?.trim() || "*";

	const uploadLimit = env.MAX_UPLOAD_SIZE;
	let parsedMaxSize = DEFAULT_MAX_UPLOAD_SIZE;
	if (typeof uploadLimit === "string") {
		parsedMaxSize = Number(uploadLimit.trim() || DEFAULT_MAX_UPLOAD_SIZE);
	} else if (uploadLimit !== undefined) {
		parsedMaxSize = uploadLimit;
	}
	const maxUploadSize =
		Number.isSafeInteger(parsedMaxSize) && parsedMaxSize >= 0 ? parsedMaxSize : 0;

	const publicBaseUrl = env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "") || null;
	const bucketLabel = env.BUCKET_LABEL?.trim() || "assets";
	const hasApiKey = Boolean(env.API_KEY && env.API_KEY.trim().length > 0);
	const isEveryApp = isEveryAppRuntime(env);
	const objectUrlPrefix = getObjectUrlPrefix(env);

	return {
		defaultVisibility,
		publicCacheControl,
		consoleEnabled,
		corsAllowedOrigins,
		maxUploadSize,
		publicBaseUrl,
		bucketLabel,
		hasApiKey,
		isEveryApp,
		objectUrlPrefix,
	};
}

export function resolveBaseUrl(requestUrl: string, env: Bindings): string {
	const configured = env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
	if (configured) return configured;
	const url = new URL(requestUrl);
	return url.origin;
}
