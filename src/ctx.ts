export type Visibility = "public" | "private";

export type Bindings = {
	ASSET_BUCKET: R2Bucket;
	API_KEY?: string;
	SIGNING_SECRET?: string;
	DEFAULT_VISIBILITY?: string;
	PUBLIC_CACHE_CONTROL?: string;
	CONSOLE_ENABLED?: string;
	CORS_ALLOWED_ORIGINS?: string;
	MAX_UPLOAD_SIZE?: string;
	PUBLIC_BASE_URL?: string;
	BUCKET_LABEL?: string;
};

export type HonoVariables = {
	authMethod?: "api-key" | "session";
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
	objectUrlPrefix: string;
};

const DEFAULT_PUBLIC_CACHE_CONTROL = "public, max-age=3600, s-maxage=86400";
const DEFAULT_MAX_UPLOAD_SIZE = 100 * 1024 * 1024; // 100 MiB

export function getBucket(env: Bindings): R2Bucket {
	return env.ASSET_BUCKET;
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

	const parsedMaxSize = Number(env.MAX_UPLOAD_SIZE);
	const maxUploadSize =
		Number.isFinite(parsedMaxSize) && parsedMaxSize > 0 ? parsedMaxSize : DEFAULT_MAX_UPLOAD_SIZE;

	const publicBaseUrl = env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "") || null;
	const bucketLabel = env.BUCKET_LABEL?.trim() || "assets";
	const hasApiKey = Boolean(env.API_KEY && env.API_KEY.trim().length > 0);

	return {
		defaultVisibility,
		publicCacheControl,
		consoleEnabled,
		corsAllowedOrigins,
		maxUploadSize,
		publicBaseUrl,
		bucketLabel,
		hasApiKey,
		objectUrlPrefix: "",
	};
}

export function resolveBaseUrl(requestUrl: string, env: Bindings): string {
	const configured = env.PUBLIC_BASE_URL?.trim().replace(/\/+$/, "");
	if (configured) return configured;
	const url = new URL(requestUrl);
	return url.origin;
}
