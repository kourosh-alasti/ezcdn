import { Hono } from "hono";
import { CONSOLE_SCRIPT } from "../console/client";
import { icon } from "../console/icons";
import { CONSOLE_STYLES } from "../console/styles";
import type { HonoContext } from "../ctx";
import { getCloudflareAccessAudience, getConfig } from "../ctx";
import { requireAuth } from "../middleware/auth";

function renderConsoleHtml(bucketLabel: string): string {
	const safeLabel = bucketLabel
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");

	return `<!doctype html>
<html lang="en" data-theme="dark">
<head>
	<meta charset="utf-8" />
	<meta name="viewport" content="width=device-width, initial-scale=1" />
	<title>ezcdn console — ${safeLabel}</title>
	<style>${CONSOLE_STYLES}</style>
</head>
<body>
	<!-- Login View -->
	<div id="login-view" class="login-shell">
		<div class="login-card">
			<div class="brand-row">${icon("logo")}ezcdn</div>
			<h1>Sign in to your console</h1>
			<p class="login-desc">Enter your Worker API key to manage <strong id="login-bucket-label">${safeLabel}</strong>.</p>
			<div id="login-error" class="alert-error hidden" role="alert"></div>
			<form id="login-form">
				<div class="field">
					<label for="login-api-key">API key</label>
					<input id="login-api-key" class="input mono" type="password" placeholder="Worker API key" autocomplete="current-password" required />
				</div>
				<button id="login-submit-btn" class="btn btn-primary" style="width:100%" type="submit">Sign in</button>
			</form>
		</div>
	</div>

	<!-- Main App Shell -->
	<div id="app-view" class="app-shell hidden">
		<div id="sidebar-backdrop" class="sidebar-backdrop"></div>
		<aside id="sidebar" class="sidebar">
			<div class="brand-row">
				${icon("logo")}
				<div>
					<div class="brand-name">ezcdn</div>
					<div class="brand-sub" id="sidebar-bucket-label">${safeLabel}</div>
				</div>
			</div>

			<div class="domain-pill" id="domain-pill" title="Serving domain"></div>

			<div>
				<div class="nav-section-title">Library</div>
				<div class="nav-list">
					<button class="nav-item active" data-vis-filter="all">${icon("box")}<span>All objects</span><span class="nav-count" id="nav-count-all">0</span></button>
					<button class="nav-item" data-vis-filter="public">${icon("globe")}<span>Public</span><span class="nav-count" id="nav-count-public">0</span></button>
					<button class="nav-item" data-vis-filter="private">${icon("lock")}<span>Private</span><span class="nav-count" id="nav-count-private">0</span></button>
				</div>
			</div>

			<div>
				<div class="nav-section-title">Developer</div>
				<div class="nav-list">
					<a class="nav-item" href="/api/v1/docs" target="_blank" rel="noopener">${icon("book")}<span>API reference</span>${icon("external")}</a>
					<a class="nav-item" href="/api/v1/openapi.json" target="_blank" rel="noopener">${icon("code")}<span>OpenAPI JSON</span>${icon("external")}</a>
				</div>
			</div>

			<div class="stats-card">
				<div class="nav-section-title" style="padding:0">Storage</div>
				<div class="stats-row"><span>Objects</span><span class="stats-val" id="stat-total-objects">—</span></div>
				<div class="stats-row"><span>Total size</span><span class="stats-val" id="stat-total-size">—</span></div>
				<div class="vis-bar">
					<div class="vis-bar-pub" id="vis-bar-pub" style="width:0%"></div>
					<div class="vis-bar-priv" id="vis-bar-priv" style="width:0%"></div>
				</div>
				<div class="stats-row" style="font-size:11px">
					<span class="public-key">Public <strong id="stat-public-count">0</strong></span>
					<span class="private-key">Private <strong id="stat-private-count">0</strong></span>
				</div>
			</div>

			<div class="sidebar-footer">
				<div id="everyapp-user-badge" class="domain-pill hidden" title="Signed in via EveryApp Gateway"></div>
				<button class="nav-item" id="theme-btn" type="button">${icon("theme")}<span>Light theme</span></button>
				<button class="nav-item" id="logout-btn" type="button">${icon("exit")}Sign out</button>
			</div>
		</aside>

		<main class="main">
			<header class="topbar">
				<div class="inline-row">
					<button class="btn btn-icon btn-ghost mobile-menu-btn" id="mobile-menu-btn" type="button" aria-label="Open menu">${icon("menu")}</button>
					<nav class="breadcrumbs" id="breadcrumbs" aria-label="Folder path"></nav>
				</div>
				<div class="inline-row">
					<button class="btn" id="new-folder-btn" type="button" aria-label="New folder">${icon("plus")}<span>New folder</span></button>
					<button class="btn btn-primary" id="open-upload-btn" type="button">${icon("upload")}Upload</button>
				</div>
			</header>
			<div class="toolbar-actions">
				<div class="search-wrap">
					${icon("search")}
					<input id="search-input" type="search" aria-label="Search objects" placeholder="Search objects" />
					<kbd>/</kbd>
				</div>
				<button class="btn btn-icon btn-ghost" id="refresh-btn" type="button" title="Refresh" aria-label="Refresh">${icon("refresh")}</button>
				<div class="view-toggle">
					<button class="btn btn-icon btn-ghost" id="view-table-btn" type="button" title="Table view" aria-label="Table view">${icon("list")}</button>
					<button class="btn btn-icon btn-ghost" id="view-grid-btn" type="button" title="Grid view" aria-label="Grid view">${icon("grid")}</button>
				</div>
			</div>

			<div id="bulk-bar" class="bulk-bar hidden">
				<strong id="bulk-count">0 selected</strong>
				<div class="inline-row">
					<button class="btn btn-sm" id="bulk-public-btn" type="button">Make public</button>
					<button class="btn btn-sm" id="bulk-private-btn" type="button">Make private</button>
					<button class="btn btn-sm btn-danger" id="bulk-delete-btn" type="button">Delete selected</button>
					<button class="btn btn-sm btn-ghost" id="bulk-clear-btn" type="button">Clear</button>
				</div>
			</div>

			<section class="content-scroll">
				<div id="object-list"></div>
				<div id="load-more-wrap" class="hidden" style="text-align:center;margin-top:16px">
					<button class="btn" id="load-more-btn" type="button">Load more</button>
				</div>
			</section>
		</main>
	</div>

	<!-- Drag & Drop Overlay -->
	<div id="drop-overlay" class="drop-overlay hidden">
		<div class="drop-box">
			<h2 style="margin:0 0 6px">Drop files to upload</h2>
			<p style="margin:0;color:var(--text-muted)">Target prefix: <span class="mono" id="drop-target-prefix">/</span></p>
		</div>
	</div>

	<!-- Upload Modal -->
	<div id="upload-modal-backdrop" class="modal-backdrop hidden">
		<div class="modal">
			<div class="modal-header">
				<h3>Upload objects</h3>
				<button class="btn btn-sm btn-ghost" id="close-upload-btn" type="button" aria-label="Close">${icon("close")}</button>
			</div>
			<div class="modal-body">
				<div class="dropzone" id="upload-dropzone">
					<strong>Click to choose files</strong>
					<div style="color:var(--text-muted);font-size:12px;margin-top:4px">or drag &amp; drop multiple files anywhere</div>
					<input id="upload-file-input" type="file" multiple class="hidden" />
				</div>
				<div class="upload-fields">
					<div class="field" style="margin:0">
						<label for="upload-prefix">Folder prefix (optional)</label>
						<input id="upload-prefix" class="input mono" placeholder="e.g. images/banners" />
					</div>
					<div class="field" style="margin:0">
						<label for="upload-visibility">Visibility</label>
						<select id="upload-visibility" class="select">
							<option value="private">Private (auth / signed URL)</option>
							<option value="public">Public (CDN cached)</option>
						</select>
					</div>
				</div>
				<div class="field" style="margin-top:12px;margin-bottom:0">
					<label for="upload-cache-control">Cache-Control override (optional, public assets)</label>
					<input id="upload-cache-control" class="input mono" placeholder="e.g. public, max-age=31536000, immutable" />
				</div>
				<div id="upload-queue" class="upload-queue"></div>
			</div>
			<div class="modal-footer">
				<button class="btn" id="cancel-upload-btn" type="button">Cancel</button>
				<button class="btn btn-primary" id="start-upload-btn" type="button" disabled>Upload</button>
			</div>
		</div>
	</div>

	<!-- Object Inspector Drawer -->
	<div id="drawer-backdrop" class="drawer-backdrop hidden">
		<div class="drawer">
			<div class="drawer-header">
				<div style="min-width:0">
					<div id="drawer-vis-badge" style="margin-bottom:6px"></div>
					<div id="drawer-key" class="drawer-title"></div>
				</div>
				<button class="btn btn-sm btn-ghost" id="drawer-close-btn" type="button">Esc</button>
			</div>
			<div class="drawer-body">
				<div id="drawer-preview" class="preview-stage"></div>

				<div class="drawer-section">
					<h4>Access and direct URL</h4>
					<div class="inline-row">
						<input id="drawer-direct-url" class="input mono" readonly />
						<button class="btn btn-sm" id="drawer-copy-url-btn" type="button">Copy</button>
					</div>
					<div class="inline-row" style="flex-wrap:wrap">
						<button class="btn btn-sm" id="drawer-toggle-vis-btn" type="button">Toggle Visibility</button>
						<a class="btn btn-sm" id="drawer-open-link" target="_blank" rel="noopener">Open</a>
						<a class="btn btn-sm" id="drawer-download-link" target="_blank" rel="noopener">Download</a>
						<button class="btn btn-sm btn-danger" id="drawer-delete-btn" type="button" style="margin-left:auto">Delete</button>
					</div>
				</div>

				<div class="drawer-section">
					<h4>Temporary share link</h4>
					<div class="inline-row">
						<select id="drawer-sign-ttl" class="select">
							<option value="900">15 minutes</option>
							<option value="3600" selected>1 hour</option>
							<option value="86400">24 hours</option>
							<option value="604800">7 days</option>
							<option value="2592000">30 days</option>
						</select>
						<label style="display:flex;align-items:center;gap:5px;white-space:nowrap;font-size:12px;color:var(--text-muted)">
							<input type="checkbox" id="drawer-sign-download" /> Force download
						</label>
						<button class="btn btn-primary btn-sm" id="drawer-sign-btn" type="button">Sign</button>
					</div>
					<div id="drawer-signed-output" class="hidden" style="display:flex;flex-direction:column;gap:6px">
						<div class="inline-row">
							<input id="drawer-signed-url" class="input mono" readonly />
							<button class="btn btn-sm" id="drawer-copy-signed-btn" type="button">Copy</button>
						</div>
						<div id="drawer-signed-exp" style="font-size:11.5px;color:var(--text-muted)"></div>
					</div>
				</div>

				<div class="drawer-section">
					<h4>Rename, move or copy</h4>
					<input id="drawer-move-dest" class="input mono" placeholder="destination/key.ext" />
					<div class="inline-row">
						<button class="btn btn-sm" id="drawer-move-btn" type="button">Move or rename</button>
						<button class="btn btn-sm" id="drawer-copy-obj-btn" type="button">Copy</button>
					</div>
				</div>

				<div class="drawer-section">
					<h4>HTTP and custom metadata</h4>
					<div class="field" style="margin:0">
						<label for="meta-content-type">Content-Type</label>
						<input id="meta-content-type" class="input mono" />
					</div>
					<div class="field" style="margin:0">
						<label for="meta-cache-control">Cache-Control</label>
						<input id="meta-cache-control" class="input mono" placeholder="Default public cache policy" />
					</div>
					<div class="field" style="margin:0">
						<label for="meta-content-disposition">Content-Disposition</label>
						<input id="meta-content-disposition" class="input mono" placeholder='inline or attachment; filename="..."' />
					</div>
					<div style="display:flex;justify-content:space-between;align-items:center;margin-top:4px">
						<span style="font-size:12px;color:var(--text-muted);font-weight:600">Custom metadata</span>
						<button class="btn btn-sm" id="add-meta-row-btn" type="button">+ Add</button>
					</div>
					<div id="custom-meta-rows" style="display:flex;flex-direction:column;gap:6px"></div>
					<button class="btn btn-primary btn-sm" id="save-meta-btn" type="button">Save metadata</button>
				</div>

				<div class="drawer-section">
					<h4>Object Info</h4>
					<div class="detail-grid">
						<span class="detail-label">Size</span><span class="detail-val" id="detail-size"></span>
						<span class="detail-label">ETag</span><span class="detail-val" id="detail-etag"></span>
						<span class="detail-label">Uploaded</span><span class="detail-val" id="detail-uploaded"></span>
					</div>
				</div>
			</div>
		</div>
	</div>

	<div id="toast-stack" class="toast-stack" role="status"></div>
	<script>${CONSOLE_SCRIPT}</script>
</body>
</html>`;
}

export function renderConsoleResponse(bucketLabel: string): Response {
	return new Response(renderConsoleHtml(bucketLabel), {
		status: 200,
		headers: {
			"Content-Type": "text/html; charset=utf-8",
			"Cache-Control": "no-store",
			"X-Content-Type-Options": "nosniff",
			"X-Frame-Options": "DENY",
			"Referrer-Policy": "same-origin",
		},
	});
}

const consoleApp = new Hono<HonoContext>();
consoleApp.use("*", (ctx, next) =>
	getCloudflareAccessAudience(ctx.env) ? requireAuth(ctx, next) : next(),
);

consoleApp.get("/", (ctx) => {
	const config = getConfig(ctx.env);
	if (!config.consoleEnabled) {
		return ctx.json({ success: false, error: "Console UI is disabled" }, 404);
	}

	return renderConsoleResponse(config.bucketLabel);
});

consoleApp.get("/*", (ctx) => ctx.redirect("/_console", 302));

export { consoleApp };
