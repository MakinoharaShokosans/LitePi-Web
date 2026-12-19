/**
 * Editing and command affordances: create, change, confirm, dismiss, save.
 */

export const ACTION_GLYPHS = {
	plus: (
		<>
			<line x1="12" y1="5" x2="12" y2="19" />
			<line x1="5" y1="12" x2="19" y2="12" />
		</>
	),
	edit: (
		<>
			<polygon points="15 4 20 9 9 20 4 20 4 15 15 4" />
			<line x1="13" y1="6" x2="18" y2="11" />
		</>
	),
	trash: (
		<>
			<line x1="4" y1="6" x2="20" y2="6" />
			<polyline points="9 6 9 4 15 4 15 6" />
			<polygon points="6 6 18 6 17 20 7 20" />
			<line x1="10" y1="10" x2="10" y2="16" />
			<line x1="14" y1="10" x2="14" y2="16" />
		</>
	),
	check: (
		<>
			<polyline points="4 12.5 9.5 18 20 6.5" />
			<polyline points="4 16.5 9.5 21 15 15" opacity="0.45" />
		</>
	),
	close: (
		<>
			<line x1="6" y1="6" x2="18" y2="18" />
			<line x1="18" y1="6" x2="6" y2="18" />
		</>
	),
	deny: (
		<>
			<rect x="4" y="4" width="16" height="16" />
			<line x1="6" y1="18" x2="18" y2="6" />
		</>
	),
	copy: (
		<>
			<rect x="8" y="8" width="12" height="12" />
			<polyline points="16 8 16 4 4 4 4 16 8 16" />
		</>
	),
	view: (
		<>
			<path d="M3.5 12s3.2-5 8.5-5 8.5 5 8.5 5-3.2 5-8.5 5-8.5-5-8.5-5Z" />
			<circle cx="12" cy="12" r="2.2" />
		</>
	),
	arrowDown: <polyline points="5 9 12 16 19 9" />,
	save: (
		<>
			<path d="M12 3.5v10" />
			<polyline points="7.5 9.5 12 14 16.5 9.5" />
			<path d="M4.5 15.5v4.5h15v-4.5" />
		</>
	),
	refresh: (
		<>
			<polyline points="18 4 18 9 13 9" />
			<path d="M18 9 A7 7 0 1 0 19 14" />
		</>
	),
};
