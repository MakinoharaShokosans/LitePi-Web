import {
  createContext,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import styles from "./GlobalLeadTips.module.css";

interface TipPayload {
  label: string;
  shortcut?: string;
  detail?: string;
  rect: DOMRect;
}

interface TipContextValue {
  showTip: (el: HTMLElement, label: string, shortcut?: string, detail?: string) => void;
  hideTip: () => void;
}

const TipContext = createContext<TipContextValue | null>(null);

/**
 * How long one tip stays up.
 *
 * A tooltip is a hint, not a label. A pointer that lands on a button and stays there — or
 * a click that opens a panel under it — would otherwise leave the tag hanging over the
 * thing it just opened until the pointer moves, which reads as a glitch.
 */
const TIP_DWELL_MS = 3500;

export function GlobalLeadTipsProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipPayload | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const clearDwellTimer = useCallback(() => {
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
  }, []);

  const showTip = useCallback(
    (el: HTMLElement, label: string, shortcut?: string, detail?: string) => {
      clearHideTimer();
      clearDwellTimer();
      // Two places where a bubble costs more than it tells. Inside a dialog it covers the
      // field the pointer is on its way to, and dialog controls are labelled text anyway.
      // In a marked region — the composer, whose buttons sit under the thing you type in —
      // it covers the box itself: a hint drawn on top of the input is an obstruction.
      if (el.closest('[role="dialog"]') !== null && el.closest('[data-lead-tip="allow"]') === null) return;
      if (el.closest("[data-lead-tip='off']") !== null) return;
      const rect = el.getBoundingClientRect();
      setTip({ label, shortcut, detail, rect });
      dwellTimerRef.current = window.setTimeout(() => {
        dwellTimerRef.current = null;
        setTip(null);
      }, TIP_DWELL_MS);
    },
    [clearDwellTimer, clearHideTimer],
  );

  const hideTip = useCallback(() => {
    clearHideTimer();
    clearDwellTimer();
    setTip(null);
  }, [clearDwellTimer, clearHideTimer]);

  useEffect(() => {
    // A tip is anchored to a rectangle: once the page moves, that rectangle is a lie.
    const onScrollOrResize = () => {
      clearDwellTimer();
      setTip(null);
    };
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      clearHideTimer();
      clearDwellTimer();
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [clearDwellTimer, clearHideTimer]);

  return (
    <TipContext.Provider value={{ showTip, hideTip }}>
      {children}
      {typeof document !== "undefined" && createPortal(<LeadTipOverlay tip={tip} />, document.body)}
    </TipContext.Provider>
  );
}

function LeadTipOverlay({ tip }: { tip: TipPayload | null }) {
  if (!tip) {
    return null;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const { rect, label, shortcut, detail } = tip;
  const anchorX = rect.left + rect.width / 2;
  const spaceRight = vw - anchorX;
  const preferRight = spaceRight >= 300 || spaceRight >= anchorX;
  const preferBottom = rect.bottom + (detail ? 104 : 72) < vh;
  const maxWidth = Math.min(280, (preferRight ? spaceRight : anchorX) - 34);
  const anchorY = preferBottom ? rect.bottom + 2 : rect.top - 2;

  const dx = preferRight ? 12 : -12;
  const dy = preferBottom ? 12 : -12;
  const hLen = preferRight ? 10 : -10;
  const endX = dx + hLen;
  const endY = dy;

  return (
    <div className={styles.layer} aria-hidden="true">
      <div
        className={styles.anchor}
        style={{
          transform: `translate3d(${Math.round(anchorX)}px, ${Math.round(anchorY)}px, 0)`,
        }}
      >
        <svg className={styles.leaderSvg} width="1" height="1" viewBox="0 0 1 1" aria-hidden="true">
          <circle cx="0" cy="0" r="2.5" fill="var(--accent)" />
          <path
            key={`${label}-${preferRight ? "r" : "l"}-${preferBottom ? "b" : "t"}`}
            className={styles.leaderPath}
            d={`M 0 0 L ${dx} ${dy} L ${endX} ${endY}`}
          />
        </svg>
        <div
          className={styles.tagBox}
          style={{
            left: preferRight ? `${endX}px` : undefined,
            right: preferRight ? undefined : `${Math.abs(endX)}px`,
            maxWidth,
            top: preferBottom ? `${endY - 10}px` : undefined,
            bottom: preferBottom ? undefined : `${Math.abs(endY) - 10}px`,
          }}
        >
          <span className={styles.caption}>
            <span>{label}</span>
            {shortcut ? <kbd className={styles.shortcut}>{shortcut}</kbd> : null}
          </span>
          {detail ? <span className={styles.detail}>{detail}</span> : null}
        </div>
      </div>
    </div>
  );
}

/** Hides the current tooltip; used when a popover opens under the pointer. */
export function useLeadTipHide(): () => void {
  const ctx = useContext(TipContext);
  return useCallback(() => ctx?.hideTip(), [ctx]);
}

export function useLeadTip(label: string, shortcut?: string, detail?: string) {
  const ctx = useContext(TipContext);
  const touchTimerRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (touchTimerRef.current !== null) {
      window.clearTimeout(touchTimerRef.current);
      touchTimerRef.current = null;
    }
    if (dwellTimerRef.current !== null) {
      window.clearTimeout(dwellTimerRef.current);
      dwellTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearTimers(), [clearTimers]);

  return {
    "aria-label": shortcut ? `${label} (${shortcut})` : label,
    onMouseEnter: (e: MouseEvent<HTMLElement>) => {
      ctx?.showTip(e.currentTarget, label, shortcut, detail);
    },
    onMouseLeave: () => {
      ctx?.hideTip();
    },
    // Clicking is acting on the thing the tip describes: the tag has said enough.
    onPointerDown: () => {
      ctx?.hideTip();
    },
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(":focus-visible")) {
        ctx?.showTip(e.currentTarget, label, shortcut, detail);
      }
    },
    onBlur: () => {
      ctx?.hideTip();
    },
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      clearTimers();
      const target = e.currentTarget;
      touchTimerRef.current = window.setTimeout(() => {
        ctx?.showTip(target, label, shortcut, detail);
      }, 350);
    },
    onTouchEnd: () => {
      if (touchTimerRef.current !== null) {
        window.clearTimeout(touchTimerRef.current);
        touchTimerRef.current = null;
      }
      dwellTimerRef.current = window.setTimeout(() => {
        ctx?.hideTip();
      }, 1500);
    },
    onTouchCancel: () => {
      clearTimers();
      ctx?.hideTip();
    },
  };
}
