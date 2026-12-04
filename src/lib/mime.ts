const MIME_BY_EXTENSION: Record<string, string> = {
	// Images
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	webp: "image/webp",
	avif: "image/avif",
	svg: "image/svg+xml",
	ico: "image/x-icon",
	bmp: "image/bmp",
	tif: "image/tiff",
	tiff: "image/tiff",
	heic: "image/heic",

	// Video
	mp4: "video/mp4",
	m4v: "video/mp4",
	webm: "video/webm",
	mov: "video/quicktime",
	ogv: "video/ogg",
	mkv: "video/x-matroska",
	m3u8: "application/vnd.apple.mpegurl",
	ts: "video/mp2t",

	// Audio
	mp3: "audio/mpeg",
	wav: "audio/wav",
	ogg: "audio/ogg",
	oga: "audio/ogg",
	flac: "audio/flac",
	aac: "audio/aac",
	m4a: "audio/mp4",
	opus: "audio/opus",

	// Fonts
	woff: "font/woff",
	woff2: "font/woff2",
	ttf: "font/ttf",
	otf: "font/otf",
	eot: "application/vnd.ms-fontobject",

	// Web & Data
	html: "text/html; charset=utf-8",
	htm: "text/html; charset=utf-8",
	css: "text/css; charset=utf-8",
	js: "text/javascript; charset=utf-8",
	mjs: "text/javascript; charset=utf-8",
	cjs: "text/javascript; charset=utf-8",
	jsx: "text/javascript; charset=utf-8",
	tsx: "text/typescript; charset=utf-8",
	json: "application/json; charset=utf-8",
	jsonld: "application/ld+json; charset=utf-8",
	xml: "application/xml; charset=utf-8",
	yaml: "application/yaml; charset=utf-8",
	yml: "application/yaml; charset=utf-8",
	toml: "application/toml; charset=utf-8",
	csv: "text/csv; charset=utf-8",
	txt: "text/plain; charset=utf-8",
	md: "text/markdown; charset=utf-8",
	markdown: "text/markdown; charset=utf-8",
	wasm: "application/wasm",
	map: "application/json; charset=utf-8",

	// Documents
	pdf: "application/pdf",
	doc: "application/msword",
	docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	xls: "application/vnd.ms-excel",
	xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	ppt: "application/vnd.ms-powerpoint",
	pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	epub: "application/epub+zip",

	// Archives & Binaries
	zip: "application/zip",
	gz: "application/gzip",
	tar: "application/x-tar",
	bz2: "application/x-bzip2",
	xz: "application/x-xz",
	"7z": "application/x-7z-compressed",
	rar: "application/vnd.rar",
	dmg: "application/x-apple-diskimage",
	apk: "application/vnd.android.package-archive",

	// 3D & Design
	glb: "model/gltf-binary",
	gltf: "model/gltf+json",
	usdz: "model/vnd.usdz+zip",
};

export function inferContentType(key: string, provided?: string | null): string {
	const cleaned = provided?.trim();
	if (cleaned && cleaned !== "application/octet-stream") {
		return cleaned;
	}

	const filename = key.split("/").pop() ?? "";
	const dotIdx = filename.lastIndexOf(".");
	if (dotIdx > 0 && dotIdx < filename.length - 1) {
		const ext = filename.slice(dotIdx + 1).toLowerCase();
		if (Object.hasOwn(MIME_BY_EXTENSION, ext)) {
			return MIME_BY_EXTENSION[ext];
		}
	}

	return cleaned || "application/octet-stream";
}

export function buildContentDisposition(type: "attachment" | "inline", filename: string): string {
	const safeAscii = filename.replace(/[\r\n"\\]/g, "_").replace(/[^\x20-\x7E]/g, "_");
	const encoded = encodeURIComponent(filename);
	return `${type}; filename="${safeAscii}"; filename*=UTF-8''${encoded}`;
}
