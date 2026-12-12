export const CONSOLE_STYLES = `
:root {
	color-scheme: dark;
	--bg: #111112;
	--sidebar: #0c0c0d;
	--bg-elevated: #181819;
	--bg-card: #202022;
	--bg-hover: #28282a;
	--bg-input: #141415;
	--border: #28282b;
	--border-strong: #38383b;
	--text: #f1f1f2;
	--text-muted: #b1b1b6;
	--text-subtle: #929298;
	--accent: #f5f5f5;
	--accent-hover: #dcdcdc;
	--accent-soft: #242426;
	--danger: var(--text);
	--shadow: 0 16px 48px rgb(0 0 0 / 30%);
	--radius: 9px;
	--radius-sm: 6px;
	--font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
	--font-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

[data-theme="light"] {
	color-scheme: light;
	--bg: #fff;
	--sidebar: #fafafa;
	--bg-elevated: #fff;
	--bg-card: #fafafa;
	--bg-hover: #f2f2f3;
	--bg-input: #fff;
	--border: #e9e9eb;
	--border-strong: #d6d6d9;
	--text: #1b1b1d;
	--text-muted: #59595f;
	--text-subtle: #696970;
	--accent: #19191b;
	--accent-hover: #363638;
	--accent-soft: #eaeaec;
	--shadow: 0 16px 48px rgb(0 0 0 / 12%);
}

.icon { width: 16px; height: 16px; flex: none; pointer-events: none; }
:focus-visible { outline: 2px solid var(--text-muted); outline-offset: 2px; }
input[type="checkbox"] { accent-color: var(--accent); margin: 0; vertical-align: middle; cursor: pointer; }
input::placeholder { color: var(--text-subtle); }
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
	padding: 6px 11px;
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
	color: var(--bg);
}
.btn-primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
.btn-danger {
	color: var(--danger);
	border-color: var(--border-strong);
	background: var(--bg-card);
}
.btn-danger:hover:not(:disabled) { background: var(--bg-hover); }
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

/* Visibility and sign-in */
.badge { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--text-muted); }
.badge .icon { width: 14px; height: 14px; }
.login-shell {
	min-height: 100dvh;
	display: grid;
	place-items: center;
	padding: 24px;
}
.login-card { width: min(100%, 340px); min-width: 0; padding-bottom: 6vh; }
.brand-row { display: flex; align-items: center; gap: 10px; font-weight: 650; font-size: 18px; letter-spacing: -.04em; }
.brand-row .icon { width: 26px; height: 26px; stroke-width: 2; }
.brand-row > div { min-width: 0; }
.brand-sub { font-size: 12px; font-weight: 400; color: var(--text-muted); letter-spacing: 0; }
.login-card h1 { margin: 32px 0 6px; font-size: 24px; font-weight: 600; letter-spacing: -.04em; }
.login-desc { margin: 0 0 24px; color: var(--text-muted); font-size: 13px; overflow-wrap: anywhere; }
.login-card .btn, .login-card .input { height: 39px; }
.login-card .field { margin-bottom: 18px; }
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
	background: var(--bg-card);
	border: 1px solid var(--border-strong);
	color: var(--danger);
	font-size: 12.5px;
	margin-bottom: 14px;
}

/* App Shell */
.app-shell {
	display: grid;
	grid-template-columns: 232px minmax(0, 1fr);
	height: 100dvh;
	overflow: hidden;
	font-variant-numeric: tabular-nums;
}
.sidebar {
	background: var(--sidebar);
	border-right: 1px solid var(--border);
	display: flex;
	flex-direction: column;
	padding: 22px 12px 14px;
	gap: 24px;
	overflow-y: auto;
}
.sidebar > * { flex: none; }
.sidebar .brand-row { padding-inline: 10px; }
.brand-sub, .domain-pill { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.domain-pill { padding-inline: 10px; font-size: 12px; color: var(--text-subtle); }
#domain-pill { margin-top: -14px; }
.nav-section-title { font-size: 12px; font-weight: 500; color: var(--text-subtle); padding: 0 10px 7px; }
.nav-list { display: grid; gap: 2px; }
.nav-item {
	display: flex;
	align-items: center;
	gap: 10px;
	padding: 7px 10px;
	border-radius: var(--radius-sm);
	border: none;
	background: transparent;
	color: var(--text-muted);
	cursor: pointer;
	font-size: 13px;
	font-weight: 500;
	width: 100%;
	transition: background 0.12s, color 0.12s;
}
.nav-item:hover { background: var(--bg-hover); color: var(--text); text-decoration: none; }
.nav-item.active { background: var(--accent-soft); color: var(--text); }
.nav-count, .nav-item .icon + span + .icon { margin-left: auto; color: var(--text-subtle); font-size: 12px; }
.stats-card { margin-top: auto; padding: 0 10px; display: grid; gap: 7px; }
.stats-row { display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted); }
.stats-val { color: var(--text); font-weight: 500; }
.vis-bar { height: 4px; border-radius: 3px; background: var(--border); overflow: hidden; display: flex; }
.public-key::before, .private-key::before { content: ""; display: inline-block; width: 6px; height: 6px; border-radius: 50%; margin-right: 5px; }
.vis-bar-pub, .public-key::before { background: var(--text); }
.vis-bar-priv, .private-key::before { background: var(--text-subtle); }
.sidebar-footer { padding-top: 12px; border-top: 1px solid var(--border); }

/* Main Area */
.main {
	display: flex;
	flex-direction: column;
	min-width: 0;
	height: 100dvh;
	overflow: hidden;
}

.topbar, .toolbar-actions {
	display: flex;
	align-items: center;
	gap: 10px;
	padding-inline: 24px;
	border-bottom: 1px solid var(--border);
}
.topbar { justify-content: space-between; min-height: 65px; }
.topbar .inline-row:first-child { min-width: 0; }
.breadcrumbs { display: flex; align-items: center; gap: 8px; overflow-x: auto; scrollbar-width: none; }
.crumb { background: transparent; border: none; color: var(--text-muted); padding: 4px 0; cursor: pointer; font-size: 14px; white-space: nowrap; }
.crumb:hover { color: var(--text); }
.crumb.current { color: var(--text); font-weight: 600; }
.crumb-sep { color: var(--text-subtle); }
.toolbar-actions { min-height: 52px; color: var(--text-muted); }
.search-wrap { display: flex; align-items: center; min-width: 0; gap: 8px; margin-right: auto; }
.search-wrap input { width: 13ch; min-width: 0; border: none; background: transparent; font-size: 13px; padding: 5px 0; outline: none; }
.search-wrap:focus-within { color: var(--text); box-shadow: 0 1px var(--text-muted); }
.search-wrap input:focus, .search-wrap input:not(:placeholder-shown) { width: min(36vw, 340px); }
kbd { font: 11px var(--font-mono); padding: 1px 5px; border: 1px solid var(--border-strong); border-radius: 4px; }
.view-toggle { display: flex; gap: 2px; padding-left: 10px; border-left: 1px solid var(--border); }
.btn-icon { color: var(--text-subtle); }
.btn-icon:hover, .btn-icon[aria-pressed="true"] { color: var(--text); background: var(--bg-hover); }
.bulk-bar {
	display: flex;
	align-items: center;
	justify-content: space-between;
	gap: 10px;
	padding: 8px 20px;
	background: var(--accent-soft);
	border-bottom: 1px solid var(--border);
	font-size: 13px;
}

.content-scroll { flex: 1; overflow: auto; padding-bottom: 32px; }

/* Table View */
.object-table { width: 100%; border-spacing: 0; table-layout: fixed; font-size: 13px; }
.object-table th {
	text-align: left;
	font-size: 12px;
	font-weight: 500;
	color: var(--text-subtle);
	background: var(--sidebar);
	position: sticky;
	top: 0;
	z-index: 1;
}
.object-table th, .object-table td {
	padding: 9px 8px;
	border-bottom: 1px solid var(--border);
	vertical-align: middle;
	white-space: nowrap;
	overflow: hidden;
	text-overflow: ellipsis;
}
.object-table th:first-child { width: 48px; }
.object-table th:first-child, .object-table td:first-child { padding-left: 24px; }
.object-table th:nth-child(3) { width: 108px; }
.object-table th:nth-child(4) { width: 16%; }
.object-table th:nth-child(5) { width: 90px; }
.object-table th:nth-child(6) { width: 200px; }
.object-table th:last-child { width: 134px; }
.object-table :is(th,td):last-child { padding-right: 24px; }
.object-table tbody tr { cursor: pointer; transition: background 0.1s; }
.object-table tbody tr:hover, .object-table tr:has(:checked) { background: var(--bg-hover); }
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
.obj-icon { width: 30px; display: grid; place-items: center; flex: none; color: var(--text-muted); }
.obj-icon .icon { width: 19px; height: 19px; }
.obj-name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.row-actions { display: flex; align-items: center; justify-content: flex-end; }
.row-actions .btn:hover { background: var(--border-strong); }

/* Grid View */
.object-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
	gap: 14px;
	padding: 20px 24px;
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
.big-icon .icon { width: 38px; height: 38px; color: var(--text-muted); stroke-width: 1.3; }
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
.empty-state { padding: 18vh 20px 36px; text-align: center; color: var(--text-muted); }
.empty-state > .icon { width: 36px; height: 36px; stroke-width: 1.3; }
.empty-state h3 { margin: 10px 0 6px; color: var(--text); font-size: 16px; }
.empty-state p { margin: 0 0 18px; font-size: 13px; }

/* Drop overlay */
.drop-overlay {
	position: fixed;
	inset: 0;
	background: rgb(0 0 0 / 65%);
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
	border-radius: var(--radius);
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
.modal-body { padding: 18px 20px; max-height: min(70dvh, 100dvh - 170px); overflow-y: auto; }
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

.upload-fields { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 14px; }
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
.drawer-section { padding-bottom: 18px; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 10px; }
.drawer-section h4 { margin: 0; font-size: 13px; font-weight: 600; }
.drawer .inline-row > :is(input.input,select) { min-width: 0; flex: 1 1 130px; }
.drawer .inline-row, .bulk-bar, .bulk-bar .inline-row { flex-wrap: wrap; }
.preview-stage {
	background:
		linear-gradient(45deg, var(--border-strong) 25%, transparent 25%),
		linear-gradient(-45deg, var(--border-strong) 25%, transparent 25%),
		linear-gradient(45deg, transparent 75%, var(--border-strong) 75%),
		linear-gradient(-45deg, transparent 75%, var(--border-strong) 75%);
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
.toast-success { border-color: var(--text-muted); }

.mobile-menu-btn { display: none; }
.sidebar-backdrop { display: none; }

@media (max-width: 1090px) {
	.object-table :is(td,th):nth-child(4) { display: none; }
}
@media (max-width: 950px) {
	.object-table :is(td,th):nth-child(6) { display: none; }
}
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
		visibility: hidden;
	}
	.sidebar.open { visibility: visible; transform: translateX(0); box-shadow: var(--shadow); }
	.sidebar-backdrop.open {
		display: block;
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.55);
		z-index: 75;
	}
	.topbar, .toolbar-actions, .bulk-bar { padding-inline: 12px; }
	.object-table th:first-child, .object-table td:first-child { padding-left: 12px; }
	.object-table :is(th,td):last-child { padding-right: 12px; }
	.object-grid { padding: 12px; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; }
}
@media (max-width: 590px) {
	.object-table :is(td,th):nth-child(5) { display: none; }
	.object-table th:nth-child(3) { width: 78px; }
	.object-table th:last-child { width: 108px; }
	.obj-name-cell { gap: 4px; }
	.obj-icon, .obj-thumb { width: 20px; height: 20px; }
	.topbar .inline-row { gap: 4px; }
	#new-folder-btn span, kbd { display: none; }
	#new-folder-btn { height: 33px; padding: 7px; }
	.modal-backdrop { padding: 10px; }
	.upload-fields { grid-template-columns: minmax(0, 1fr); }
	.toast-stack { max-width: calc(100vw - 40px); }
	.toast { overflow-wrap: anywhere; }
}
@media (max-width: 410px) {
	.object-table th:nth-child(3) { width: 30px; }
	.object-table :is(th,td):nth-child(3), .object-table .badge { font-size: 0; }
	.object-table th:first-child { width: 34px; }
}
`;
