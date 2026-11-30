/**
 * Files and documents: workspaces, artifacts, attachments, notes, references.
 */

export const FILE_GLYPHS = {
	folder: <path d="M3 6.5h6l2 2h10v9.5H3z" />,
	folderOpen: (
		<>
			<path d="M3 6.5h6l2 2h9v3H5.5L3 18z" />
			<path d="M3 18l2.5-6.5h15.5l-2.5 6.5z" />
		</>
	),
	artifact: (
		<>
			<polyline points="14 3 5 3 5 21 19 21 19 8 14 3" />
			<polyline points="14 3 14 8 19 8" />
			<line x1="8" y1="13" x2="16" y2="13" />
			<line x1="8" y1="17" x2="13" y2="17" />
		</>
	),
	image: (
		<>
			<rect x="4" y="5" width="16" height="14" />
			<circle cx="9" cy="10" r="1.5" />
			<polyline points="5 17 11 12 15 15 17 13 20 16" />
		</>
	),
	book: (
		<>
			<rect x="4" y="4" width="16" height="16" />
			<line x1="9" y1="4" x2="9" y2="20" />
			<line x1="12" y1="9" x2="17" y2="9" />
			<line x1="12" y1="13" x2="17" y2="13" />
		</>
	),
	note: (
		<>
			<path d="M5 4h14v11l-5 5H5z" />
			<polyline points="14 20 14 15 19 15" />
			<line x1="8.5" y1="8.5" x2="15.5" y2="8.5" />
			<line x1="8.5" y1="12" x2="13.5" y2="12" />
		</>
	),
};
