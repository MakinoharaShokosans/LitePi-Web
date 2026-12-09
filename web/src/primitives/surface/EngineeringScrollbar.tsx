import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import styles from "./EngineeringScrollbar.module.css";

export interface EngineeringScrollbarProps {
  children: ReactNode;
  className?: string;
  viewportRef?: RefObject<HTMLDivElement | null>;
  showPercent?: boolean;
}

export function EngineeringScrollbar({
  children,
  className,
  viewportRef: externalRef,
  showPercent = true,
}: EngineeringScrollbarProps) {
  const internalRef = useRef<HTMLDivElement | null>(null);
  const vpRef = externalRef ?? internalRef;

  const [thumb, setThumb] = useState({ top: 0, height: 0, visible: false, pct: 0 });
  const [scrolling, setScrolling] = useState(false);
  const scrollTimerRef = useRef<number | null>(null);

  const syncThumb = useCallback(() => {
    const el = vpRef.current;
    if (!el) return;
    const { scrollTop, scrollHeight, clientHeight } = el;
    if (scrollHeight <= clientHeight + 1) {
      setThumb({ top: 0, height: 0, visible: false, pct: 0 });
      return;
    }
    const ratio = clientHeight / scrollHeight;
    const height = Math.max(24, Math.round(clientHeight * ratio));
    const maxScroll = scrollHeight - clientHeight;
    const progress = maxScroll > 0 ? scrollTop / maxScroll : 0;
    const top = Math.round(progress * (clientHeight - height));
    setThumb({
      top,
      height,
      visible: true,
      pct: Math.round(progress * 100),
    });
  }, [vpRef]);

  useEffect(() => {
    const el = vpRef.current;
    if (!el) return;
    syncThumb();

    const ro = new ResizeObserver(syncThumb);
    ro.observe(el);
    if (el.firstElementChild) {
      ro.observe(el.firstElementChild);
    }

    const mo = new MutationObserver(syncThumb);
    mo.observe(el, { childList: true, subtree: true });

    return () => {
      ro.disconnect();
      mo.disconnect();
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, [syncThumb, vpRef]);

  const handleScroll = () => {
    syncThumb();
    setScrolling(true);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setScrolling(false);
    }, 800);
  };

  return (
    <div className={className ? `${styles.wrapper} ${className}` : styles.wrapper}>
      <div ref={vpRef} className={styles.viewport} onScroll={handleScroll}>
        {children}
      </div>
      {thumb.visible ? (
        <>
          <div className={styles.track} aria-hidden="true">
            <div
              className={styles.thumb}
              style={{
                top: `${thumb.top}px`,
                height: `${thumb.height}px`,
              }}
            />
          </div>
          {showPercent ? (
            <div
              className={styles.readout}
              data-visible="true"
              data-scrolling={scrolling ? "true" : "false"}
              aria-hidden="true"
            >
              {String(thumb.pct).padStart(3, "0")}%
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
