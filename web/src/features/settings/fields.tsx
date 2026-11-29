/**
 * The controls a settings row is built from: one label, plus one control per field kind.
 *
 * Presentational only — the dialog that owns the snapshot decides what a value means and
 * when it is written — so nothing here fetches, awaits, or stores anything beyond the text
 * a control needs while it is being typed.
 */

import { useState, type ReactNode } from "react";
import type { SettingField } from "../../api/types.ts";
import { Combobox } from "../../primitives/index.ts";
import styles from "./fields.module.css";

/** A dotted path is not an id, but the control still has to be reachable from the label. */
function controlId(path: string): string {
	return `setting-${path.replace(/[^A-Za-z0-9_-]+/g, "-")}`;
}

/** The label element's own id: a segmented group or a switch is named through it. */
function labelId(path: string): string {
	return `${controlId(path)}-label`;
}

/** One entry per line: trimmed, blanks dropped, order kept. */
export function parseList(text: string): string[] {
	return text
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line.length > 0);
}

/** What a list field's textarea shows; anything that is not a list is empty. */
export function formatList(values: unknown): string {
	if (!Array.isArray(values)) return "";
	return values
		.map((value) => String(value).trim())
		.filter((line) => line.length > 0)
		.join("\n");
}

/** The descriptor's default in the row's own words, or null when it declares none. */
export function describeDefault(field: SettingField): string | null {
	const value = field.default;
	if (value === undefined) return null;
	if (Array.isArray(value)) {
		const entries = formatList(value);
		return entries.length === 0 ? "（空）" : entries.split("\n").join("、");
	}
	if (typeof value === "boolean") return value ? "开" : "关";
	if (value === null || value === "") return "（空）";
	return String(value);
}

/** The text a text-like control shows for a stored value. */
function textOf(value: unknown): string {
	if (value === undefined || value === null) return "";
	if (Array.isArray(value)) return formatList(value);
	return String(value);
}

/** Why typed text cannot be a value, or null when it can. */
function numberProblem(text: string, field: SettingField): string | null {
	if (text.trim().length === 0) return "需要一个数字";
	const value = Number(text);
	if (!Number.isFinite(value)) return "要填一个数字";
	if (field.min !== undefined && value < field.min) return `不能小于 ${field.min}`;
	if (field.max !== undefined && value > field.max) return `不能大于 ${field.max}`;
	return null;
}

/**
 * The text a draft control shows. The owner's value wins, unless it is only echoing back
 * what was typed: a list comes back as a new array every keystroke and `1.` comes back as
 * `1`. Comparing the canonical form keeps a blank line and a trailing dot under the cursor.
 */
function useDraft(incoming: string, canonicalOf: (text: string) => string): [string, (text: string) => void] {
	const [text, setText] = useState(incoming);
	const [seen, setSeen] = useState(incoming);
	if (seen !== incoming) {
		setSeen(incoming);
		setText((current) => (canonicalOf(current) === incoming ? current : incoming));
	}
	return [text, setText];
}

interface ControlProps {
	field: SettingField;
	value: unknown;
	disabled: boolean;
	onChange: (value: unknown) => void;
}

function SwitchControl({ field, value, disabled, onChange }: ControlProps) {
	const checked = value === true;
	return (
		<button
			type="button"
			id={controlId(field.path)}
			role="switch"
			aria-checked={checked}
			aria-labelledby={labelId(field.path)}
			className={styles.switch}
			data-on={checked ? "true" : "false"}
			disabled={disabled}
			onClick={() => onChange(!checked)}
		>
			<span className={styles["switch-track"]} aria-hidden="true">
				<span className={styles["switch-knob"]} />
			</span>
			<span className={styles["switch-state"]}>{checked ? "开" : "关"}</span>
		</button>
	);
}

