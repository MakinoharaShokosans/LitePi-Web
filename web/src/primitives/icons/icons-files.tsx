/**
 * Files and documents: workspaces, artifacts, attachments, notes, references.
 */

export const FILE_GLYPHS = {
	folder: (
		<>
			<path d="M3.5 8a2.5 2.5 0 0 1 2.5-2.5h3.4l2 2H18a2.5 2.5 0 0 1 2.5 2.5v6.5A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5V8Z" fill="currentColor" fillOpacity=".16" />
			<path d="M3.5 10h17" />
		</>
	),
	folderOpen: (
		<>
			<path d="M3.5 16.5V8A2.5 2.5 0 0 1 6 5.5h3.4l2 2H18a2.5 2.5 0 0 1 2.5 2.5" />
			<path d="M3.5 16.5 5 11h16l-1.5 5.8a3 3 0 0 1-2.9 2.2H6a2.5 2.5 0 0 1-2.5-2.5Z" fill="currentColor" fillOpacity=".16" />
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
			<rect x="4.5" y="4" width="15" height="16" rx="3" fill="currentColor" fillOpacity=".12" />
			<path d="M8 9h8M8 12.5h8M8 16h4.5" />
		</>
	),
};
