import { type ReactNode, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./BlueprintModal.module.css";
import { focusableIn, tabBackwardTarget, tabForwardTarget } from "./focus-trap.ts";
import { useLeadTip } from "./GlobalLeadTips.tsx";
import { SvgIcon } from "../SvgIcon.tsx";

export interface BlueprintModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  codeTag?: string;
  maxWidth?: number;
  /** Height floor, so a short form does not open as a wide letterbox. */
  minHeight?: number;
  /**
   * A height to hold, rather than one to grow from. Settings switches panes of very
   * different lengths; a dialog that resizes on every click moves the rail under the
   * pointer that is clicking it.
   */
  height?: number;
  /**
   * Where the sheet sits. Centred is right for a confirm; a settings rail belongs at the top,
   * where its rows stay under the pointer while the sheet's bottom edge follows its content.
   */
  align?: "center" | "top";
  children: ReactNode;
  footer?: ReactNode;
}

export function BlueprintModal({
  open,
  onClose,
  title,
  codeTag = "BLUEPRINT",
  maxWidth = 780,
  minHeight,
  height,
  align = "center",
  children,
  footer,
}: BlueprintModalProps) {
  const closeTip = useLeadTip("关闭弹窗", "Esc");
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Focus moves into the dialog and comes back to whatever opened it, so a keyboard or
  // screen-reader user is never left on an element that is now behind the backdrop.
  //
  // It lands on the first control of the *body*, not on the first focusable in the sheet:
  // the header's close button comes first in the DOM, and focusing it programmatically
  // makes Chrome paint its :focus-visible ring — a dialog that greets you with a hairline
  // box around the ✕ reads as a selection, not as a place to work.
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = dialog.querySelector<HTMLElement>(`[data-dialog-body]`);
    const [first] = focusableIn(body ?? dialog);
    const target = first ?? body ?? dialog;
    target.focus({ preventScroll: true });
    // A body with no control at all is read by scrolling from its start.
    if (first === undefined) target.scrollTop = 0;
    // The control that opened this may be gone by the time it closes — a sidebar row's menu
    // removes itself in the same commit that opens a confirm — and focusing a detached node
    // leaves focus on `<body>`, which is where a keyboard user loses the place.
    return () => {
      if (returnTo?.isConnected === true) returnTo.focus();
    };
  }, [open]);

  // Esc and Tab are handled on the dialog rather than on the window: focus only descends
  // into the topmost dialog, so a confirm opened over a panel closes without closing both.
  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const focusables = focusableIn(event.currentTarget);
    const target = event.shiftKey
      ? tabBackwardTarget(focusables, document.activeElement)
      : tabForwardTarget(focusables, document.activeElement);
    if (target === null) return;
    event.preventDefault();
    target.focus();
  };

  if (!open || typeof document === "undefined") {
    return null;
  }

  return createPortal(
    <div className={styles.backdrop} data-align={align}>
      <button
        type="button"
        aria-label="关闭弹窗"
        tabIndex={-1}
        style={{ position: "fixed", inset: 0, width: "100%", height: "100%" }}
        onClick={onClose}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`${styles.dialog} anim-blueprint-open`}
        onKeyDown={onKeyDown}
        style={{
          maxWidth: `${maxWidth}px`,
          ...(minHeight === undefined ? {} : { minHeight: `${minHeight}px` }),
          ...(height === undefined ? {} : { height: `min(${height}px, calc(100dvh - 40px))` }),
        }}
      >
        <div className={styles.header}>
          <div className={styles.titleGroup}>
            <span className={styles.codeTag}>{codeTag}</span>
            <h2 className={styles.title} id={titleId}>
              {title}
            </h2>
          </div>
          <button type="button" className="eng-icon-btn" onClick={onClose} {...closeTip}>
            <SvgIcon name="close" size={14} />
          </button>
        </div>
        <div className={styles.body} data-dialog-body>
          {children}
        </div>
        {footer ? <div className={styles.footer}>{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface BlueprintConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  targetDetail?: string;
  /** Text for the confirm button; without it the button stays an icon. */
  confirmLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function BlueprintConfirmModal({
  open,
  title,
  message,
  targetDetail,
  confirmLabel,
  onConfirm,
  onCancel,
}: BlueprintConfirmModalProps) {
  const cancelTip = useLeadTip("取消操作", "Esc");
  const confirmTip = useLeadTip(confirmLabel ?? "确认执行");

  return (
    <BlueprintModal
      open={open}
      onClose={onCancel}
      title={title}
      codeTag="CONFIRM"
      maxWidth={440}
      footer={
        <>
          <button type="button" className="eng-icon-btn" onClick={onCancel} {...cancelTip}>
            <SvgIcon name="close" size={14} />
          </button>
          {confirmLabel === undefined ? (
            <button
              type="button"
              className="eng-icon-btn"
              data-active="true"
              onClick={onConfirm}
              {...confirmTip}
            >
              <SvgIcon name="check" size={14} />
            </button>
          ) : (
            <button type="button" className={styles.confirmAction} onClick={onConfirm} {...confirmTip}>
              {confirmLabel}
            </button>
          )}
        </>
      }
    >
      <div className={styles.confirmBody}>
        <p className={styles.confirmPrompt}>{message}</p>
        {targetDetail ? <div className={styles.confirmTarget}>{targetDetail}</div> : null}
      </div>
    </BlueprintModal>
  );
}
