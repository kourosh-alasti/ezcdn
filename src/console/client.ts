import { icon } from "./icons";

export const CONSOLE_SCRIPT = `
(() => {
	const state = {
		mode: "standalone",
		user: null,
		authenticated: false,
		configured: true,
		config: {
			bucketLabel: "assets",
			defaultVisibility: "private",
			publicCacheControl: "public, max-age=3600, s-maxage=86400",
			maxUploadSize: 104857600,
			baseUrl: location.origin,
			objectUrlPrefix: "",
		},
		stats: null,
		prefix: "",
		visibilityFilter: "all",
		search: "",
		viewMode: localStorage.getItem("ezcdn-view") || "table",
		folders: [],
		objects: [],
		cursor: null,
		truncated: false,
		loading: false,
		listError: null,
		listSeq: 0,
		inspectorSeq: 0,
		uploading: false,
		selected: new Set(),
		activeObject: null,
		uploadFiles: [],
		dragDepth: 0,
	};

	const $ = (id) => document.getElementById(id);

	function esc(str) {
		return String(str ?? "")
			.replace(/&/g, "&amp;")
			.replace(/</g, "&lt;")
			.replace(/>/g, "&gt;")
			.replace(/"/g, "&quot;")
			.replace(/'/g, "&#39;");
	}

	function encodeKey(key) {
		return key.split("/").map(encodeURIComponent).join("/");
	}

	function encodeBase64Url(str) {
		const bytes = new TextEncoder().encode(str);
		let bin = "";
		for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
		return btoa(bin).replace(/\\+/g, "-").replace(/\\//g, "_").replace(/=+$/, "");
	}

	/**
	 * Builds a same-origin URL for authenticated console requests (thumbnails, previews, downloads)
	 * so host-only console session cookies work even when PUBLIC_BASE_URL points to another origin.
	 */
	function sameOriginUrl(key) {
		if (state.mode === "cloudflare-access") {
			return location.origin + "/api/v1/content/_b64/" + encodeBase64Url(key);
		}
		const prefix = state.config.objectUrlPrefix || "";
		if (prefix === "/o" && key.includes("%")) {
			return location.origin + "/o/_b64/" + encodeBase64Url(key);
		}
		return location.origin + prefix + "/" + encodeKey(key);
	}

	function formatBytes(bytes) {
		if (bytes === 0) return "0 B";
		const units = ["B", "KB", "MB", "GB", "TB"];
		const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
		const val = bytes / Math.pow(1024, idx);
		return (idx === 0 ? val : val.toFixed(val >= 100 ? 0 : 1)) + " " + units[idx];
	}

	function formatDate(iso) {
		try {
			return new Date(iso).toLocaleString(undefined, {
				year: "numeric",
				month: "short",
				day: "numeric",
				hour: "2-digit",
				minute: "2-digit",
			});
		} catch {
			return iso;
		}
	}

	function fileIcon(contentType) {
		const ct = (contentType || "").toLowerCase();
		if (ct.startsWith("video/")) return '${icon("video")}';
		if (ct.startsWith("audio/")) return '${icon("audio")}';
		if (ct.includes("zip") || ct.includes("tar")) return '${icon("box")}';
		if (ct.includes("json") || ct.includes("javascript") || ct.includes("xml")) return '${icon("code")}';
		if (ct.startsWith("text/") || ct.includes("pdf")) return '${icon("text")}';
		return '${icon("file")}';
	}

	function visibilityLabel(obj) {
		return obj.visibility === "public"
			? '<span class="badge" title="Public">${icon("globe")}Public</span>'
			: '<span class="badge" title="Private">${icon("lock")}Private</span>';
	}

	function toast(message, type = "info") {
		const stack = $("toast-stack");
		const el = document.createElement("div");
		el.className = "toast" + (type === "error" ? " toast-error" : type === "success" ? " toast-success" : "");
		el.textContent = message;
		stack.appendChild(el);
		setTimeout(() => el.remove(), 3500);
	}

	async function copyText(text, label = "Copied to clipboard") {
		try {
			await navigator.clipboard.writeText(text);
			toast(label, "success");
		} catch {
			toast("Failed to copy to clipboard", "error");
		}
	}

	async function api(path, options = {}) {
		const res = await fetch(path, {
			credentials: "same-origin",
			...options,
		});
		const json = await res.json().catch(() => ({ success: false, error: "Unexpected response" }));
		if (!res.ok || json.success === false) {
			const err = new Error(json.error || "Request failed (" + res.status + ")");
			err.status = res.status;
			throw err;
		}
		return json.data;
	}

	function applyTheme(theme) {
		document.documentElement.setAttribute("data-theme", theme);
		localStorage.setItem("ezcdn-theme", theme);
		const btn = $("theme-btn");
		if (btn) btn.querySelector("span").textContent = theme === "light" ? "Dark theme" : "Light theme";
	}

	// ---- Session & Bootstrap ----
	async function init() {
		const loginToken = new URLSearchParams(location.hash.slice(1)).get("login");
		if (loginToken !== null) {
			history.replaceState(null, "", location.pathname + location.search);
		}
		applyTheme(localStorage.getItem("ezcdn-theme") || "dark");
		bindStaticEvents();

		try {
			const data = await api("/api/v1/auth/session");
			state.mode = data.mode || "standalone";
			state.user = data.user || null;
			state.authenticated = data.authenticated;
			state.configured = data.configured;
			state.config = data.config;
			updateBrandLabels();
			if (loginToken && state.mode === "standalone" && !state.authenticated) {
				await signIn({ loginToken });
				return;
			}
			if (state.authenticated) {
				showApp();
				await Promise.all([loadStats(), loadObjects()]);
			} else {
				showLogin();
			}
		} catch (err) {
			showLogin(err.message);
		}
	}

	async function signIn(credentials) {
		await api("/api/v1/auth/login", {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(credentials),
		});
		$("login-api-key").value = "";
		state.authenticated = true;
		showApp();
		await Promise.all([loadStats(), loadObjects()]);
	}

	function updateBrandLabels() {
		const label = state.config.bucketLabel || "assets";
		$("sidebar-bucket-label").textContent = label;
		$("login-bucket-label").textContent = label;
		const servingBase = (state.config.baseUrl || location.origin) + (state.config.objectUrlPrefix || "");
		$("domain-pill").textContent = servingBase;
		$("upload-visibility").value = state.config.defaultVisibility || "private";

		const userBadge = $("everyapp-user-badge");
		const logoutBtn = $("logout-btn");
		if (state.mode === "everyapp") {
			if (logoutBtn) logoutBtn.classList.add("hidden");
			if (userBadge && state.user) {
				userBadge.textContent = state.user.email + " (" + state.user.orgRole + ")";
				userBadge.classList.remove("hidden");
			}
		} else {
			if (logoutBtn) logoutBtn.classList.remove("hidden");
			if (userBadge) userBadge.classList.add("hidden");
		}
	}

	function showLogin(errorMsg) {
		$("login-view").classList.remove("hidden");
		$("app-view").classList.add("hidden");
		const errEl = $("login-error");
		if (!state.configured) {
			errEl.textContent = "Server API_KEY is not configured. Set API_KEY via wrangler secret or .dev.vars.";
			errEl.classList.remove("hidden");
		} else if (errorMsg) {
			errEl.textContent = errorMsg;
			errEl.classList.remove("hidden");
		} else {
			errEl.classList.add("hidden");
		}
		setTimeout(() => $("login-api-key")?.focus(), 20);
	}

	function showApp() {
		$("login-view").classList.add("hidden");
		$("app-view").classList.remove("hidden");
	}

	// ---- Data Loading ----
	async function loadStats() {
		try {
			const data = await api("/api/v1/stats");
			state.stats = data;
			renderStats();
		} catch {
			// non-blocking
		}
	}

	function renderStats() {
		const s = state.stats;
		if (!s) return;
		$("stat-total-objects").textContent = String(s.totalObjects) + (s.truncated ? "+" : "");
		$("stat-total-size").textContent = formatBytes(s.totalBytes);
		$("stat-public-count").textContent = String(s.publicCount);
		$("stat-private-count").textContent = String(s.privateCount);
		$("nav-count-all").textContent = String(s.totalObjects);
		$("nav-count-public").textContent = String(s.publicCount);
		$("nav-count-private").textContent = String(s.privateCount);

		const total = Math.max(s.totalObjects, 1);
		$("vis-bar-pub").style.width = ((s.publicCount / total) * 100).toFixed(1) + "%";
		$("vis-bar-priv").style.width = ((s.privateCount / total) * 100).toFixed(1) + "%";
	}

	async function loadObjects(append = false) {
		const seq = ++state.listSeq;
		if (!append) {
			state.loading = true;
			state.listError = null;
			state.cursor = null;
			state.truncated = false;
			state.selected.clear();
			state.folders = [];
			state.objects = [];
			updateBulkBar();
			renderObjectList();
		}
		renderBreadcrumbs();

		const params = new URLSearchParams();
		if (state.prefix) params.set("prefix", state.prefix);
		params.set("delimiter", "/");
		params.set("limit", "100");
		if (state.visibilityFilter !== "all") params.set("visibility", state.visibilityFilter);
		if (state.search.trim()) params.set("search", state.search.trim());
		if (append && state.cursor) params.set("cursor", state.cursor);

		try {
			const data = await api("/api/v1/objects?" + params.toString());
			if (seq !== state.listSeq) return;
			state.folders = append ? [...state.folders, ...data.folders] : data.folders;
			state.objects = append ? [...state.objects, ...data.objects] : data.objects;
			state.truncated = data.truncated;
			state.cursor = data.cursor;
		} catch (err) {
			if (seq !== state.listSeq) return;
			if (append) {
				toast(err.message, "error");
				return;
			}
			state.listError = err.message;
		}
		state.loading = false;
		renderObjectList();
	}

	// ---- Rendering ----
	function renderBreadcrumbs() {
		const el = $("breadcrumbs");
		const parts = state.prefix ? state.prefix.replace(/\\/+$/, "").split("/") : [];
		let html = '<button class="crumb' + (parts.length === 0 ? " current" : "") + '" data-prefix="">' + esc(state.config.bucketLabel || "assets") + "</button>";
		let acc = "";
		parts.forEach((part, idx) => {
			acc += part + "/";
			const isLast = idx === parts.length - 1;
			html += '<span class="crumb-sep">/</span><button class="crumb' + (isLast ? " current" : "") + '" data-prefix="' + esc(acc) + '">' + esc(part) + "</button>";
		});
		el.innerHTML = html;
		el.scrollLeft = el.scrollWidth;
	}

	function updateBulkBar() {
		const count = state.selected.size;
		const bar = $("bulk-bar");
		if (count === 0) {
			bar.classList.add("hidden");
		} else {
			bar.classList.remove("hidden");
			$("bulk-count").textContent = count + " selected";
		}
	}

	function renderObjectList() {
		$("view-table-btn").setAttribute("aria-pressed", String(state.viewMode === "table"));
		$("view-grid-btn").setAttribute("aria-pressed", String(state.viewMode === "grid"));
		const container = $("object-list");
		const loadMoreWrap = $("load-more-wrap");
		loadMoreWrap.classList.toggle("hidden", !state.truncated);

		if (state.loading) {
			container.innerHTML = '<div class="empty-state"><p style="margin:0">Loading objects...</p></div>';
			return;
		}
		if (state.listError !== null) {
			container.innerHTML = '<div class="empty-state"><h3>Couldn’t load objects</h3><p>' + esc(state.listError) + '</p><button class="btn" id="retry-btn">Try again</button></div>';
			$("retry-btn").onclick = () => loadObjects();
			return;
		}

		if (state.folders.length === 0 && state.objects.length === 0) {
			if (state.truncated) {
				container.innerHTML = '<div class="empty-state">${icon("search")}<h3>No matches yet</h3><p>Choose Load more to check the next page.</p></div>';
				return;
			}
			const filtered = state.search.trim() || state.visibilityFilter !== "all";
			container.innerHTML =
				'<div class="empty-state">' +
				(filtered ? '${icon("search")}<h3>No matching objects</h3><p>Try another search or visibility filter.</p>'
					: '${icon("folder")}<h3>No objects yet</h3><p>Drop files here or choose files to upload.</p><button class="btn" id="empty-upload-btn">Choose files</button>') +
				"</div>";
			$("empty-upload-btn")?.addEventListener("click", () => openUploadModal());
			return;
		}

		if (state.viewMode === "grid") {
			renderGridView(container);
		} else {
			renderTableView(container);
		}
	}

	function renderTableView(container) {
		const allSelected = state.objects.length > 0 && state.objects.every((o) => state.selected.has(o.key));
		let rows = "";

		for (const folder of state.folders) {
			rows +=
				'<tr tabindex="0" role="button" data-folder="' + esc(folder.prefix) + '">' +
				'<td></td>' +
				'<td><div class="obj-name-cell"><div class="obj-icon">${icon("folder")}</div><span class="obj-name">' + esc(folder.name) + '/</span></div></td>' +
				'<td><span style="color:var(--text-subtle)">Folder</span></td>' +
				'<td class="mono" style="color:var(--text-subtle)">—</td>' +
				'<td class="mono" style="color:var(--text-subtle)">—</td>' +
				'<td style="color:var(--text-subtle)">—</td>' +
				'<td><div class="row-actions">' +
				'<button class="btn btn-icon btn-ghost" title="Delete" aria-label="Delete" data-action="delete-folder" data-folder="' + esc(folder.prefix) + '">${icon("trash")}</button>' +
				"</div></td></tr>";
		}

		for (const obj of state.objects) {
			const checked = state.selected.has(obj.key) ? " checked" : "";
			const displayName = state.prefix && obj.key.startsWith(state.prefix) ? obj.key.slice(state.prefix.length) : obj.key;
			const isImage = (obj.contentType || "").startsWith("image/");
			const localUrl = sameOriginUrl(obj.key);
			const thumb = isImage
				? '<img class="obj-thumb" src="' + esc(localUrl) + '" loading="lazy" alt="" />'
				: '<div class="obj-icon">' + fileIcon(obj.contentType) + "</div>";
			const visBadge = visibilityLabel(obj);

			rows +=
				'<tr tabindex="0" role="button" data-key="' + esc(obj.key) + '">' +
				'<td><input type="checkbox" aria-label="Select ' + esc(obj.key) + '" class="row-check" data-key="' + esc(obj.key) + '"' + checked + " /></td>" +
				'<td><div class="obj-name-cell">' + thumb + '<span class="obj-name" title="' + esc(obj.key) + '">' + esc(displayName) + "</span></div></td>" +
				"<td>" + visBadge + "</td>" +
				'<td class="mono" title="' + esc(obj.contentType) + '" style="color:var(--text-muted)">' + esc((obj.contentType || "").split(";")[0]) + "</td>" +
				'<td class="mono">' + formatBytes(obj.size) + "</td>" +
				'<td style="color:var(--text-muted);font-size:12.5px">' + esc(formatDate(obj.uploaded)) + "</td>" +
				'<td><div class="row-actions">' +
				'<button class="btn btn-icon btn-ghost" title="Copy URL" aria-label="Copy URL" data-action="copy-url" data-key="' + esc(obj.key) + '">${icon("link")}</button>' +
				'<button class="btn btn-icon btn-ghost" title="Download" aria-label="Download" data-action="download" data-key="' + esc(obj.key) + '">${icon("download")}</button>' +
				'<button class="btn btn-icon btn-ghost" title="Delete" aria-label="Delete" data-action="delete" data-key="' + esc(obj.key) + '">${icon("trash")}</button>' +
				"</div></td></tr>";
		}

		container.innerHTML =
			'<table class="object-table"><thead><tr>' +
			'<th><input type="checkbox" aria-label="Select all" id="select-all-check"' + (allSelected ? " checked" : "") + " /></th>" +
			"<th>Name</th><th>Visibility</th><th>Type</th><th>Size</th><th>Uploaded</th><th style='text-align:right'>Actions</th>" +
			"</tr></thead><tbody>" + rows + "</tbody></table>";
	}

	function renderGridView(container) {
		let cards = "";

		for (const folder of state.folders) {
			cards +=
				'<div class="grid-card" tabindex="0" role="button" data-folder="' + esc(folder.prefix) + '">' +
				'<div class="grid-preview"><span class="big-icon">${icon("folder")}</span></div>' +
				'<div class="grid-meta"><div class="grid-title">' + esc(folder.name) + '/</div>' +
				'<div class="grid-sub"><span>Folder</span></div></div></div>';
		}

		for (const obj of state.objects) {
			const displayName = state.prefix && obj.key.startsWith(state.prefix) ? obj.key.slice(state.prefix.length) : obj.key;
			const isImage = (obj.contentType || "").startsWith("image/");
			const localUrl = sameOriginUrl(obj.key);
			const preview = isImage
				? '<img src="' + esc(localUrl) + '" loading="lazy" alt="" />'
				: '<span class="big-icon">' + fileIcon(obj.contentType) + "</span>";
			const visBadge = visibilityLabel(obj);

			cards +=
				'<div class="grid-card" tabindex="0" role="button" data-key="' + esc(obj.key) + '">' +
				'<div class="grid-preview">' + preview + "</div>" +
				'<div class="grid-meta"><div class="grid-title" title="' + esc(obj.key) + '">' + esc(displayName) + "</div>" +
				'<div class="grid-sub">' + visBadge + '<span class="mono">' + formatBytes(obj.size) + "</span></div></div></div>";
		}

		container.innerHTML = '<div class="object-grid">' + cards + "</div>";
	}

	// ---- Inspector Drawer ----
	async function openInspector(key) {
		try {
			const obj = await api("/api/v1/objects/meta/" + encodeKey(key));
			state.activeObject = obj;
			renderInspector(obj);
			$("drawer-backdrop").classList.remove("hidden");
		} catch (err) {
			toast(err.message, "error");
		}
	}

	function closeInspector() {
		state.inspectorSeq++;
		state.activeObject = null;
		$("drawer-backdrop").classList.add("hidden");
	}

	async function renderInspector(obj) {
		const seq = ++state.inspectorSeq;
		const localUrl = sameOriginUrl(obj.key);
		$("drawer-key").textContent = obj.key;
		$("drawer-vis-badge").innerHTML = visibilityLabel(obj);
		$("drawer-direct-url").value = obj.url;
		$("drawer-open-link").href = localUrl;
		$("drawer-download-link").href = localUrl + "?download=1";
		$("drawer-toggle-vis-btn").textContent = obj.visibility === "public" ? "Switch to Private" : "Switch to Public";
		$("drawer-signed-output").classList.add("hidden");
		$("drawer-move-dest").value = obj.key;

		// Metadata fields
		$("meta-content-type").value = obj.httpMetadata?.contentType || obj.contentType || "";
		$("meta-cache-control").value = obj.httpMetadata?.cacheControl || "";
		$("meta-content-disposition").value = obj.httpMetadata?.contentDisposition || "";

		const customEntries = Object.entries(obj.customMetadata || {}).filter(([k]) => k !== "visibility");
		renderCustomMetaRows(customEntries);

		// Details
		$("detail-size").textContent = formatBytes(obj.size) + " (" + obj.size.toLocaleString() + " bytes)";
		$("detail-etag").textContent = obj.httpEtag || obj.etag;
		$("detail-uploaded").textContent = formatDate(obj.uploaded);

		// Preview (uses same-origin URL so console session cookies authenticate private objects)
		const stage = $("drawer-preview");
		const ct = (obj.contentType || "").toLowerCase();
		if (ct.startsWith("image/")) {
			stage.innerHTML = '<img src="' + esc(localUrl) + '" alt="' + esc(obj.key) + '" />';
		} else if (ct.startsWith("video/")) {
			stage.innerHTML = '<video controls src="' + esc(localUrl) + '"></video>';
		} else if (ct.startsWith("audio/")) {
			stage.innerHTML = '<audio controls src="' + esc(localUrl) + '" style="width:90%"></audio>';
		} else if (
			(ct.startsWith("text/") || ct.includes("json") || ct.includes("javascript") || ct.includes("xml") || ct.includes("yaml")) &&
			obj.size <= 262144
		) {
			stage.innerHTML = '<pre class="preview-code">Loading preview...</pre>';
			try {
				const res = await fetch(localUrl, { credentials: "same-origin" });
				if (!res.ok) {
					throw new Error("Preview failed (" + res.status + ")");
				}
				const txt = await res.text();
				if (seq !== state.inspectorSeq || state.activeObject?.key !== obj.key) return;
				const pre = document.createElement("pre");
				pre.className = "preview-code";
				pre.textContent = txt.slice(0, 20000);
				stage.innerHTML = "";
				stage.appendChild(pre);
			} catch {
				if (seq !== state.inspectorSeq || state.activeObject?.key !== obj.key) return;
				stage.innerHTML = '<span style="color:var(--text-muted)">Preview unavailable</span>';
			}
		} else {
			stage.innerHTML =
				'<div style="text-align:center;padding:20px;color:var(--text-muted)">' +
				'<div class="mono" style="font-size:20px;margin-bottom:6px">' + fileIcon(obj.contentType) + "</div>" +
				'<div>' + esc(obj.contentType) + "</div></div>";
		}
	}

	function renderCustomMetaRows(entries) {
		const container = $("custom-meta-rows");
		container.innerHTML = "";
		for (const [k, v] of entries) {
			addCustomMetaRow(k, v);
		}
	}

	function addCustomMetaRow(key = "", val = "") {
		const container = $("custom-meta-rows");
		const row = document.createElement("div");
		row.className = "kv-row";
		row.innerHTML =
			'<input class="input meta-k" placeholder="key" value="' + esc(key) + '" />' +
			'<input class="input meta-v" placeholder="value" value="' + esc(val) + '" />' +
			'<button type="button" class="btn btn-sm btn-ghost" aria-label="Remove">${icon("close")}</button>';
		row.querySelector("button").addEventListener("click", () => row.remove());
		container.appendChild(row);
	}

	// ---- Upload Modal ----
	function openUploadModal(files = []) {
		if (state.uploading) {
			toast("Wait for the active upload batch to finish before adding more files", "info");
			return;
		}
		state.uploadFiles = Array.from(files);
		$("upload-prefix").value = state.prefix;
		$("upload-cache-control").value = "";
		$("upload-visibility").value = state.config.defaultVisibility || "private";
		renderUploadQueue();
		$("upload-modal-backdrop").classList.remove("hidden");
	}

	function closeUploadModal() {
		if (state.uploading) return;
		$("upload-modal-backdrop").classList.add("hidden");
		state.uploadFiles = [];
		$("upload-file-input").value = "";
	}

	function renderUploadQueue() {
		const queue = $("upload-queue");
		if (state.uploadFiles.length === 0) {
			queue.innerHTML = "";
			$("start-upload-btn").disabled = true;
			return;
		}
		$("start-upload-btn").disabled = false;
		queue.innerHTML = state.uploadFiles
			.map(
				(f, i) =>
					'<div class="upload-item" id="upload-item-' + i + '">' +
					'<div class="upload-item-top"><span class="mono" style="overflow:hidden;text-overflow:ellipsis">' +
					esc(f.name) + '</span><span id="upload-status-' + i + '" style="color:var(--text-muted)">' + formatBytes(f.size) + "</span></div>" +
					'<div class="progress-track"><div class="progress-fill" id="upload-bar-' + i + '"></div></div></div>',
			)
			.join("");
	}

	function uploadSingleFile(file, idx, prefix, visibility, cacheControl) {
		return new Promise((resolve, reject) => {
			const form = new FormData();
			form.append("file", file);
			if (prefix) form.append("prefix", prefix);
			form.append("visibility", visibility);
			if (cacheControl) form.append("cacheControl", cacheControl);

			const xhr = new XMLHttpRequest();
			xhr.open("POST", "/api/v1/objects");
			xhr.withCredentials = true;

			xhr.upload.onprogress = (ev) => {
				if (ev.lengthComputable) {
					const pct = Math.round((ev.loaded / ev.total) * 100);
					const bar = $("upload-bar-" + idx);
					const status = $("upload-status-" + idx);
					if (bar) bar.style.width = pct + "%";
					if (status) status.textContent = pct + "%";
				}
			};

			xhr.onload = () => {
				const bar = $("upload-bar-" + idx);
				const status = $("upload-status-" + idx);
				if (xhr.status >= 200 && xhr.status < 300) {
					if (bar) bar.style.width = "100%";
					if (status) status.textContent = "Done";
					resolve();
				} else {
					let msg = "Failed";
					try {
						msg = JSON.parse(xhr.responseText).error || msg;
					} catch {}
					if (status) {
						status.textContent = msg;
						status.style.color = "var(--danger)";
					}
					reject(new Error(msg));
				}
			};
			xhr.onerror = () => reject(new Error("Network error"));
			xhr.send(form);
		});
	}

	async function startUploads() {
		if (state.uploading) return;
		const batch = [...state.uploadFiles];
		if (batch.length === 0) return;

		state.uploading = true;
		const prefix = $("upload-prefix").value.trim();
		const visibility = $("upload-visibility").value;
		const cacheControl = $("upload-cache-control").value.trim();
		const btn = $("start-upload-btn");
		btn.disabled = true;

		let okCount = 0;
		try {
			for (let i = 0; i < batch.length; i++) {
				try {
					await uploadSingleFile(batch[i], i, prefix, visibility, cacheControl);
					okCount++;
				} catch (err) {
					toast(batch[i].name + ": " + err.message, "error");
				}
			}

			if (okCount > 0) {
				toast("Uploaded " + okCount + " object" + (okCount === 1 ? "" : "s"), "success");
				await Promise.all([loadObjects(), loadStats()]);
			}
		} finally {
			state.uploading = false;
		}

		if (okCount === batch.length) {
			setTimeout(closeUploadModal, 350);
		} else {
			btn.disabled = false;
		}
	}

	// ---- Event Bindings ----
	function bindStaticEvents() {
		// Login form
		$("login-form").addEventListener("submit", async (e) => {
			e.preventDefault();
			const apiKey = $("login-api-key").value.trim();
			if (!apiKey) return;
			const btn = $("login-submit-btn");
			btn.disabled = true;
			$("login-error").classList.add("hidden");
			try {
				await signIn({ apiKey });
			} catch (err) {
				$("login-error").textContent = err.message;
				$("login-error").classList.remove("hidden");
			} finally {
				btn.disabled = false;
			}
		});

		// Logout & Theme
		$("logout-btn").addEventListener("click", async () => {
			if (state.mode === "cloudflare-access") {
				location.assign("/cdn-cgi/access/logout");
				return;
			}
			await fetch("/api/v1/auth/logout", { method: "POST", credentials: "same-origin" });
			state.authenticated = false;
			closeInspector();
			showLogin();
		});

		$("theme-btn").addEventListener("click", () => {
			const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
			applyTheme(next);
		});

		// Mobile sidebar drawer
		const closeMobileSidebar = () => {
			$("sidebar")?.classList.remove("open");
			$("sidebar-backdrop")?.classList.remove("open");
		};
		$("mobile-menu-btn")?.addEventListener("click", () => {
			$("sidebar")?.classList.toggle("open");
			$("sidebar-backdrop")?.classList.toggle("open");
		});
		$("sidebar-backdrop")?.addEventListener("click", closeMobileSidebar);

		// Visibility nav filters
		document.querySelectorAll("[data-vis-filter]").forEach((btn) => {
			btn.addEventListener("click", () => {
				state.visibilityFilter = btn.getAttribute("data-vis-filter") || "all";
				document.querySelectorAll("[data-vis-filter]").forEach((b) => b.classList.remove("active"));
				btn.classList.add("active");
				closeMobileSidebar();
				loadObjects();
			});
		});

		// Breadcrumbs
		$("breadcrumbs").addEventListener("click", (e) => {
			const btn = e.target.closest("[data-prefix]");
			if (!btn) return;
			state.prefix = btn.getAttribute("data-prefix") || "";
			loadObjects();
		});

		// Search
		let searchTimer;
		$("search-input").addEventListener("input", (e) => {
			state.search = e.target.value;
			clearTimeout(searchTimer);
			searchTimer = setTimeout(() => loadObjects(), 200);
		});

		// View mode toggle
		$("view-table-btn").addEventListener("click", () => {
			state.viewMode = "table";
			localStorage.setItem("ezcdn-view", "table");
			renderObjectList();
		});
		$("view-grid-btn").addEventListener("click", () => {
			state.viewMode = "grid";
			localStorage.setItem("ezcdn-view", "grid");
			renderObjectList();
		});

		// New folder
		$("new-folder-btn").addEventListener("click", async () => {
			const name = prompt("New folder name (inside '" + (state.prefix || "/") + "'):");
			if (!name || !name.trim()) return;
			const fullPrefix = (state.prefix || "") + name.trim().replace(/^\\/+|\\/+$/g, "");
			try {
				await api("/api/v1/objects/folders", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ prefix: fullPrefix }),
				});
				toast("Created folder " + fullPrefix + "/", "success");
				await loadObjects();
			} catch (err) {
				toast(err.message, "error");
			}
		});

		// Upload modal triggers
		$("open-upload-btn").addEventListener("click", () => openUploadModal());
		$("close-upload-btn").addEventListener("click", closeUploadModal);
		$("cancel-upload-btn").addEventListener("click", closeUploadModal);
		$("upload-dropzone").addEventListener("click", () => $("upload-file-input").click());
		$("upload-file-input").addEventListener("change", (e) => {
			if (state.uploading) return;
			state.uploadFiles = [...state.uploadFiles, ...Array.from(e.target.files || [])];
			renderUploadQueue();
		});
		$("start-upload-btn").addEventListener("click", startUploads);

		// Load more
		$("load-more-btn").addEventListener("click", () => loadObjects(true));
		$("refresh-btn").addEventListener("click", () => Promise.all([loadObjects(), loadStats()]));

		// Object list delegation
		$("object-list").addEventListener("click", async (e) => {
			if (e.target.id === "select-all-check") {
				if (e.target.checked) {
					state.objects.forEach((o) => state.selected.add(o.key));
				} else {
					state.selected.clear();
				}
				updateBulkBar();
				renderObjectList();
				return;
			}

			if (e.target.classList.contains("row-check")) {
				const key = e.target.getAttribute("data-key");
				if (e.target.checked) state.selected.add(key);
				else state.selected.delete(key);
				updateBulkBar();
				return;
			}

			const actionBtn = e.target.closest("[data-action]");
			if (actionBtn) {
				e.stopPropagation();
				const action = actionBtn.getAttribute("data-action");
				const key = actionBtn.getAttribute("data-key");
				const folder = actionBtn.getAttribute("data-folder");
				const obj = state.objects.find((o) => o.key === key);

				if (action === "copy-url" && obj) {
					copyText(obj.url, "Copied asset URL");
				} else if (action === "download" && obj) {
					window.open(sameOriginUrl(obj.key) + "?download=1", "_blank", "noopener");
				} else if (action === "delete" && key) {
					if (!confirm("Delete '" + key + "'?")) return;
					try {
						await api("/api/v1/objects/" + encodeKey(key), { method: "DELETE" });
						toast("Deleted " + key, "success");
						if (state.activeObject?.key === key) closeInspector();
						await Promise.all([loadObjects(), loadStats()]);
					} catch (err) {
						toast(err.message, "error");
					}
				} else if (action === "delete-folder" && folder) {
					if (!confirm("Recursively delete folder '" + folder + "' and ALL objects inside it?")) return;
					try {
						const res = await api("/api/v1/objects/batch-delete", {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({ prefixes: [folder] }),
						});
						toast("Deleted " + res.deletedCount + " object(s)", "success");
						await Promise.all([loadObjects(), loadStats()]);
					} catch (err) {
						toast(err.message, "error");
					}
				}
				return;
			}

			const folderEl = e.target.closest("[data-folder]");
			if (folderEl) {
				state.prefix = folderEl.getAttribute("data-folder") || "";
				loadObjects();
				return;
			}

			const keyEl = e.target.closest("[data-key]");
			if (keyEl) {
				openInspector(keyEl.getAttribute("data-key"));
			}
		});

		$("object-list").addEventListener("keydown", (e) => {
			if (e.key !== "Enter" && e.key !== " ") return;
			if (e.target.tagName === "INPUT" || e.target.tagName === "BUTTON") return;
			const folderEl = e.target.closest("[data-folder]");
			if (folderEl) {
				e.preventDefault();
				state.prefix = folderEl.getAttribute("data-folder") || "";
				loadObjects();
				return;
			}
			const keyEl = e.target.closest("[data-key]");
			if (keyEl) {
				e.preventDefault();
				openInspector(keyEl.getAttribute("data-key"));
			}
		});

		// Bulk actions
		$("bulk-clear-btn").addEventListener("click", () => {
			state.selected.clear();
			updateBulkBar();
			renderObjectList();
		});
		$("bulk-delete-btn").addEventListener("click", async () => {
			const keys = Array.from(state.selected);
			if (!keys.length || !confirm("Delete " + keys.length + " selected object(s)?")) return;
			try {
				await api("/api/v1/objects/batch-delete", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ keys }),
				});
				toast("Deleted " + keys.length + " object(s)", "success");
				await Promise.all([loadObjects(), loadStats()]);
			} catch (err) {
				toast(err.message, "error");
			}
		});
		const bulkSetVis = async (visibility) => {
			const keys = Array.from(state.selected);
			for (const k of keys) {
				await api("/api/v1/objects/meta/" + encodeKey(k), {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ visibility }),
				});
			}
			toast("Updated " + keys.length + " object(s) to " + visibility, "success");
			await Promise.all([loadObjects(), loadStats()]);
		};
		$("bulk-public-btn").addEventListener("click", () => bulkSetVis("public").catch((e) => toast(e.message, "error")));
		$("bulk-private-btn").addEventListener("click", () => bulkSetVis("private").catch((e) => toast(e.message, "error")));

		// Inspector Drawer actions
		$("drawer-close-btn").addEventListener("click", closeInspector);
		$("drawer-backdrop").addEventListener("click", (e) => {
			if (e.target === $("drawer-backdrop")) closeInspector();
		});
		$("drawer-copy-url-btn").addEventListener("click", () => {
			if (state.activeObject) copyText(state.activeObject.url, "Copied direct URL");
		});
		$("drawer-toggle-vis-btn").addEventListener("click", async () => {
			if (!state.activeObject) return;
			const nextVis = state.activeObject.visibility === "public" ? "private" : "public";
			try {
				const updated = await api("/api/v1/objects/meta/" + encodeKey(state.activeObject.key), {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ visibility: nextVis }),
				});
				state.activeObject = updated;
				renderInspector(updated);
				toast("Object is now " + nextVis, "success");
				await Promise.all([loadObjects(), loadStats()]);
			} catch (err) {
				toast(err.message, "error");
			}
		});
		$("drawer-sign-btn").addEventListener("click", async () => {
			if (!state.activeObject) return;
			const expiresIn = Number($("drawer-sign-ttl").value) || 3600;
			const download = $("drawer-sign-download").checked;
			try {
				const data = await api("/api/v1/objects/sign", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ key: state.activeObject.key, expiresIn, download }),
				});
				$("drawer-signed-url").value = data.url;
				$("drawer-signed-exp").textContent = "Expires " + formatDate(data.expiresAt);
				$("drawer-signed-output").classList.remove("hidden");
				copyText(data.url, "Signed URL generated & copied");
			} catch (err) {
				toast(err.message, "error");
			}
		});
		$("drawer-copy-signed-btn").addEventListener("click", () => {
			copyText($("drawer-signed-url").value, "Copied signed URL");
		});

		const executeCopyOrMove = async ({ sourceKey, destinationKey, deleteSource, overwrite }) => {
			try {
				const res = await api("/api/v1/objects/copy", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						sourceKey,
						destinationKey,
						deleteSource,
						overwrite,
					}),
				});
				toast((deleteSource ? "Moved" : "Copied") + " to " + res.key, "success");
				if (state.activeObject?.key === sourceKey) {
					state.activeObject = res;
					renderInspector(res);
				}
				await Promise.all([loadObjects(), loadStats()]);
			} catch (err) {
				if (err.status === 409 && !overwrite) {
					if (confirm("Destination '" + destinationKey + "' already exists. Overwrite it?")) {
						await executeCopyOrMove({
							sourceKey,
							destinationKey,
							deleteSource,
							overwrite: true,
						});
					}
					return;
				}
				toast(err.message, "error");
			}
		};

		const runCopyOrMove = async (deleteSource) => {
			if (!state.activeObject) return;
			const sourceKey = state.activeObject.key;
			const destinationKey = $("drawer-move-dest").value.trim();
			if (!destinationKey || destinationKey === sourceKey) {
				toast("Enter a different destination key", "error");
				return;
			}
			await executeCopyOrMove({ sourceKey, destinationKey, deleteSource, overwrite: false });
		};
		$("drawer-move-btn").addEventListener("click", () => runCopyOrMove(true));
		$("drawer-copy-obj-btn").addEventListener("click", () => runCopyOrMove(false));

		$("add-meta-row-btn").addEventListener("click", () => addCustomMetaRow());
		$("save-meta-btn").addEventListener("click", async () => {
			if (!state.activeObject) return;
			const customMetadata = {};
			document.querySelectorAll("#custom-meta-rows .kv-row").forEach((row) => {
				const k = row.querySelector(".meta-k").value.trim();
				const v = row.querySelector(".meta-v").value;
				if (k) customMetadata[k] = v;
			});
			try {
				const updated = await api("/api/v1/objects/meta/" + encodeKey(state.activeObject.key), {
					method: "PATCH",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({
						httpMetadata: {
							contentType: $("meta-content-type").value.trim(),
							cacheControl: $("meta-cache-control").value.trim(),
							contentDisposition: $("meta-content-disposition").value.trim(),
						},
						customMetadata,
					}),
				});
				state.activeObject = updated;
				renderInspector(updated);
				toast("Metadata saved", "success");
				await loadObjects();
			} catch (err) {
				toast(err.message, "error");
			}
		});

		$("drawer-delete-btn").addEventListener("click", async () => {
			if (!state.activeObject) return;
			const key = state.activeObject.key;
			if (!confirm("Delete '" + key + "'?")) return;
			try {
				await api("/api/v1/objects/" + encodeKey(key), { method: "DELETE" });
				toast("Deleted " + key, "success");
				closeInspector();
				await Promise.all([loadObjects(), loadStats()]);
			} catch (err) {
				toast(err.message, "error");
			}
		});

		// Drag and drop anywhere on window
		window.addEventListener("dragenter", (e) => {
			if (!state.authenticated || !e.dataTransfer?.types?.includes("Files")) return;
			e.preventDefault();
			state.dragDepth++;
			$("drop-target-prefix").textContent = state.prefix || "/";
			$("drop-overlay").classList.remove("hidden");
		});
		window.addEventListener("dragover", (e) => {
			if (!state.authenticated) return;
			e.preventDefault();
		});
		window.addEventListener("dragleave", () => {
			if (!state.authenticated) return;
			state.dragDepth = Math.max(0, state.dragDepth - 1);
			if (state.dragDepth === 0) $("drop-overlay").classList.add("hidden");
		});
		window.addEventListener("drop", (e) => {
			if (!state.authenticated) return;
			e.preventDefault();
			state.dragDepth = 0;
			$("drop-overlay").classList.add("hidden");
			const files = e.dataTransfer?.files;
			if (files && files.length > 0) {
				openUploadModal(files);
			}
		});

		// Keyboard shortcuts
		window.addEventListener("keydown", (e) => {
			if (!state.authenticated) return;
			const tag = document.activeElement?.tagName;
			const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
			if (e.key === "Escape") {
				closeInspector();
				closeUploadModal();
			} else if (!typing && e.key === "/") {
				e.preventDefault();
				$("search-input").focus();
			} else if (!typing && e.key === "u") {
				e.preventDefault();
				openUploadModal();
			}
		});
	}

	init();
})();
`;
