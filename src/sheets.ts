// Bottom sheets on phones and tablets: drag the top edge to size them, tap it to fold them down to
// the title. Turning the sky folds them too, so that there is something to look at.
type Size = "fold" | "half" | "full";

export function setSheet(el: HTMLElement, size: Size): void {
  el.style.maxHeight = "";
  el.dataset.size = size;
}

export function makeSheet(el: HTMLElement, grips: HTMLElement[], active: () => boolean): void {
  setSheet(el, "half");
  // whatever opens again opens at its usual height
  new MutationObserver(() => { if (!el.hidden) setSheet(el, "half"); }).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  let from: { y: number; h: number; t: number } | null = null;
  let moved = false;
  for (const g of grips) {
    g.addEventListener("pointerdown", (e) => {
      if (!active() || (e.target as HTMLElement).closest("button:not(.grip)")) return;
      from = { y: e.clientY, h: el.getBoundingClientRect().height, t: performance.now() };
      moved = false;
      g.setPointerCapture(e.pointerId);
    });
    g.addEventListener("pointermove", (e) => {
      if (!from) return;
      const dy = from.y - e.clientY;
      if (Math.abs(dy) > 6 && !moved) { moved = true; el.classList.add("drag"); if (el.dataset.size === "fold") el.dataset.size = "half"; }
      if (moved) el.style.maxHeight = `${Math.max(56, from.h + dy)}px`;
    });
    const end = (e: PointerEvent) => {
      if (!from) return;
      const dy = from.y - e.clientY, h = from.h + dy, flick = dy / Math.max(1, performance.now() - from.t); // px per ms, up is positive
      from = null;
      el.classList.remove("drag");
      if (!moved) { setSheet(el, el.dataset.size === "fold" ? "half" : "fold"); return; }
      const H = window.innerHeight;
      if (flick > 0.6) setSheet(el, h > H * 0.3 ? "full" : "half");
      else if (flick < -0.6) setSheet(el, h > H * 0.5 ? "half" : "fold");
      else setSheet(el, h < H * 0.24 ? "fold" : h < H * 0.56 ? "half" : "full");
    };
    g.addEventListener("pointerup", end);
    g.addEventListener("pointercancel", end);
  }
}

/** Fold the sheets when a finger turns the sky. */
export function foldOnSky(sky: HTMLElement, sheets: HTMLElement[], active: () => boolean): void {
  let at: { x: number; y: number } | null = null;
  sky.addEventListener("pointerdown", (e) => { at = { x: e.clientX, y: e.clientY }; });
  sky.addEventListener("pointermove", (e) => {
    if (!at || !active() || Math.hypot(e.clientX - at.x, e.clientY - at.y) < 14) return;
    at = null;
    for (const s of sheets) if (!s.hidden) setSheet(s, "fold");
  });
  sky.addEventListener("pointerup", () => { at = null; });
}
