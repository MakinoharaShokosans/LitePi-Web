import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useLeadTip, useLeadTipHide } from "./GlobalLeadTips.tsx";
import styles from "./HingeDropdown.module.css";
import { SvgIcon, type SvgIconName } from "../SvgIcon";

export interface HingeOption<T extends string> {
  value: T;
  label: string;
  /** A short tag at the far edge of the row: which provider a model comes from. */
  meta?: string;
  /** A glyph at the far edge: how a turn's reasoning will be shown. */
  icon?: SvgIconName;
  /** How far a stepped value has been turned, out of four bars: thinking depth. */
  meter?: number;
  /** A label that is a code rather than a name (OFF, MIN, MED): drawn in the mono face. */
  mono?: boolean;
}

/** Room a menu needs before a side of the trigger counts as usable. */
const MIN_USABLE = 180;
/** A menu taller than this scrolls even on a tall screen; 43 models should not fill it. */
const MAX_MENU = 326;
/** Air between the menu and the window edge, and between the menu and its trigger. */
const VIEWPORT_EDGE = 8;
const TRIGGER_GAP = 6;

export interface MenuBox {
  /** Open upward from the trigger instead of downward. */
  up: boolean;
  /** Height cap, so a long list scrolls instead of running off the screen. */
  maxHeight: number;
}

/**
 * Where a menu can open without leaving the window.
 *
 * The requested side wins when it can show a usable part of the list; otherwise the roomier
 * side wins. A thirty-model list dropping up from a composer at the bottom of the screen
 * would otherwise start a third of a screen above the top edge, where the first models are
 * unreachable.
 */
export function menuBoxFor(
  trigger: { top: number; bottom: number },
  viewportHeight: number,
  preferUp: boolean,
): MenuBox {
  const above = Math.max(0, trigger.top - TRIGGER_GAP - VIEWPORT_EDGE);
  const below = Math.max(0, viewportHeight - trigger.bottom - TRIGGER_GAP - VIEWPORT_EDGE);
  const up = preferUp ? above >= MIN_USABLE || above > below : !(below >= MIN_USABLE || below > above);
  const room = up ? above : below;
  return { up, maxHeight: Math.max(MIN_USABLE, Math.min(room, MAX_MENU)) };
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
  /** `cjk` sets the trigger in the sans face: a mono capsule of two characters reads as code. */
  variant?: "mono" | "cjk";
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
  variant = "mono",
}: HingeDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [focusIdx, setFocusIdx] = useState(0);
  const [box, setBox] = useState<MenuBox>({ up: dropUp, maxHeight: MAX_MENU });
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const tipProps = useLeadTip(tipLabel);
  const hideTip = useLeadTipHide();

  const selected = options.find((o) => o.value === value) ?? options[0];
  // A menu with nothing in it is not a menu: it would open as a sliver and say "no options"
  // by being blank. The caller decides what to show instead; the trigger stops opening.
  const inert = disabled || options.length === 0;

  /** Measures the trigger again, so a resize or a flapped mobile keyboard cannot strand it. */
  const placeMenu = () => {
    const trigger = triggerRef.current;
    if (trigger === null) return;
    setBox(menuBoxFor(trigger.getBoundingClientRect(), window.innerHeight, dropUp));
  };

  const openMenu = () => {
    placeMenu();
    setFocusIdx(
      Math.max(
        0,
        options.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onResize = () => placeMenu();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  // Arrow keys move the highlight through a list taller than the menu: follow it.
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector('[data-focused="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, focusIdx]);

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
    if (inert) return;
    if (!open) {
      if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
        e.preventDefault();
        openMenu();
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
        ref={triggerRef}
        {...(id === undefined ? {} : { id })}
        className={styles.trigger}
        data-variant={variant}
        data-open={open ? "true" : "false"}
        data-inert={inert ? "true" : "false"}
        aria-haspopup={inert ? undefined : "listbox"}
        aria-expanded={open}
        disabled={inert}
        onKeyDown={handleKeyDown}
        onClick={() => {
          if (inert) return;
          // An open menu must not share the screen with its own hover tooltip.
          hideTip();
          if (open) {
            setOpen(false);
            return;
          }
          openMenu();
        }}
        {...(open ? { "aria-label": tipProps["aria-label"] } : tipProps)}
      >
        {prefix ? <span className={styles.triggerPrefix}>{prefix}: </span> : null}
        <span className={styles.triggerLabel}>{selected?.label ?? value}</span>
        <SvgIcon name="chevron" size={12} rotated={open} />
      </button>

      {open && !inert ? (
        <div
          ref={menuRef}
          role="listbox"
          tabIndex={-1}
          onKeyDown={handleKeyDown}
          className={`${styles.menu} anim-hinge-drop`}
          style={{ maxHeight: `${box.maxHeight}px` }}
          data-align={align}
          data-drop-up={box.up ? "true" : "false"}
        >
          <div className={styles.list}>
          {options.map((opt, idx) => {
            const lit = opt.meter ?? 0;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={opt.value === value}
                className={styles.option}
                data-selected={opt.value === value ? "true" : "false"}
                data-focused={idx === focusIdx ? "true" : "false"}
                data-mono={opt.mono === true ? "true" : "false"}
                onMouseEnter={() => setFocusIdx(idx)}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
              >
                <span className={styles.optionDot} aria-hidden="true" />
                <span className={styles.optionLabel}>{opt.label}</span>
                {opt.meta === undefined && opt.meter === undefined && opt.icon === undefined ? null : (
                  <span className={styles.optionTail}>
                    {opt.meta === undefined ? null : <span className={styles.optionMeta}>{opt.meta}</span>}
                    {opt.meter === undefined ? null : (
                      <span className={styles.meter} aria-hidden="true">
                        {[1, 2, 3, 4].map((step) => (
                          <i key={step} data-lit={step <= lit ? "true" : "false"} />
                        ))}
                      </span>
                    )}
                    {opt.icon === undefined ? null : <SvgIcon name={opt.icon} size={12} className={styles.optionIcon} />}
                  </span>
                )}
              </button>
            );
          })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
