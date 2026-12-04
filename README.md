# ezcdn

A lightweight, self-hosted distributed object store & CDN powered by **Cloudflare Workers + R2** with a built-in web management console (inspired by MinIO Console / RustFS Console).

Deploy once to a custom domain like `assets.yourdomain.com` to serve **public** (edge-cached) and **private** (authenticated or time-limited signed URL) objects directly from R2—zero egress fees, global edge distribution, and a clean web UI & REST API out of the box.

## Features

- **Direct Custom-Domain Serving (`https://assets.yourdomain.com/<key>`)**
  - **Public objects**: served directly with Cloudflare Edge Cache (`caches.default`), configurable `Cache-Control`, automatic MIME inference, CORS, `ETag` / `If-None-Match` (`304`), `If-Modified-Since` (`304`), `HEAD`, and byte `Range` requests (`206 Partial Content`) for video/audio streaming and resumable downloads.
  - **Private objects**: never cached at the edge (`Cache-Control: private, no-store`); accessible only with an API key, console session cookie, or an HMAC-SHA256 **signed share URL** (`?expires=...&sig=...`).
  - Automatic edge cache purging on upload/overwrite, metadata/visibility update, copy/move, and delete.
- **Built-in Web Console (`/_console`)**
  - MinIO / RustFS-style object browser served directly from the Worker (zero separate frontend build).
  - Folder/prefix breadcrumbs, Table & Grid views (with image thumbnails), drag-and-drop multi-file uploads with progress bars, bulk visibility switching & deletion, inline previews (images, video, audio, text/JSON/code), instant `Public ↔ Private` toggle, temporary signed share link generator, rename/move/copy, and HTTP/custom metadata editing.
  - Dark & light theme support, keyboard shortcuts (`/` to search, `u` to upload, `Esc` to close).
- **Management REST API & OpenAPI 3.1 Docs (`/api/v1/docs`)**
  - Full object lifecycle API authenticated via `X-API-Key`, `Authorization: Bearer <key>`, or console session cookie.
  - Interactive Scalar API reference at `/api/v1/docs` and OpenAPI 3.1 JSON at `/api/v1/openapi.json`.

## Quick Start

### 1. Install dependencies

```bash
pnpm install
```

### 2. Local development

Create a `.dev.vars` file from the example:

```bash
cp .dev.vars.example .dev.vars
```

Edit `.dev.vars` and set `API_KEY`, then start the local Worker (uses a local emulated R2 bucket automatically):

```bash
pnpm dev
```

Open `http://localhost:8787` (redirects to `/_console`) and sign in with your `API_KEY`.

### 3. Deploy to Cloudflare (with custom domain)

1. Create your R2 bucket:

```bash
npx wrangler r2 bucket create ezcdn-prod-asset-bucket
```

2. Configure your custom domain in `wrangler.jsonc` (uncomment `routes`):

```jsonc
"routes": [
  {
    "pattern": "assets.yourdomain.com",
    "custom_domain": true
  }
]
```

3. Set your production `API_KEY` secret (save the generated key so you can sign in to the console):

```bash
API_KEY="$(openssl rand -hex 32)"
echo "Save your API_KEY: $API_KEY"
printf '%s' "$API_KEY" | npx wrangler secret put API_KEY

# Optional: separate secret for signed URLs (defaults to a key derived from API_KEY)
openssl rand -hex 32 | npx wrangler secret put SIGNING_SECRET
```

4. Deploy:

```bash
pnpm deploy
```

Now:
- Console UI: `https://assets.yourdomain.com/_console`
- API Reference: `https://assets.yourdomain.com/api/v1/docs`
- Public & private objects: `https://assets.yourdomain.com/<path/to/object>`

## Configuration

### Secrets (`wrangler secret put` / `.dev.vars`)

| Secret | Required | Description |
| --- | --- | --- |
| `API_KEY` | Yes | Admin key for the management API (`X-API-Key` / `Bearer`) and console sign-in. |
| `SIGNING_SECRET` | No | Dedicated HMAC-SHA256 secret for signed URLs. Defaults to an isolated key derived from `API_KEY`. |

### Variables (`wrangler.jsonc` -> `vars`)

| Variable | Default | Description |
| --- | --- | --- |
| `DEFAULT_VISIBILITY` | `"private"` | Fallback visibility (`"private"` or `"public"`) for uploads without an explicit visibility and pre-existing R2 objects. |
| `PUBLIC_CACHE_CONTROL` | `"public, max-age=3600, s-maxage=86400"` | Default `Cache-Control` header for public objects without a per-object override. |
| `CONSOLE_ENABLED` | `"true"` | Set to `"false"` to disable `/_console` and the root `/` redirect. |
| `CORS_ALLOWED_ORIGINS` | `"*"` | `"*"` or a comma-separated list of allowed origins for served objects. |
| `MAX_UPLOAD_SIZE` | `"104857600"` | Maximum upload size in bytes (default 100 MiB). |
| `PUBLIC_BASE_URL` | Request origin | Optional canonical base URL for generated object & signed URLs (e.g. `https://assets.yourdomain.com`). |
| `BUCKET_LABEL` | `"assets"` | Display label shown in the console UI and `/health`. |

## API Usage Examples

### Upload a public asset (raw PUT)

```bash
curl -X PUT "https://assets.yourdomain.com/api/v1/objects/images/logo.png?visibility=public" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Cache-Control: public, max-age=31536000, immutable" \
  --data-binary @logo.png
```

Access it directly anywhere:

```text
https://assets.yourdomain.com/images/logo.png
```

### Upload a private object (multipart POST)

```bash
curl -X POST "https://assets.yourdomain.com/api/v1/objects" \
  -H "X-API-Key: $API_KEY" \
  -F "file=@invoice.pdf" \
  -F "prefix=billing/2026" \
  -F "visibility=private"
```

### Generate a temporary signed URL for a private object

```bash
curl -X POST "https://assets.yourdomain.com/api/v1/objects/sign" \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"key": "billing/2026/invoice.pdf", "expiresIn": 3600, "download": true}'
```

### Toggle visibility or update metadata

```bash
curl -X PATCH "https://assets.yourdomain.com/api/v1/objects/meta/images/logo.png" \
  -H "X-API-Key: $API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"visibility": "private"}'
```

### List objects & folders

```bash
curl "https://assets.yourdomain.com/api/v1/objects?prefix=images/&visibility=public" \
  -H "X-API-Key: $API_KEY"
```

## Reserved Top-Level Prefixes

To avoid collisions between served object paths and Worker control routes, top-level prefixes `api/`, `_console/`, `o/`, `health`, and `everyapp-icon.svg` are reserved.

## Scripts

```bash
pnpm dev          # Local Cloudflare Worker + emulated R2
pnpm dev:remote   # Local Worker against remote R2 preview bucket
pnpm deploy       # Minified production deploy
pnpm test         # Run unit & Workers runtime integration tests (Vitest)
pnpm typecheck    # TypeScript check
pnpm lint         # Biome lint & format check
pnpm format       # Auto-format with Biome
```
