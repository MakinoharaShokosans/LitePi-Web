/**
 * Chrome and status: search, settings, targets, guards, warning, disclosure.
 */

export const UI_GLYPHS = {
	search: (
		<>
			<circle cx="10.5" cy="10.5" r="5.5" />
			<line x1="14.5" y1="14.5" x2="19.5" y2="19.5" />
			<line x1="10.5" y1="8.5" x2="10.5" y2="12.5" />
			<line x1="8.5" y1="10.5" x2="12.5" y2="10.5" />
		</>
	),
	settings: (
		<>
			<circle cx="12" cy="12" r="3.5" />
			<line x1="12" y1="3" x2="12" y2="6" />
			<line x1="12" y1="18" x2="12" y2="21" />
			<line x1="3" y1="12" x2="6" y2="12" />
			<line x1="18" y1="12" x2="21" y2="12" />
			<line x1="5.6" y1="5.6" x2="7.8" y2="7.8" />
			<line x1="16.2" y1="16.2" x2="18.4" y2="18.4" />
			<line x1="18.4" y1="5.6" x2="16.2" y2="7.8" />
			<line x1="7.8" y1="16.2" x2="5.6" y2="18.4" />
		</>
	),
	crosshair: (
		<>
			<line x1="12" y1="3" x2="12" y2="8" />
			<line x1="12" y1="16" x2="12" y2="21" />
			<line x1="3" y1="12" x2="8" y2="12" />
			<line x1="16" y1="12" x2="21" y2="12" />
			<rect x="9" y="9" width="6" height="6" />
		</>
	),
	shield: (
		<>
			<polygon points="12 3 20 6.5 20 12.5 12 20.5 4 12.5 4 6.5" />
			<line x1="12" y1="8" x2="12" y2="15" />
		</>
	),
	workspace: (
		<>
			<polygon points="12 3 20 7.5 20 16.5 12 21 4 16.5 4 7.5" />
			<polyline points="4 7.5 12 12 20 7.5" />
			<line x1="12" y1="12" x2="12" y2="21" />
		</>
	),
	warning: (
		<>
			<polygon points="12 3.5 21 19.5 3 19.5" />
			<line x1="12" y1="10" x2="12" y2="14" />
			<line x1="12" y1="16.5" x2="12" y2="17" />
		</>
	),
	drawer: (
		<>
			<rect x="3" y="4" width="18" height="16" />
			<line x1="15" y1="4" x2="15" y2="20" />
		</>
	),
	more: (
		<>
			<circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
			<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
			<circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
		</>
	),
	chevron: <polyline points="6 9 12 15 18 9" />,
	chevronRight: <polyline points="9 6 15 12 9 18" />,
};
