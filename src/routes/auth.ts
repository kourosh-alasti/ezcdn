import { Hono } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import type { HonoContext } from "../ctx";
import { getCloudflareAccessAudience, getConfig, isEveryAppRuntime, resolveBaseUrl } from "../ctx";
import {
	createSessionToken,
	SESSION_COOKIE_NAME,
	SESSION_TTL_SECONDS,
	timingSafeEqual,
	verifyConsoleLoginToken,
} from "../lib/crypto";
import { checkRequestAuth } from "../middleware/auth";

const loginSchema = z.union([
	z.object({ apiKey: z.string().min(1, "API key is required") }),
	z.object({ loginToken: z.string().min(1).max(128) }),
]);

const auth = new Hono<HonoContext>();

auth.get("/session", async (ctx) => {
	const config = getConfig(ctx.env);
	const accessEnabled = Boolean(getCloudflareAccessAudience(ctx.env));
	const result = await checkRequestAuth(ctx);
	const baseUrl = resolveBaseUrl(ctx.req.url, ctx.env);

	return ctx.json({
		success: true,
		data: {
			mode: config.isEveryApp ? "everyapp" : accessEnabled ? "cloudflare-access" : "standalone",
			authenticated: result.authorized,
			authMethod: result.authorized ? result.method : null,
			user:
				result.authorized && result.user
					? {
							id: result.user.id,
							email: result.user.email,
							orgName: result.user.orgName,
							orgRole: result.user.orgRole,
						}
					: null,
			configured: config.isEveryApp || accessEnabled || config.hasApiKey,
			config: {
				bucketLabel: config.bucketLabel,
				defaultVisibility: config.defaultVisibility,
				publicCacheControl: config.publicCacheControl,
				maxUploadSize: config.maxUploadSize,
				baseUrl,
				objectUrlPrefix: config.objectUrlPrefix,
			},
		},
	});
});

auth.post("/login", async (ctx) => {
	if (getCloudflareAccessAudience(ctx.env)) {
		return ctx.json({ success: false, error: "Sign in through Cloudflare Access." }, 400);
	}
	if (isEveryAppRuntime(ctx.env)) {
		return ctx.json(
			{
				success: false,
				error: "Authentication is managed by the EveryApp Gateway.",
			},
			400,
		);
	}

	const configuredKey = ctx.env.API_KEY?.trim();
	if (!configuredKey) {
		return ctx.json(
			{
				success: false,
				error:
					"Server misconfigured: API_KEY secret is not set. Set API_KEY in .dev.vars or via wrangler secret.",
			},
			503,
		);
	}

	let body: unknown;
	try {
		body = await ctx.req.json();
	} catch {
		return ctx.json({ success: false, error: "Invalid JSON body" }, 400);
	}

	const parsed = loginSchema.safeParse(body);
	if (!parsed.success) {
		return ctx.json(
			{ success: false, error: parsed.error.issues[0]?.message ?? "Invalid credentials" },
			400,
		);
	}

	const url = new URL(ctx.req.url);
	const credentials = parsed.data;
	const loginSecret = ctx.env.CONSOLE_LOGIN_SECRET?.trim();
	const valid =
		"apiKey" in credentials
			? await timingSafeEqual(credentials.apiKey.trim(), configuredKey)
			: !!loginSecret &&
				url.protocol === "https:" &&
				(await verifyConsoleLoginToken(loginSecret, url.origin, credentials.loginToken));
	if (!valid) {
		return ctx.json(
			{
				success: false,
				error: "apiKey" in credentials ? "Invalid API key" : "Invalid or expired sign-in link",
			},
			401,
		);
	}

	const token = await createSessionToken(ctx.env);
	if (!token) {
		return ctx.json({ success: false, error: "Failed to create session" }, 500);
	}

	setCookie(ctx, SESSION_COOKIE_NAME, token, {
		httpOnly: true,
		sameSite: "Strict",
		secure: url.protocol === "https:",
		path: "/",
		maxAge: SESSION_TTL_SECONDS,
	});

	return ctx.json({
		success: true,
		data: { authenticated: true },
	});
});

auth.post("/logout", (ctx) => {
	if (getCloudflareAccessAudience(ctx.env)) {
		return ctx.json({ success: false, error: "Sign out through Cloudflare Access." }, 400);
	}
	if (isEveryAppRuntime(ctx.env)) {
		return ctx.json(
			{
				success: false,
				error: "Sign out through the EveryApp Gateway.",
			},
			400,
		);
	}

	const isHttps = new URL(ctx.req.url).protocol === "https:";
	deleteCookie(ctx, SESSION_COOKIE_NAME, {
		httpOnly: true,
		sameSite: "Strict",
		secure: isHttps,
		path: "/",
	});

	return ctx.json({
		success: true,
		data: { authenticated: false },
	});
});

export { auth };
