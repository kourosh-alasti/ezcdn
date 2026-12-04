# ezcdn

A lightweight, self-hosted distributed object store & CDN powered by **Cloudflare Workers + R2** with a built-in web management console (inspired by MinIO Console / RustFS Console).

Deploy **either**:
1. **On [EveryApp](https://everyapp.com/docs)** — one-command install (`everyapp install`) or browser install on your EveryApp Gateway, with automatic R2 provisioning, Gateway sign-in, and built-in MCP agent tools.
2. **Standalone on Cloudflare Workers** — deploy directly to a custom domain like `assets.yourdomain.com` to serve public and private objects at root (`https://assets.yourdomain.com/<key>`).

## Features

- **Public & Private Object Delivery**
  - **Public objects**: served directly with Cloudflare Edge Cache (`caches.default`), configurable `Cache-Control`, automatic MIME inference, CORS, `ETag` / `If-None-Match` (`304`), `If-Modified-Since` (`304`), `HEAD`, and byte `Range` requests (`206 Partial Content`) for video/audio streaming and resumable downloads.
  - **Private objects**: never cached at the edge (`Cache-Control: private, no-store`); accessible only to authenticated users (EveryApp Gateway session / API key / console session) or via time-limited HMAC-SHA256 **signed share URLs** (`?expires=...&sig=...`).
  - Automatic edge cache purging on upload/overwrite, metadata/visibility update, copy/move, and delete.
- **Built-in Web Console**
  - MinIO / RustFS-style object browser served directly from the Worker (zero separate frontend build).
  - Folder/prefix breadcrumbs, Table & Grid views (with image thumbnails), drag-and-drop multi-file uploads with progress bars, bulk visibility switching & deletion, inline previews (images, video, audio, text/JSON/code), instant `Public ↔ Private` toggle, temporary signed share link generator, rename/move/copy, and HTTP/custom metadata editing.
  - Dark & light theme support, keyboard shortcuts (`/` to search, `u` to upload, `Esc` to close).
- **Management REST API, OpenAPI 3.1 & EveryApp MCP Tools**
  - Interactive Scalar API reference at `/api/v1/docs` and OpenAPI 3.1 JSON at `/api/v1/openapi.json`.
  - On EveryApp, exposes MCP agent tools (`ezcdn_list_objects`, `ezcdn_get_object_metadata`, `ezcdn_get_bucket_stats`, `ezcdn_read_text_object`, `ezcdn_put_text_object`, `ezcdn_update_object_metadata`, `ezcdn_create_signed_url`, `ezcdn_copy_object`, `ezcdn_delete_object`) through your Gateway's `/mcp` endpoint.

---

## Option 1: Install on EveryApp

### Install from a GitHub Release (recommended)

```sh
everyapp install https://github.com/<owner>/<repo>
```

Or install from your Gateway UI under **Admin → Apps → Install app** using this repository URL.

The included [`.github/workflows/release.yml`](.github/workflows/release.yml) automatically packs and publishes `everyapp-release.tar.gz` on pushes to `main` and `v*` tags.

### Or deploy directly from a local checkout

```sh
pnpm install
pnpm deploy:everyapp
```

### What EveryApp sets up automatically

- Provisions the R2 bucket (`assets`) in your Cloudflare account (make sure R2 is enabled once in your Cloudflare dashboard).
- Generates `SIGNING_SECRET` automatically so private signed URLs work immediately with **zero manual setup**.
- Configures sensible default settings (`DEFAULT_VISIBILITY=private`, `PUBLIC_CACHE_CONTROL`, `CORS_ALLOWED_ORIGINS=*`, `BUCKET_LABEL=assets`, `MAX_UPLOAD_SIZE`). Adjust any of them later with `everyapp configure ezcdn`.
- Opens the Console UI directly at `https://ezcdn.<your-gateway-domain>/` behind your Gateway's sign-in perimeter.
- Serves public objects and signed private URLs at `https://ezcdn.<your-gateway-domain>/o/<key>`.

### Local development with EveryApp Gateway

```sh
pnpm dev:everyapp
```

---

## Option 2: Standalone Cloudflare Workers

### One-command install

From a checkout, with Node.js 22.18+ and pnpm installed, run:

```bash
pnpm install:standalone
```

Wrangler opens Cloudflare sign-in if needed. Choose an account if you have more than one, or set `CLOUDFLARE_ACCOUNT_ID` when running the command. The installer checks R2 access before saving the account, then creates a bucket and deploys ezcdn to a `workers.dev` URL. Enable R2 first if your account requires it. Wrangler may also prompt you to register a `workers.dev` subdomain.

Open the console sign-in link printed in the terminal within five minutes. For a fresh link, run `pnpm console:standalone` from the same checkout. The installer saves credentials with owner-only permissions in the ignored `.wrangler/ezcdn-standalone/` directory. Its `credentials.json` also contains the API key for scripts. Running the installer again resumes an incomplete install or prints a fresh link for a completed one.

To update the Worker from a newer checkout with the same local install files, run:

```bash
pnpm run deploy --config .wrangler/ezcdn-standalone/wrangler.json
```

### Sign in from any device with Cloudflare Access

Enable a [Cloudflare Zero Trust organization](https://developers.cloudflare.com/cloudflare-one/setup/) on the selected account once. Then run this command for a fresh install or from the checkout that installed your Worker.

```bash
pnpm install:standalone --access
```

The installer uses the Cloudflare CLI to create an Access application for `/_console` and `/api/v1`. It allows the email address from your Cloudflare CLI session. Set `EZCDN_ACCESS_EMAIL` to use a different address, for example when deploying with a scoped API token. The token needs permission to read the Zero Trust organization and manage Access apps and policies, in addition to the Worker and R2 permissions used by Wrangler.

Open the printed console URL on any device and sign in with an identity provider configured in your Zero Trust organization. Manage additional admins and sign-in methods in Zero Trust. Public asset URLs and signed share links continue to work directly. To automate the protected management API, add a [Service Auth policy with an Access service token](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/).

### Local development

```bash
pnpm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars and set API_KEY
pnpm dev
```

Open `http://localhost:8787` (redirects to `/_console`) and sign in with your `API_KEY`.

### Manual deployment with a custom domain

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
pnpm run deploy
```

Now:
- Console UI: `https://assets.yourdomain.com/_console`
- API Reference: `https://assets.yourdomain.com/api/v1/docs`
- Direct objects: `https://assets.yourdomain.com/<path/to/object>` (also reachable at `/o/<path/to/object>`)

---

## Configuration

### Secrets

| Secret | Standalone | EveryApp | Description |
| --- | --- | --- | --- |
| `API_KEY` | Required (`wrangler secret put API_KEY`) | Not used (Gateway handles sign-in) | Admin key for standalone management API (`X-API-Key` / `Bearer`) and console sign-in. |
| `SIGNING_SECRET` | Optional (derives from `API_KEY`) | Auto-generated on deploy | HMAC-SHA256 secret for time-limited signed URLs. |

### Settings / Variables (`wrangler.jsonc` or `everyapp configure ezcdn`)

| Variable | Default | Description |
| --- | --- | --- |
| `DEFAULT_VISIBILITY` | `"private"` | Fallback visibility (`"private"` or `"public"`) for uploads without an explicit visibility and pre-existing R2 objects. |
| `PUBLIC_CACHE_CONTROL` | `"public, max-age=3600, s-maxage=86400"` | Default `Cache-Control` header for public objects without a per-object override. |
| `CONSOLE_ENABLED` | `"true"` | Standalone only: set to `"false"` to disable `/_console` and the root `/` redirect. |
| `CORS_ALLOWED_ORIGINS` | `"*"` | `"*"` or a comma-separated list of allowed origins for served objects. |
| `MAX_UPLOAD_SIZE` | `"104857600"` | Maximum upload size in whole bytes (default 100 MiB). Zero and invalid values disable uploads. |
| `PUBLIC_BASE_URL` | Request origin | Optional canonical base URL for generated object & signed URLs. |
| `BUCKET_LABEL` | `"assets"` | Display label shown in the console UI and `/health`. |

## API Usage Examples

### Upload a public asset (raw PUT)

```bash
curl -X PUT "https://assets.yourdomain.com/api/v1/objects/images/logo.png?visibility=public" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Cache-Control: public, max-age=31536000, immutable" \
  --data-binary @logo.png
```

Access it directly:
- Standalone: `https://assets.yourdomain.com/images/logo.png`
- EveryApp: `https://ezcdn.<your-gateway-domain>/o/images/logo.png`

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

## Reserved Top-Level Prefixes

To prevent collisions with Worker control routes, top-level prefixes `api/`, `_console/`, `o/`, `health`, and `everyapp-icon.svg` are reserved.

## Scripts

```bash
pnpm dev              # Standalone local Worker + emulated R2 (wrangler)
pnpm dev:remote       # Standalone local Worker against remote R2 preview bucket
pnpm dev:everyapp     # Local EveryApp Gateway + R2 (everyapp dev)
pnpm run deploy       # Standalone Cloudflare Workers deploy (wrangler)
pnpm deploy:everyapp  # Deploy to your EveryApp Gateway (everyapp deploy)
pnpm release:everyapp # Pack everyapp-release.tar.gz for `everyapp install`
pnpm test             # Run unit, standalone, and EveryApp integration tests
pnpm typecheck        # TypeScript check
pnpm lint             # Biome lint & format check
pnpm format           # Auto-format with Biome
```
