export const CONSOLE_STYLES = `
:root {
	--bg: #0b0e13;
	--bg-elevated: #11161e;
	--bg-card: #161c26;
	--bg-hover: #1c2432;
	--bg-input: #0e1218;
	--border: #232c3b;
	--border-strong: #323f54;
	--text: #eef2f7;
	--text-muted: #8b98ab;
	--text-subtle: #647185;
	--accent: #f97316;
	--accent-hover: #ea580c;
	--accent-soft: rgba(249, 115, 22, 0.14);
	--public: #22c55e;
	--public-soft: rgba(34, 197, 94, 0.14);
	--private: #eab308;
	--private-soft: rgba(234, 179, 8, 0.14);
	--danger: #ef4444;
	--danger-soft: rgba(239, 68, 68, 0.14);
	--shadow: 0 16px 40px rgba(0, 0, 0, 0.45);
	--radius: 10px;
	--radius-sm: 6px;
	--font-sans: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
	--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

[data-theme="light"] {
	--bg: #f5f7fa;
	--bg-elevated: #ffffff;
	--bg-card: #ffffff;
	--bg-hover: #f0f4f8;
	--bg-input: #f8fafc;
	--border: #e2e8f0;
	--border-strong: #cbd5e1;
	--text: #0f172a;
	--text-muted: #475569;
	--text-subtle: #64748b;
	--accent: #ea580c;
	--accent-hover: #c2410c;
	--accent-soft: rgba(234, 88, 12, 0.1);
	--public: #16a34a;
	--public-soft: rgba(22, 163, 74, 0.1);
	--private: #b45309;
	--private-soft: rgba(180, 83, 9, 0.1);
	--danger: #dc2626;
	--danger-soft: rgba(220, 38, 38, 0.1);
	--shadow: 0 16px 40px rgba(15, 23, 42, 0.12);
}

* { box-sizing: border-box; }

html, body {
	margin: 0;
	padding: 0;
	height: 100%;
	background: var(--bg);
	color: var(--text);
	font-family: var(--font-sans);
	font-size: 14px;
	line-height: 1.5;
	-webkit-font-smoothing: antialiased;
}

button, input, select {
	font: inherit;
	color: inherit;
}

a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }

.mono { font-family: var(--font-mono); font-size: 12.5px; }
.hidden { display: none !important; }

/* Buttons */
.btn {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	gap: 6px;
	padding: 7px 12px;
	border-radius: var(--radius-sm);
	border: 1px solid var(--border);
	background: var(--bg-card);
	color: var(--text);
	font-weight: 500;
	font-size: 13px;
	cursor: pointer;
	transition: background 0.15s, border-color 0.15s, opacity 0.15s;
	white-space: nowrap;
}
.btn:hover:not(:disabled) { background: var(--bg-hover); border-color: var(--border-strong); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }
.btn-primary {
	background: var(--accent);
	border-color: var(--accent);
	color: #fff;
}
.btn-primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
.btn-danger {
	color: var(--danger);
	border-color: rgba(239, 68, 68, 0.35);
	background: var(--danger-soft);
}
.btn-danger:hover:not(:disabled) { background: rgba(239, 68, 68, 0.22); }
.btn-ghost { background: transparent; border-color: transparent; }
.btn-ghost:hover:not(:disabled) { background: var(--bg-hover); border-color: transparent; }
.btn-sm { padding: 4px 9px; font-size: 12px; }
.btn-icon { padding: 6px; width: 32px; height: 32px; }

/* Inputs */
.input, .select {
	width: 100%;
	padding: 8px 11px;
	border-radius: var(--radius-sm);
	border: 1px solid var(--border);
	background: var(--bg-input);
	color: var(--text);
	font-size: 13px;
	outline: none;
	transition: border-color 0.15s;
}
.input:focus, .select:focus { border-color: var(--accent); }

/* Badges */
.badge {
	display: inline-flex;
	align-items: center;
	gap: 5px;
	padding: 2px 8px;
	border-radius: 999px;
	font-size: 11.5px;
	font-weight: 600;
	letter-spacing: 0.01em;
}
.badge-public { background: var(--public-soft); color: var(--public); }
.badge-private { background: var(--private-soft); color: var(--private); }
.badge-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }

/* Login View */
.login-shell {
	min-height: 100vh;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 24px;
	background:
		radial-gradient(600px circle at 20% 20%, rgba(249, 115, 22, 0.08), transparent 60%),
		radial-gradient(500px circle at 80% 80%, rgba(56, 189, 248, 0.06), transparent 60%),
		var(--bg);
}
.login-card {
	width: 100%;
	max-width: 400px;
	background: var(--bg-elevated);
	border: 1px solid var(--border);
	border-radius: 14px;
	padding: 32px;
	box-shadow: var(--shadow);
}
.brand-row {
	display: flex;
	align-items: center;
	gap: 10px;
}
.brand-mark {
	width: 34px;
	height: 34px;
	border-radius: 9px;
	background: linear-gradient(135deg, #f97316, #fb923c);
	color: #fff;
	display: flex;
	align-items: center;
	justify-content: center;
	font-weight: 800;
	font-size: 15px;
	letter-spacing: -0.03em;
	flex-shrink: 0;
}
.brand-name { font-weight: 700; font-size: 17px; letter-spacing: -0.02em; }
.brand-sub { font-size: 12px; color: var(--text-muted); }
.login-desc { margin: 14px 0 22px; color: var(--text-muted); font-size: 13px; }
.field { margin-bottom: 14px; }
.field label {
	display: block;
	font-size: 12px;
	font-weight: 600;
	color: var(--text-muted);
	margin-bottom: 6px;
}
.alert-error {
	padding: 10px 12px;
	border-radius: var(--radius-sm);
	background: var(--danger-soft);
	border: 1px solid rgba(239, 68, 68, 0.35);
	color: var(--danger);
	font-size: 12.5px;
	margin-bottom: 14px;
}

/* App Shell */
.app-shell {
	display: grid;
	grid-template-columns: 252px 1fr;
	height: 100vh;
	overflow: hidden;
}

.sidebar {
	background: var(--bg-elevated);
	border-right: 1px solid var(--border);
	display: flex;
	flex-direction: column;
	padding: 16px 14px;
	gap: 16px;
	overflow-y: auto;
}

.domain-pill {
	padding: 8px 10px;
	background: var(--bg-input);
	border: 1px solid var(--border);
	border-radius: var(--radius-sm);
	font-family: var(--font-mono);
	font-size: 11.5px;
	color: var(--text-muted);
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}

.nav-section-title {
	font-size: 11px;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.06em;
	color: var(--text-subtle);
	padding: 0 8px 6px;
}
.nav-list { display: flex; flex-direction: column; gap: 3px; }
.nav-item {
	display: flex;
	align-items: center;
	justify-content: space-between;
	padding: 8px 10px;
	border-radius: var(--radius-sm);
	border: none;
	background: transparent;
	color: var(--text-muted);
	cursor: pointer;
	font-size: 13px;
	font-weight: 500;
	text-align: left;
	width: 100%;
	transition: background 0.12s, color 0.12s;
}
.nav-item:hover { background: var(--bg-hover); color: var(--text); text-decoration: none; }
.nav-item.active { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.nav-count {
	font-family: var(--font-mono);
	font-size: 11px;
	padding: 1px 6px;
	border-radius: 999px;
	background: var(--bg-input);
	color: var(--text-muted);
}
.nav-item.active .nav-count { background: rgba(249, 115, 22, 0.2); color: var(--accent); }

.stats-card {
	background: var(--bg-card);
	border: 1px solid var(--border);
	border-radius: var(--radius);
	padding: 12px;
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.stats-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); }
.stats-val { font-family: var(--font-mono); color: var(--text); font-weight: 600; }
.vis-bar {
	height: 6px;
	border-radius: 999px;
	background: var(--bg-input);
	overflow: hidden;
	display: flex;
}
.vis-bar-pub { background: var(--public); height: 100%; }
.vis-bar-priv { background: var(--private); height: 100%; }

.sidebar-footer {
	margin-top: auto;
	display: flex;
	flex-direction: column;
	gap: 6px;
	padding-top: 12px;
	border-top: 1px solid var(--border);
}

/* Main Area */
.main {
	display: flex;
	flex-direction: column;
	min-width: 0;
	height: 100vh;
	overflow: hidden;
}

.topbar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 12px;
	padding: 12px 20px;
	border-bottom: 1px solid var(--border);
	background: var(--bg-elevated);
	flex-wrap: wrap;
}

.breadcrumbs {
	display: flex;
	align-items: center;
	gap: 4px;
	flex-wrap: wrap;
	min-width: 0;
}
.crumb {
	background: transparent;
	border: none;
	color: var(--text-muted);
	padding: 4px 7px;
	border-radius: var(--radius-sm);
	cursor: pointer;
	font-weight: 500;
	font-size: 13px;
}
.crumb:hover { background: var(--bg-hover); color: var(--text); }
.crumb.current { color: var(--text); font-weight: 600; }
.crumb-sep { color: var(--text-subtle); user-select: none; }

.toolbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.search-wrap { position: relative; width: 220px; }
.search-wrap input { padding-left: 30px; }
.search-icon {
	position: absolute;
	left: 9px;
	top: 50%;
	transform: translateY(-50%);
	color: var(--text-subtle);
	pointer-events: none;
	font-size: 13px;
}

.bulk-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 8px 20px;
	background: var(--accent-soft);
	border-bottom: 1px solid rgba(249, 115, 22, 0.3);
	font-size: 13px;
}

.content-scroll {
	flex: 1;
	overflow-y: auto;
	padding: 16px 20px 32px;
}

/* Table View */
.object-table {
	width: 100%;
	border-collapse: collapse;
	background: var(--bg-elevated);
	border: 1px solid var(--border);
	border-radius: var(--radius);
	overflow: hidden;
}
.object-table th {
	text-align: left;
	font-size: 11.5px;
	font-weight: 600;
	text-transform: uppercase;
	letter-spacing: 0.04em;
	color: var(--text-subtle);
	padding: 10px 12px;
	border-bottom: 1px solid var(--border);
	background: var(--bg-card);
}
.object-table td {
	padding: 9px 12px;
	border-bottom: 1px solid var(--border);
	vertical-align: middle;
}
.object-table tr:last-child td { border-bottom: none; }
.object-table tbody tr { cursor: pointer; transition: background 0.1s; }
.object-table tbody tr:hover { background: var(--bg-hover); }

.obj-name-cell { display: flex; align-items: center; gap: 10px; min-width: 0; }
.obj-thumb {
	width: 30px;
	height: 30px;
	border-radius: 6px;
	object-fit: cover;
	background: var(--bg-input);
	border: 1px solid var(--border);
	flex-shrink: 0;
}
.obj-icon {
	width: 30px;
	height: 30px;
	border-radius: 6px;
	background: var(--bg-input);
	border: 1px solid var(--border);
	display: flex;
	align-items: center;
	justify-content: center;
	font-size: 14px;
	flex-shrink: 0;
}
.obj-name {
	font-weight: 500;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
	max-width: 360px;
}
.row-actions { display: flex; align-items: center; justify-content: flex-end; gap: 4px; }

/* Grid View */
.object-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
	gap: 14px;
}
.grid-card {
	background: var(--bg-elevated);
	border: 1px solid var(--border);
	border-radius: var(--radius);
	overflow: hidden;
	cursor: pointer;
	display: flex;
	flex-direction: column;
	transition: border-color 0.15s, transform 0.12s;
}
.grid-card:hover { border-color: var(--accent); transform: translateY(-1px); }
.grid-preview {
	height: 124px;
	background: var(--bg-input);
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: hidden;
	position: relative;
}
.grid-preview img { width: 100%; height: 100%; object-fit: cover; }
.grid-preview .big-icon { font-size: 36px; opacity: 0.8; }
.grid-meta { padding: 10px; display: flex; flex-direction: column; gap: 6px; }
.grid-title {
	font-weight: 600;
	font-size: 12.5px;
	overflow: hidden;
	text-overflow: ellipsis;
	white-space: nowrap;
}
.grid-sub { display: flex; justify-content: space-between; align-items: center; font-size: 11.5px; color: var(--text-muted); }

/* Empty state */
.empty-state {
	border: 1.5px dashed var(--border-strong);
	border-radius: 14px;
	padding: 56px 24px;
	text-align: center;
	color: var(--text-muted);
	background: var(--bg-elevated);
}
.empty-state h3 { margin: 10px 0 6px; color: var(--text); font-size: 16px; }
.empty-state p { margin: 0 0 18px; font-size: 13px; }

/* Drop overlay */
.drop-overlay {
	position: fixed;
	inset: 0;
	background: rgba(11, 14, 19, 0.78);
	backdrop-filter: blur(4px);
	z-index: 90;
	display: flex;
	align-items: center;
	justify-content: center;
	pointer-events: none;
}
.drop-box {
	border: 2px dashed var(--accent);
	border-radius: 16px;
	padding: 42px 64px;
	background: var(--bg-elevated);
	text-align: center;
	box-shadow: var(--shadow);
}

/* Modal */
.modal-backdrop {
	position: fixed;
	inset: 0;
	background: rgba(0, 0, 0, 0.62);
	backdrop-filter: blur(3px);
	z-index: 60;
	display: flex;
	align-items: center;
	justify-content: center;
	padding: 20px;
}
.modal {
	width: 100%;
	max-width: 540px;
	background: var(--bg-elevated);
	border: 1px solid var(--border);
	border-radius: 14px;
	box-shadow: var(--shadow);
	overflow: hidden;
}
.modal-header {
	padding: 16px 20px;
	border-bottom: 1px solid var(--border);
	display: flex;
	align-items: center;
	justify-content: space-between;
}
.modal-header h3 { margin: 0; font-size: 15px; }
.modal-body { padding: 18px 20px; max-height: 70vh; overflow-y: auto; }
.modal-footer {
	padding: 14px 20px;
	border-top: 1px solid var(--border);
	display: flex;
	justify-content: flex-end;
	gap: 8px;
}

.dropzone {
	border: 1.5px dashed var(--border-strong);
	border-radius: var(--radius);
	padding: 24px;
	text-align: center;
	cursor: pointer;
	background: var(--bg-input);
	transition: border-color 0.15s, background 0.15s;
}
.dropzone:hover { border-color: var(--accent); background: var(--accent-soft); }

.upload-queue { margin-top: 14px; display: flex; flex-direction: column; gap: 8px; }
.upload-item {
	background: var(--bg-card);
	border: 1px solid var(--border);
	border-radius: var(--radius-sm);
	padding: 8px 10px;
	font-size: 12.5px;
}
.upload-item-top { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 6px; }
.progress-track { height: 5px; background: var(--bg-input); border-radius: 999px; overflow: hidden; }
.progress-fill { height: 100%; background: var(--accent); width: 0%; transition: width 0.15s; }

/* Inspector Drawer */
.drawer-backdrop {
	position: fixed;
	inset: 0;
	background: rgba(0, 0, 0, 0.5);
	z-index: 50;
	display: flex;
	justify-content: flex-end;
}
.drawer {
	width: 100%;
	max-width: 480px;
	height: 100%;
	background: var(--bg-elevated);
	border-left: 1px solid var(--border);
	display: flex;
	flex-direction: column;
	box-shadow: var(--shadow);
}
.drawer-header {
	padding: 16px 20px;
	border-bottom: 1px solid var(--border);
	display: flex;
	align-items: flex-start;
	justify-content: space-between;
	gap: 12px;
}
.drawer-title {
	font-family: var(--font-mono);
	font-size: 13px;
	font-weight: 600;
	word-break: break-all;
}
.drawer-body {
	flex: 1;
	overflow-y: auto;
	padding: 18px 20px;
	display: flex;
	flex-direction: column;
	gap: 18px;
}
.drawer-section {
	background: var(--bg-card);
	border: 1px solid var(--border);
	border-radius: var(--radius);
	padding: 14px;
	display: flex;
	flex-direction: column;
	gap: 10px;
}
.drawer-section h4 {
	margin: 0;
	font-size: 12px;
	text-transform: uppercase;
	letter-spacing: 0.05em;
	color: var(--text-subtle);
}
.preview-stage {
	background:
		linear-gradient(45deg, var(--bg-input) 25%, transparent 25%),
		linear-gradient(-45deg, var(--bg-input) 25%, transparent 25%),
		linear-gradient(45deg, transparent 75%, var(--bg-input) 75%),
		linear-gradient(-45deg, transparent 75%, var(--bg-input) 75%);
	background-size: 16px 16px;
	background-position: 0 0, 0 8px, 8px -8px, -8px 0;
	background-color: var(--bg);
	border: 1px solid var(--border);
	border-radius: var(--radius-sm);
	min-height: 150px;
	max-height: 280px;
	display: flex;
	align-items: center;
	justify-content: center;
	overflow: auto;
}
.preview-stage img, .preview-stage video {
	max-width: 100%;
	max-height: 270px;
	display: block;
}
.preview-code {
	width: 100%;
	margin: 0;
	padding: 12px;
	font-family: var(--font-mono);
	font-size: 12px;
	white-space: pre-wrap;
	word-break: break-word;
	background: var(--bg-input);
	align-self: stretch;
}

.inline-row { display: flex; gap: 8px; align-items: center; }
.kv-row { display: grid; grid-template-columns: 1fr 1fr auto; gap: 6px; align-items: center; }
.detail-grid { display: grid; grid-template-columns: 110px 1fr; gap: 6px 10px; font-size: 12.5px; }
.detail-label { color: var(--text-muted); }
.detail-val { font-family: var(--font-mono); word-break: break-all; }

/* Toasts */
.toast-stack {
	position: fixed;
	bottom: 20px;
	right: 20px;
	z-index: 100;
	display: flex;
	flex-direction: column;
	gap: 8px;
}
.toast {
	padding: 10px 14px;
	border-radius: var(--radius-sm);
	background: var(--bg-card);
	border: 1px solid var(--border-strong);
	color: var(--text);
	box-shadow: var(--shadow);
	font-size: 13px;
	max-width: 360px;
}
.toast-error { border-color: var(--danger); color: var(--danger); }
.toast-success { border-color: var(--public); }

.mobile-menu-btn { display: none; }
.sidebar-backdrop { display: none; }

@media (max-width: 820px) {
	.app-shell { grid-template-columns: 1fr; }
	.mobile-menu-btn { display: inline-flex; }
	.sidebar {
		position: fixed;
		inset: 0 auto 0 0;
		width: 268px;
		max-width: 82vw;
		z-index: 80;
		transform: translateX(-100%);
		transition: transform 0.18s ease;
		box-shadow: var(--shadow);
	}
	.sidebar.open { transform: translateX(0); }
	.sidebar-backdrop.open {
		display: block;
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		z-index: 75;
	}
	.search-wrap { width: 150px; }
}
`;