function NumberControl({ field, value, disabled, onChange }: ControlProps) {
	const [text, setText] = useDraft(textOf(value), (current) => {
		const parsed = Number(current);
		return current.trim().length > 0 && Number.isFinite(parsed) ? String(parsed) : current;
	});
	const problem = numberProblem(text, field);
	const problemId = `${controlId(field.path)}-problem`;
	return (
		<>
			<input
				id={controlId(field.path)}
				className={styles.input}
				type="text"
				inputMode="decimal"
				autoComplete="off"
				spellCheck={false}
				value={text}
				disabled={disabled}
				aria-invalid={problem === null ? undefined : true}
				aria-describedby={problem === null ? undefined : problemId}
				onChange={(event) => {
					const next = event.target.value;
					setText(next);
					// Out-of-range and non-numeric text stay in the box but never leave it.
					if (numberProblem(next, field) !== null) return;
					onChange(Number(next));
				}}
			/>
			{problem === null ? null : (
				<span className={styles.problem} id={problemId}>
					{problem}
				</span>
			)}
		</>
	);
}

/** Past four, a row of segments stops being scannable and the value needs searching. */
const SEGMENT_LIMIT = 4;

function EnumControl({ field, value, disabled, onChange }: ControlProps) {
	const options = field.options ?? [];
	const current = value === undefined || value === null ? "" : String(value);
	if (options.length > SEGMENT_LIMIT) {
		return (
			<Combobox
				value={current}
				options={options.map((option) => ({ value: option, label: option }))}
				onChange={onChange}
				ariaLabel={field.label}
				disabled={disabled}
			/>
		);
	}
	return (
		<div
			id={controlId(field.path)}
			className={styles.segmented}
			role="group"
			aria-labelledby={labelId(field.path)}
		>
			{options.map((option) => (
				<button
					key={option}
					type="button"
					className={styles.segment}
					aria-pressed={option === current}
					data-selected={option === current ? "true" : "false"}
					disabled={disabled}
					onClick={() => onChange(option)}
				>
					{option}
				</button>
			))}
		</div>
	);
}

function ListControl({ field, value, disabled, onChange }: ControlProps) {
	const [text, setText] = useDraft(formatList(value), (current) => formatList(parseList(current)));
	return (
		<textarea
			id={controlId(field.path)}
			className={styles.list}
			rows={3}
			autoComplete="off"
			spellCheck={false}
			value={text}
			disabled={disabled}
			onChange={(event) => {
				const next = event.target.value;
				setText(next);
				onChange(parseList(next));
			}}
		/>
	);
}

function TextControl({ field, value, disabled, onChange }: ControlProps) {
	return (
		<input
			id={controlId(field.path)}
			className={styles.input}
			type="text"
			autoComplete="off"
			spellCheck={false}
			value={textOf(value)}
			disabled={disabled}
			onChange={(event) => onChange(event.target.value)}
		/>
	);
}

export function FieldInput({
	field,
	value,
	disabled = false,
	onChange,
}: {
	field: SettingField;
	value: unknown;
	disabled?: boolean;
	onChange: (value: unknown) => void;
}) {
	const props: ControlProps = { field, value, disabled, onChange };
	switch (field.kind) {
		case "boolean":
			return <SwitchControl {...props} />;
		case "number":
			return <NumberControl {...props} />;
		case "enum":
			return <EnumControl {...props} />;
		case "string-list":
			return <ListControl {...props} />;
		case "string":
			return <TextControl {...props} />;
	}
}

export function FieldRow({
	field,
	dirty = false,
	disabled = false,
	children,
}: {
	field: SettingField;
	dirty?: boolean;
	disabled?: boolean;
	children: ReactNode;
}) {
	return (
		<div
			className={styles.row}
			data-dirty={dirty ? "true" : "false"}
			data-disabled={disabled ? "true" : "false"}
		>
			<div className={styles["row-head"]}>
				<label className={styles.label} htmlFor={controlId(field.path)} id={labelId(field.path)}>
					{field.label}
				</label>
				{/* A state, not an action: the row says what changed, the footer says when it lands. */}
				{dirty ? <span className={styles.dirty}>未保存</span> : null}
			</div>
			<div className={styles.control}>{children}</div>
			{field.hint === undefined ? null : <p className={styles.hint}>{field.hint}</p>}
		</div>
	);
}
