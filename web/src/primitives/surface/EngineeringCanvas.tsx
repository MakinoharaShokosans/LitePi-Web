import { useEffect, useRef } from "react";

export interface EngineeringCanvasProps {
  width: number;
  height: number;
  className?: string;
  animate?: boolean;
  onDraw: (ctx: CanvasRenderingContext2D, width: number, height: number, timeMs: number) => void;
}

/**
 * DPR-scaled Canvas primitive that automatically pauses rAF when offscreen
 * (IntersectionObserver) or when the browser tab is hidden.
 */
export function EngineeringCanvas({
  width,
  height,
  className,
  animate = true,
  onDraw,
}: EngineeringCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(onDraw);
  drawRef.current = onDraw;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));

    let inView = true;
    let docVisible = document.visibilityState !== "hidden";
    let rafId = 0;

    const renderFrame = (timeMs: number) => {
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      drawRef.current(ctx, width, height, timeMs);
      ctx.restore();
    };

    const tick = (timeMs: number) => {
      if (!inView || !docVisible) {
        rafId = 0;
        return;
      }
      renderFrame(timeMs);
      if (animate) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    const startIfReady = () => {
      if (inView && docVisible && rafId === 0) {
        if (animate) {
          rafId = window.requestAnimationFrame(tick);
        } else {
          renderFrame(performance.now());
        }
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        inView = entry ? entry.isIntersecting : true;
        if (inView) {
          startIfReady();
        } else if (rafId !== 0) {
          window.cancelAnimationFrame(rafId);
          rafId = 0;
        }
      },
      { threshold: 0.01 },
    );
    io.observe(canvas);

    const onVisChange = () => {
      docVisible = document.visibilityState !== "hidden";
      if (docVisible) {
        startIfReady();
      } else if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    document.addEventListener("visibilitychange", onVisChange);

    startIfReady();

    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisChange);
      if (rafId !== 0) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [animate, height, width]);

  return (
    <canvas
      ref={canvasRef}
      className={className}
      style={{ width: `${width}px`, height: `${height}px`, display: "block" }}
    />
  );
}
