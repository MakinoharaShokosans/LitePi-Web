import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useLeadTip, useLeadTipHide } from "./GlobalLeadTips";
import styles from "./HingeDropdown.module.css";
import { SvgIcon } from "./SvgIcon";

export interface HingeOption<T extends string> {
  value: T;
  label: string;
  meta?: string;
}

export interface HingeDropdownProps<T extends string> {
  value: T;
  options: readonly HingeOption<T>[];
  onChange: (value: T) => void;
  tipLabel: string;
  align?: "left" | "right";
  dropUp?: boolean;
  prefix?: string;
  disabled?: boolean;
  className?: string;
  /** Extra id on the trigger, for callers that open it from elsewhere. */
  id?: string;
}

export function HingeDropdown<T extends string>({
  value,
  options,
  onChange,
  tipLabel,
  align = "left",
  dropUp = false,
  prefix,
  disabled = false,
  className,
  id,
}: HingeDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const tipProps = useLeadTip(tipLabel);
  const hideTip = useLeadTipHide();

  const selected = options.find((o) => o.value === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const handleKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (disabled) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        const idx = Math.max(
          0,
          options.findIndex((o) => o.value === value),
        );
        setFocusIdx(idx);
        setOpen(true);
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusIdx((i) => (i + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      const picked = options[focusIdx];
      if (picked) {
        onChange(picked.value);
      }
      setOpen(false);
    }
  };

  return (
    <div ref={rootRef} className={className ? `${styles.root} ${className}` : styles.root}>
      <button
        type="button"
        {...(id === undefined ? {} : { id })}
        className={styles.trigger}
        data-open={open ? "true" : "false"}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onKeyDown={handleKeyDown}
        onClick={() => {
          const idx = Math.max(
            0,
            options.findIndex((o) => o.value === value),
          );
          setFocusIdx(idx);
          // An open menu must not share the screen with its own hover tooltip.
          hideTip();
          setOpen((v) => !v);
        }}
        {...(open ? { "aria-label": tipProps["aria-label"] } : tipProps)}
      >
        {prefix ? <span className={styles.triggerPrefix}>{prefix}: </span> : null}
        <span className={styles.triggerLabel}>{selected?.label ?? value}</span>
        <SvgIcon name="chevron" size={12} rotated={open} />
      </button>

      {open ? (
        <div
          role="listbox"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          className={styles.menu}
          data-align={align}
          data-drop-up={dropUp ? "true" : "false"}
        >
          {options.map((opt, idx) => (
            <button
              key={opt.value}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              className={styles.option}
              data-selected={opt.value === value ? "true" : "false"}
              data-focused={idx === focusIdx ? "true" : "false"}
              onMouseEnter={() => setFocusIdx(idx)}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            >
              <span>{opt.label}</span>
              {opt.meta ? <span className={styles.optionMeta}>{opt.meta}</span> : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
