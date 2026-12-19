/**
 * Chrome and status: search, settings, targets, guards, warning, disclosure.
 */

export const UI_GLYPHS = {
	search: (
		<>
			<circle cx="10.5" cy="10.5" r="6" />
			<path d="m15 15 4.5 4.5" />
		</>
	),
	settings: (
		<path d="M9.2 2.8h5.6l.7 2.1 1.9 1.1 2.1-.5 2.8 4.8-1.5 1.6v2.2l1.5 1.6-2.8 4.8-2.1-.5-1.9 1.1-.7 2.1H9.2l-.7-2.1-1.9-1.1-2.1.5-2.8-4.8 1.5-1.6v-2.2L1.7 10.3 4.5 5.5l2.1.5 1.9-1.1.7-2.1ZM12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z" />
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
	/* How a turn's reasoning is shown, one glyph per answer: two chevrons closing on each
	   other, two opening apart, and a line for "not at all". They read at 12px because each
	   one is a single movement, not a picture of a state. */
	foldClosed: (
		<>
			<polyline points="7 20 12 15 17 20" />
			<polyline points="7 4 12 9 17 4" />
		</>
	),
	foldOpen: (
		<>
			<polyline points="7 15 12 20 17 15" />
			<polyline points="7 9 12 4 17 9" />
		</>
	),
	foldHidden: <line x1="5" y1="12" x2="19" y2="12" />,
};
