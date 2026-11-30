/**
 * The console driving the agent: run, halt, queue, and the terminal it talks through.
 */

export const TRANSPORT_GLYPHS = {
	play: <polygon points="7 5 19 12 7 19" />,
	stop: <rect x="6" y="6" width="12" height="12" />,
	pause: (
		<>
			<line x1="9" y1="6" x2="9" y2="18" />
			<line x1="15" y1="6" x2="15" y2="18" />
		</>
	),
	queue: (
		<>
			<line x1="4" y1="7" x2="20" y2="7" />
			<line x1="4" y1="12" x2="20" y2="12" />
			<line x1="4" y1="17" x2="13" y2="17" />
		</>
	),
	inject: (
		<>
			<polyline points="9 5 4 5 4 19 19 19 19 14" />
			<line x1="19" y1="5" x2="10" y2="14" />
			<polyline points="10 9 10 14 15 14" />
		</>
	),
	compact: (
		<>
			<line x1="4" y1="6" x2="20" y2="6" />
			<line x1="4" y1="18" x2="20" y2="18" />
			<polyline points="9 10 12 13 15 10" />
			<polyline points="9 14 12 11 15 14" opacity="0.4" />
		</>
	),
	terminal: (
		<>
			<rect x="3" y="4" width="18" height="16" />
			<polyline points="7 9 11 12 7 15" />
			<line x1="13" y1="15" x2="17" y2="15" />
		</>
	),
	plug: (
		<>
			<path d="M9 3v5M15 3v5" />
			<rect x="6" y="8" width="12" height="6" />
			<path d="M12 14v7" />
		</>
	),
};
