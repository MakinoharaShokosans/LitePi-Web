import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./PrecisionCursor.module.css";

export function PrecisionCursor({ enabled }: { enabled: boolean }) {
  const [pos, setPos] = useState<{ x: number; y: number; locked: boolean } | null>(null);

  useEffect(() => {
    if (!enabled) {
      setPos(null);
      return;
    }
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (!finePointer) {
      return;
    }

    const onMove = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const locked = Boolean(
        target?.closest("button, a, input, textarea, [role='slider'], [role='button']"),
      );
      setPos({ x: Math.round(e.clientX), y: Math.round(e.clientY), locked });
    };

    const onLeave = () => setPos(null);

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerleave", onLeave);
    };
  }, [enabled]);

  if (!enabled || !pos || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className={styles.root} aria-hidden="true">
      <div
        className={styles.reticle}
        data-locked={pos.locked ? "true" : "false"}
        style={{
          transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
        }}
      >
        <svg className={styles.crossSvg} viewBox="0 0 24 24" fill="none" stroke="currentColor">
          <title>precision-cursor</title>
          <line x1="12" y1="2" x2="12" y2="8" strokeWidth="1.2" />
          <line x1="12" y1="16" x2="12" y2="22" strokeWidth="1.2" />
          <line x1="2" y1="12" x2="8" y2="12" strokeWidth="1.2" />
          <line x1="16" y1="12" x2="22" y2="12" strokeWidth="1.2" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </svg>
        <div className={styles.coords}>
          {pos.x},{pos.y}
        </div>
      </div>
    </div>,
    document.body,
  );
}
