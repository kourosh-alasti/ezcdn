import { Hono } from "hono";
import type { HonoContext } from "../ctx";
import { z } from "../lib/extended-zod";

const asset = new Hono<HonoContext>();

const assetNameSchema = z.string().min(1).meta({ description: "Asset name" });

const _assetResponseSchema = z
  .object({
    success: z.boolean(),
    data: z
      .object({
        name: z.string(),
        size: z.number(),
        etag: z.string(),
        httpEtag: z.string(),
        uploaded: z.string(),
        checksums: z
          .object({
            md5: z.string().optional(),
          })
          .optional(),
        httpMetadata: z
          .object({
            contentType: z.string().optional(),
            contentLanguage: z.string().optional(),
            contentDisposition: z.string().optional(),
            contentEncoding: z.string().optional(),
            cacheControl: z.string().optional(),
            cacheExpiry: z.string().optional(),
          })
          .optional(),
        customMetadata: z.record(z.string(), z.any()).optional(),
        url: z.string().url().optional(),
      })
      .optional(),
    error: z.string().optional(),
  })
  .meta({ ref: "AssetResponse" });

// Serve the image directly
asset.get(":name", async (ctx) => {
  console.log("[ASSET] Fetch an Asset");

  try {
    const name = ctx.req.param("name");
    if (!name) {
      return ctx.json({ success: false, error: "Asset name is required" }, 400);
    }
    const validationResult = assetNameSchema.safeParse(name);
    if (!validationResult.success) {
      return ctx.json({ success: false, error: "Invalid asset name" }, 400);
    }
    const object = await ctx.env.ASSET_BUCKET.get(name);
    if (!object || !object.body) {
      return ctx.json({ success: false, error: "Asset not found" }, 404);
    }
    // Set headers for content type and cache
    const headers = new Headers();
    if (object.httpMetadata?.contentType) {
      headers.set("Content-Type", object.httpMetadata.contentType);
    } else {
      headers.set("Content-Type", "application/octet-stream");
    }
    if (object.httpMetadata?.cacheControl) {
      headers.set("Cache-Control", object.httpMetadata.cacheControl);
    }
    if (object.size) {
      headers.set("Content-Length", object.size.toString());
    }
    return new Response(object.body, { status: 200, headers });
  } catch (_error) {
    return ctx.json(
      { success: false, error: "Internal server error while fetching asset" },
      500
    );
  }
});

// Metadata endpoint
asset.get(":name/meta", async (ctx) => {
  try {
    const name = ctx.req.param("name");
    if (!name) {
      return ctx.json({ success: false, error: "Asset name is required" }, 400);
    }
    const validationResult = assetNameSchema.safeParse(name);
    if (!validationResult.success) {
      return ctx.json({ success: false, error: "Invalid asset name" }, 400);
    }
    const object = await ctx.env.ASSET_BUCKET.get(name);
    if (!object) {
      return ctx.json({ success: false, error: "Asset not found" }, 404);
    }
    // Compose the asset URL
    const url = `${ctx.req.url.replace(/\/meta$/, "")}`;
    const metadata = {
      name,
      size: object.size,
      etag: object.etag,
      httpEtag: object.httpEtag,
      uploaded: object.uploaded.toISOString(),
      checksums: object.checksums,
      httpMetadata: object.httpMetadata,
      customMetadata: object.customMetadata,
      url,
    };
    return ctx.json({ success: true, data: metadata });
  } catch (_error) {
    return ctx.json(
      {
        success: false,
        error: "Internal server error while fetching asset metadata",
      },
      500
    );
  }
});

export { asset };
