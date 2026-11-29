import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import styles from "./BlueprintModal.module.css";
import { focusableIn, tabBackwardTarget, tabForwardTarget } from "./focus-trap";
import { useLeadTip } from "./GlobalLeadTips";
import { SvgIcon } from "./SvgIcon";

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
  children,
  footer,
}: BlueprintModalProps) {
  const closeTip = useLeadTip("关闭弹窗", "Esc");
  const dialogRef = useRef<HTMLDivElement>(null);

  // Focus moves into the dialog and comes back to whatever opened it, so a keyboard or
  // screen-reader user is never left on an element that is now behind the backdrop.
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (dialog === null) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const [first] = focusableIn(dialog);
    (first ?? dialog).focus();
    return () => returnTo?.focus();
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
    <div className={styles.backdrop}>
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
        aria-label={title}
        tabIndex={-1}
        className={styles.dialog}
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
            <h2 className={styles.title}>{title}</h2>
          </div>
          <button type="button" className="eng-icon-btn" onClick={onClose} {...closeTip}>
            <SvgIcon name="close" size={14} />
          </button>
        </div>
        <div className={styles.body}>{children}</div>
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
