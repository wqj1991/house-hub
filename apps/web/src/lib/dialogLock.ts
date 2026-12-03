import { useEffect } from "react";

/**
 * 弹层通用行为：Esc 关闭 + 锁住背景滚动。
 * 移动端真正的滚动容器是 .m-viewport、桌面端是 .desktop-content，
 * 只改 body.style.overflow 拦不住它们，所以统一用 body class 在 CSS 里一起锁。
 */
export function useDialogLock(open: boolean, onClose: () => void): void {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    document.body.classList.add("is-modal-open");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.classList.remove("is-modal-open");
    };
  }, [open, onClose]);
}
