import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

interface View { scale: number; x: number; y: number }

const MAX_SCALE = 2.5;
const MIN_START = 0.6; // initial zoom floor: seats stay tappable on phones
const DRAG_THRESHOLD = 5; // px before a press becomes a pan (so taps still select seats)

/**
 * Pan & zoom for a fixed-size canvas inside a viewport.
 *  - Starts "fitted": the whole canvas visible, centred (never upscaled past 1.15).
 *  - Drag (mouse / one finger) pans; pinch or Ctrl/⌘ + wheel zooms around the
 *    pointer; plain wheel pans vertically. Zoom buttons zoom around the centre.
 *  - Taps that didn't move pass through to children; drags swallow the click.
 *  - Everything is a single GPU transform, so it stays smooth on phones.
 */
export const usePanZoom = (deps: unknown[]) => {
  const viewport = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [animate, setAnimate] = useState(false);
  const fitRef = useRef(1);
  const minRef = useRef(0.3);
  const size = useRef({ w: 0, h: 0, vw: 0, vh: 0 });

  /** Keep at least a margin of the canvas on screen. */
  const clamp = useCallback((v: View): View => {
    const { w, h, vw, vh } = size.current;
    const scale = Math.min(MAX_SCALE, Math.max(minRef.current, v.scale));
    const cw = w * scale, ch = h * scale;
    const x = cw <= vw ? (vw - cw) / 2 : Math.min(0, Math.max(vw - cw, v.x));
    const y = ch <= vh ? Math.max(0, Math.min(v.y, vh - ch)) : Math.min(0, Math.max(vh - ch, v.y));
    return { scale, x, y };
  }, []);

  /**
   * `whole` shows the entire house; otherwise start at a comfortably tappable
   * size (seats ≈ 18px+) centred horizontally — on phones the house is wider
   * than the screen, so users pan sideways instead of squinting.
   */
  const fit = useCallback((smooth = true, whole = false) => {
    const vp = viewport.current, cv = canvas.current;
    if (!vp || !cv) return;
    const w = cv.offsetWidth, h = cv.offsetHeight, vw = vp.clientWidth, vh = vp.clientHeight;
    size.current = { w, h, vw, vh };
    const all = Math.min(1.15, (vw - 24) / Math.max(w, 1), (vh - 24) / Math.max(h, 1));
    const start = Math.min(1.15, Math.max(all, Math.min(MIN_START, (vw - 24) / Math.max(w, 1) * 2.5)));
    const f = whole ? all : start;
    fitRef.current = all;
    minRef.current = Math.min(all, 0.3);
    setAnimate(smooth);
    setView(clamp({ scale: f, x: (vw - w * f) / 2, y: 12 }));
  }, [clamp]);

  useLayoutEffect(() => {
    fit(false);
    const ro = new ResizeObserver(() => fit(false));
    if (viewport.current) ro.observe(viewport.current);
    if (canvas.current) ro.observe(canvas.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  /** Zoom by `factor` keeping the viewport point (px, py) fixed. */
  const zoomAt = useCallback((factor: number, px?: number, py?: number, smooth = false) => {
    const { vw, vh } = size.current;
    const cx = px ?? vw / 2, cy = py ?? vh / 2;
    setAnimate(smooth);
    setView((v) => {
      const scale = Math.min(MAX_SCALE, Math.max(minRef.current, v.scale * factor));
      const k = scale / v.scale;
      return clamp({ scale, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k });
    });
  }, [clamp]);

  // Pointer pan + pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startX: number; startY: number; pinch?: number }>({ moved: false, startX: 0, startY: 0 });

  const onPointerDown = (e: React.PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) gesture.current = { moved: false, startX: e.clientX, startY: e.clientY };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.moved = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const next = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, next);
    const g = gesture.current;

    if (pointers.current.size === 2 && g.pinch) {
      const [a, b] = [...pointers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const rect = viewport.current!.getBoundingClientRect();
      zoomAt(dist / g.pinch, (a.x + b.x) / 2 - rect.left, (a.y + b.y) / 2 - rect.top);
      g.pinch = dist;
      return;
    }
    if (!g.moved && Math.hypot(next.x - g.startX, next.y - g.startY) < DRAG_THRESHOLD) return;
    if (!g.moved) { g.moved = true; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }
    setAnimate(false);
    setView((v) => clamp({ ...v, x: v.x + next.x - prev.x, y: v.y + next.y - prev.y }));
  };

  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current.pinch = undefined;
  };

  /** Swallow the click that ends a drag so it doesn't toggle a seat. */
  const onClickCapture = (e: React.MouseEvent) => {
    if (gesture.current.moved) { e.stopPropagation(); e.preventDefault(); gesture.current.moved = false; }
  };

  // Wheel: Ctrl/⌘ (and trackpad pinch) zooms, otherwise pans. Needs a non-passive listener.
  useEffect(() => {
    const vp = viewport.current;
    if (!vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = vp.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - rect.left, e.clientY - rect.top);
      else { setAnimate(false); setView((v) => clamp({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY })); }
    };
    vp.addEventListener('wheel', onWheel, { passive: false });
    return () => vp.removeEventListener('wheel', onWheel);
  }, [zoomAt, clamp]);

  return {
    viewport,
    canvas,
    style: {
      transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
      transformOrigin: '0 0',
      transition: animate ? 'transform 220ms cubic-bezier(.2,.8,.2,1)' : 'none',
      willChange: 'transform',
    } as React.CSSProperties,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onClickCapture },
    zoomIn: () => zoomAt(1.3, undefined, undefined, true),
    zoomOut: () => zoomAt(1 / 1.3, undefined, undefined, true),
    fit: () => fit(true, true),
    /** True when the whole house is in view. */
    isFitted: Math.abs(view.scale - fitRef.current) < 0.01,
    canZoomIn: view.scale < MAX_SCALE - 0.01,
    canZoomOut: view.scale > minRef.current + 0.01,
  };
};
