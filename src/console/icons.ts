const paths = {
	logo: "M2 7 12 2l10 5-10 5Z M2 12l10 5 10-5 M2 17l10 5 10-5",
	box: "m3 7 9-5 9 5v10l-9 5-9-5Z M3 7l9 5 9-5 M12 12v10",
	globe: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M2 12h20 M12 2c-6 5-6 15 0 20 6-5 6-15 0-20Z",
	lock: "M5 10h14v11H5Z M8 10V7a4 4 0 0 1 8 0v3 M12 15v1",
	book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
	code: "m7 7-5 5 5 5 M17 7l5 5-5 5 M14 4l-4 16",
	external: "M6 18 18 6 M7 6h11v11",
	theme: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M12 2v20",
	exit: "M10 4H4v16h6 M10 12h12m-5-5 5 5-5 5",
	menu: "M3 6h18M3 12h18M3 18h18",
	search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
	grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
	list: "M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13",
	refresh: "M21 4v6h-6M3 20v-6h6 M21 10a9 9 0 0 0-17-2M3 14a9 9 0 0 0 17 2",
	folder: "M2 5h8l2 3h10v12H2Z",
	plus: "M12 5v14M5 12h14",
	upload: "M12 16V3m-5 5 5-5 5 5 M3 15v5h18v-5",
	download: "M12 3v13m-5-5 5 5 5-5 M3 16v4h18v-4",
	link: "m10 14 4-4 M8 10l-3 3a4.25 4.25 0 0 0 6 6l3-3 M16 14l3-3a4.25 4.25 0 0 0-6-6l-3 3",
	trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15 M10 10v7m4-7v7",
	close: "M6 6l12 12M18 6 6 18",
	file: "M5 2h9l5 5v15H5Z M14 2v6h5",
	text: "M5 2h9l5 5v15H5Z M14 2v6h5M9 12h6m-6 4h4",
	video: "M2 5h13v14H2ZM15 10l7-4v12l-7-4",
	audio: "M9 17V5l11-2v12 M9 17a3 3 0 1 1-6 0 3 3 0 1 1 6 0 M20 15a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
};

export function icon(name: keyof typeof paths) {
	return `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
}
