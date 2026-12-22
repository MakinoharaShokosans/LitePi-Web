/**
 * A searchable single-select: type to filter, pick from the list, or (when the caller
 * allows it) keep the typed text as a free-form value.
 *
 * Built here instead of `<datalist>` because a native datalist cannot show per-option
 * state (configured / not configured), cannot be keyboard-navigated consistently, and
 * renders a browser-owned popup that ignores the console's type and borders.
 */

import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import styles from "./Combobox.module.css";

export interface ComboboxOption {
	value: string;
	label: string;
	/** Small second line: an id, an env variable, "未配置". */
	meta?: string;
	/** Right-aligned state word, e.g. "已配置". */
	badge?: string;
	badgeState?: "on" | "off" | "info";
}

export interface ComboboxProps {
	value: string;
	options: readonly ComboboxOption[];
	onChange: (value: string) => void;
	placeholder?: string;
	ariaLabel: string;
	/** Keep typed text that matches no option; used for free-form provider ids. */
	allowCustom?: boolean;
	disabled?: boolean;
	/** Max rows before the list scrolls. */
	maxRows?: number;
	className?: string;
	searchable?: boolean;
}

/** Prefix-or-substring match, case-insensitive, on the label and the meta line. */
function matches(option: ComboboxOption, query: string): boolean {
	if (query.length === 0) return true;
	const needle = query.toLowerCase();
	return option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle);
}

export function Combobox({
	value,
	options,
	onChange,
	placeholder,
	ariaLabel,
	allowCustom = false,
	disabled = false,
	maxRows = 8,
	className,
	searchable = true,
}: ComboboxProps) {
	const [open, setOpen] = useState(false);
	const [typed, setTyped] = useState<string | null>(null);
	const [focusIdx, setFocusIdx] = useState(0);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const inputRef = useRef<HTMLInputElement | null>(null);

	// While the list is open the input shows what is being typed, not the committed value.
	const committedLabel = options.find((option) => option.value === value)?.label ?? value;
	const text = typed ?? (searchable ? value : committedLabel);
	const displayValue = typed ?? (searchable ? value : committedLabel);
	const filtered = useMemo(() => options.filter((option) => !searchable || matches(option, text)).slice(0, maxRows), [options, text, maxRows, searchable]);
	const canUseTyped =
		allowCustom && text.trim().length > 0 && !options.some((option) => option.value === text.trim());
	const rows = canUseTyped ? filtered.length + 1 : filtered.length;

	useEffect(() => {
		if (!open) return;
		const onPointerDown = (event: PointerEvent) => {
			if (rootRef.current !== null && !rootRef.current.contains(event.target as Node)) close();
		};
		window.addEventListener("pointerdown", onPointerDown);
		return () => window.removeEventListener("pointerdown", onPointerDown);
	}, [open]);

	const close = () => {
		setOpen(false);
		setTyped(null);
	};

	const commit = (next: string) => {
		onChange(next);
		close();
		inputRef.current?.blur();
	};

	const pick = (index: number) => {
		if (canUseTyped && index === filtered.length) {
			commit(text.trim());
			return;
		}
		const option = filtered[index];
		if (option !== undefined) commit(option.value);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		if (event.key === "ArrowDown") {
			event.preventDefault();
			if (!open) setOpen(true);
			else setFocusIdx((index) => (index + 1) % Math.max(1, rows));
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			if (!open) setOpen(true);
			else setFocusIdx((index) => (index - 1 + Math.max(1, rows)) % Math.max(1, rows));
			return;
		}
		if (event.key === "Enter") {
			if (!open) return;
			event.preventDefault();
			pick(focusIdx);
			return;
		}
		if (event.key === "Escape" && open) {
			event.preventDefault();
			close();
		}
	};

	const listId = useId();

	return (
		<div ref={rootRef} className={`${styles.root} ${className ?? ""}`}>
			<input
				ref={inputRef}
				className={styles.input}
				value={displayValue}
				readOnly={!searchable}
				aria-haspopup="listbox"
				role="combobox"
				aria-label={ariaLabel}
				aria-expanded={open}
				aria-autocomplete={searchable ? "list" : "none"}
				aria-controls={listId}
				autoComplete="off"
				spellCheck={false}
				disabled={disabled}
				placeholder={placeholder}
				onFocus={() => {
					setFocusIdx(0);
					setOpen(true);
				}}
				onClick={() => {
					if (!searchable) setOpen(true);
				}}
				onChange={(event) => {
					setTyped(event.target.value);
					setFocusIdx(0);
					setOpen(true);
				}}
				onBlur={(event) => {
					if (!rootRef.current?.contains(event.relatedTarget)) close();
				}}
				onKeyDown={onKeyDown}
			/>
			{open ? (
				<div className={styles.list} role="listbox" id={listId}>
					{/* mousedown only keeps the field from blurring: the pick is a click, which is
					    also the one event a screen reader dispatches when it activates an option. */}
					{filtered.map((option, index) => (
						<button
							key={option.value}
							type="button"
							role="option"
							aria-selected={option.value === value}
							className={styles.option}
							data-active={index === focusIdx ? "true" : "false"}
							onMouseEnter={() => setFocusIdx(index)}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => pick(index)}
						>
							<span className={styles.optionMain}>
								<span className={styles.optionLabel}>{option.label}</span>
								{option.meta !== undefined ? <span className={styles.optionMeta}>{option.meta}</span> : null}
							</span>
							{option.badge !== undefined ? (
								<span className={styles.optionBadge} data-state={option.badgeState ?? "info"}>
									{option.badge}
								</span>
							) : null}
						</button>
					))}
					{canUseTyped ? (
						<button
							type="button"
							role="option"
							aria-selected={false}
							className={styles.option}
							data-active={focusIdx === filtered.length ? "true" : "false"}
							onMouseEnter={() => setFocusIdx(filtered.length)}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => pick(filtered.length)}
						>
							<span className={styles.optionMain}>
								<span className={styles.optionLabel}>使用「{text.trim()}」</span>
								<span className={styles.optionMeta}>自定义 id，pi 里没有这个内置供应商</span>
							</span>
						</button>
					) : null}
					{rows === 0 ? <div className={styles.empty}>没有匹配的供应商</div> : null}
				</div>
			) : null}
		</div>
	);
}