import { useCallback, useEffect, useRef } from "react";

/** スマホのボトムシートを下スワイプで閉じる。返り値をシート本体の ref に渡す */
export function useSwipeToClose(onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  return useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    let x = 0, y = 0, t = 0, dy = 0, state: "idle" | "wait" | "drag" = "idle";
    const reset = () => { state = "idle"; el.style.transition = "transform .18s"; el.style.transform = ""; };
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || window.matchMedia("(min-width: 640px)").matches) return reset();
      const target = e.target as HTMLElement;
      if (!target.closest("[data-sheet-handle]")) {
        if (target.closest(".leaflet-container,[data-no-swipe]")) return;
        if (target.closest("input,textarea,select")) return;
        for (let n: HTMLElement | null = target; n; n = n === el ? null : n.parentElement) if (n.scrollTop > 0) return;
      }
      x = e.touches[0].clientX; y = e.touches[0].clientY; t = e.timeStamp; dy = 0; state = "wait";
    };
    const move = (e: TouchEvent) => {
      if (state === "idle") return;
      const dx = e.touches[0].clientX - x;
      dy = e.touches[0].clientY - y;
      if (state === "wait") {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        if (dy <= Math.abs(dx)) { state = "idle"; return; }
        state = "drag";
      }
      if (e.cancelable) e.preventDefault();
      el.style.transition = "none";
      el.style.transform = `translateY(${Math.max(0, dy)}px)`;
    };
    const end = (e: TouchEvent) => {
      if (state !== "drag") { state = "idle"; return; }
      const shouldClose = e.type === "touchend" && (dy > 100 || (dy > 30 && dy / (e.timeStamp - t) > 0.5));
      reset();
      if (shouldClose) close.current();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => {
      el.removeEventListener("touchstart", start);
      el.removeEventListener("touchmove", move);
      el.removeEventListener("touchend", end);
      el.removeEventListener("touchcancel", end);
    };
  }, []);
}
