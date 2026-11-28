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
  rect: DOMRect;
}

interface TipContextValue {
  showTip: (el: HTMLElement, label: string, shortcut?: string) => void;
  hideTip: () => void;
}

const TipContext = createContext<TipContextValue | null>(null);

export function GlobalLeadTipsProvider({ children }: { children: ReactNode }) {
  const [tip, setTip] = useState<TipPayload | null>(null);
  const hideTimerRef = useRef<number | null>(null);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const showTip = useCallback(
    (el: HTMLElement, label: string, shortcut?: string) => {
      clearHideTimer();
      const rect = el.getBoundingClientRect();
      setTip({ label, shortcut, rect });
    },
    [clearHideTimer],
  );

  const hideTip = useCallback(() => {
    clearHideTimer();
    setTip(null);
  }, [clearHideTimer]);

  useEffect(() => {
    const onScrollOrResize = () => setTip(null);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      clearHideTimer();
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [clearHideTimer]);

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
  const { rect, label, shortcut } = tip;

  const estWidth = Math.max(88, label.length * 8 + (shortcut ? shortcut.length * 7 + 20 : 20));
  const preferRight = rect.left + estWidth + 32 < vw;
  const preferBottom = rect.bottom + 46 < vh;

  const anchorX = rect.left + rect.width / 2;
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
        <svg className={styles.leaderSvg} width="4" height="4" viewBox="-24 -24 48 48">
          <title>lead-tip-line</title>
          <circle cx="0" cy="0" r="2" fill="var(--ink-primary)" />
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
            top: preferBottom ? `${endY - 11}px` : undefined,
            bottom: preferBottom ? undefined : `${Math.abs(endY) - 11}px`,
          }}
        >
          <span>{label}</span>
          {shortcut ? <span className={styles.shortcut}>{shortcut}</span> : null}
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

export function useLeadTip(label: string, shortcut?: string) {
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
      ctx?.showTip(e.currentTarget, label, shortcut);
    },
    onMouseLeave: () => {
      ctx?.hideTip();
    },
    onFocus: (e: FocusEvent<HTMLElement>) => {
      if (e.currentTarget.matches(":focus-visible")) {
        ctx?.showTip(e.currentTarget, label, shortcut);
      }
    },
    onBlur: () => {
      ctx?.hideTip();
    },
    onTouchStart: (e: TouchEvent<HTMLElement>) => {
      clearTimers();
      const target = e.currentTarget;
      touchTimerRef.current = window.setTimeout(() => {
        ctx?.showTip(target, label, shortcut);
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
