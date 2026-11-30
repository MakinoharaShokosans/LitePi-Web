/**
 * Session and model context: the work list, its reasoning, its cost, its lineage.
 */

export const SESSION_GLYPHS = {
	tasks: (
		<>
			<rect x="4" y="5" width="4" height="4" />
			<line x1="11" y1="7" x2="20" y2="7" />
			<rect x="4" y="11" width="4" height="4" />
			<line x1="11" y1="13" x2="20" y2="13" />
			<rect x="4" y="17" width="4" height="4" />
			<line x1="11" y1="19" x2="17" y2="19" />
		</>
	),
	brain: (
		<>
			<path d="M12 5.5a3 3 0 0 0-5.7 1.3A3 3 0 0 0 5 12.3a3.2 3.2 0 0 0 1.6 4.4A2.9 2.9 0 0 0 12 18.5z" />
			<path d="M12 5.5a3 3 0 0 1 5.7 1.3A3 3 0 0 1 19 12.3a3.2 3.2 0 0 1-1.6 4.4A2.9 2.9 0 0 1 12 18.5z" />
			<line x1="12" y1="5.5" x2="12" y2="18.5" />
		</>
	),
	coins: (
		<>
			<ellipse cx="12" cy="6.5" rx="7" ry="2.8" />
			<path d="M5 6.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
			<path d="M5 11.5v5c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-5" />
		</>
	),
	branch: (
		<>
			<circle cx="7" cy="5.5" r="2" />
			<circle cx="7" cy="18.5" r="2" />
			<circle cx="17" cy="9.5" r="2" />
			<line x1="7" y1="7.5" x2="7" y2="16.5" />
			<path d="M17 11.5c0 3-3 2.5-5 4-1 .8-2 1.5-3 1.5" />
		</>
	),
	chip: (
		<>
			<rect x="6" y="6" width="12" height="12" />
			<rect x="10" y="10" width="4" height="4" />
			<path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3" />
		</>
	),
	docker: (
		<>
			<rect x="4" y="10" width="4.5" height="4" />
			<rect x="9.75" y="10" width="4.5" height="4" />
			<rect x="15.5" y="10" width="4.5" height="4" />
			<rect x="9.75" y="5" width="4.5" height="4" />
			<path d="M3 15.5h18c-.6 3.1-3.1 4.8-8.8 4.8S4 18.6 3 15.5z" />
		</>
	),
};
