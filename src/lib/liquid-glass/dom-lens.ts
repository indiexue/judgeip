/**
 * Vanilla DOM adapter for bilalgursen/liquid-glass GlassLens (traveling segmented-control lens).
 * Powers the 3-way Theme Switcher, Main Navigation bar, and Section Jump Bar when Liquid Glass mode is active.
 */
import { drawAround } from './dom-snapshot';
import { ensureGlassCoreStyles } from './dom-layer';
import { SPRINGS, clamp, getGlassEngine, lerp, stepSpring, surfaceColorOf, type GlassView, type Rgb, type Spring } from './engine';

const OPTION_UNITS = 80;
const OPTICS = (OPTION_UNITS * 1.35) / 120;
const TRAVEL_W = 0.12;
const TRAVEL_H = 0.35;

type Box = { x: number; y: number; w: number; h: number; r: number };

export interface MountGlassLensOptions {
  itemSelector: string;
  activeSelector: string;
}

export function mountGlassLens(root: HTMLElement, opts: MountGlassLensOptions): () => void {
  const engine = getGlassEngine();
  if (!engine) return () => {};
  ensureGlassCoreStyles();

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  root.setAttribute('data-glass-host', '');

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-glass-lens-canvas', '1');
  canvas.style.cssText = 'position:absolute;z-index:1;max-width:none;pointer-events:none;width:0;height:0;';
  root.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    root.removeAttribute('data-glass-host');
    return () => {};
  }

  let target: Box | null = null;
  let active = false;
  let pressed = false;
  let wasTraveling = false;
  let surface: Rgb = [0.95, 0.97, 1];
  let color: Rgb = [1, 1, 1];

  const mx: Spring = { x: 0, v: 0 };
  const my: Spring = { x: 0, v: 0 };
  const mw: Spring = { x: 0, v: 0 };
  const mh: Spring = { x: 0, v: 0 };
  const press: Spring = { x: 0, v: 0 };

  const measureActive = (): Box | null => {
    const el = root.querySelector<HTMLElement>(opts.activeSelector);
    if (!el) return null;
    const a = root.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) return null;
    const rad = parseFloat(getComputedStyle(el).borderTopLeftRadius) || Math.min(b.width, b.height) / 2;
    return {
      x: b.left - a.left + root.scrollLeft + b.width / 2,
      y: b.top - a.top + root.scrollTop + b.height / 2,
      w: b.width,
      h: b.height,
      r: rad,
    };
  };

  const place = (b: Box) => {
    mx.x = b.x;
    my.x = b.y;
    mw.x = b.w;
    mh.x = b.h;
    mx.v = my.v = mw.v = mh.v = 0;
  };

  const sync = (slide: boolean) => {
    const next = measureActive();
    if (!next) return;
    const s = engine.resolveColor(surfaceColorOf(root.parentElement));
    surface = [s[0], s[1], s[2]];
    const hadTarget = target !== null;
    target = next;
    if (!hadTarget || !slide || reduced.matches) {
      place(next);
      active = false;
      delete root.dataset.glassMoving;
      delete root.dataset.glassTraveling;
      view.dirty = true;
      engine.wake();
      return;
    }
    if (!active) {
      active = true;
    }
    root.dataset.glassMoving = '';
    view.dirty = true;
    engine.wake();
  };

  const stop = () => {
    active = false;
    press.x = press.v = 0;
    if (target) place(target);
    delete root.dataset.glassMoving;
    delete root.dataset.glassTraveling;
    view.dirty = true;
  };

  const view: GlassView = {
    canvas,
    ctx,
    dirty: false,
    visible: false,
    step: (dt, still) => {
      if (!active || !target) return false;
      if (still) {
        stop();
        return false;
      }
      const a = stepSpring(mx, target.x, SPRINGS.slide, dt);
      const b = stepSpring(my, target.y, SPRINGS.slide, dt);
      const c = stepSpring(mw, target.w, SPRINGS.slide, dt);
      const d = stepSpring(mh, target.h, SPRINGS.slide, dt);
      const traveling = Math.hypot(mx.x - target.x, my.x - target.y) > target.w * 0.06;
      if (wasTraveling && !traveling && !pressed) engine.light(view, { brief: true });
      wasTraveling = traveling;
      const open = pressed || traveling;
      if (open) root.dataset.glassTraveling = '';
      else delete root.dataset.glassTraveling;
      const e = stepSpring(press, open ? 1 : 0, SPRINGS.press, dt);
      const moving = a || b || c || d || e;
      if (!moving && !pressed && !engine.lit(view)) stop();
      return moving;
    },
    lens: () => {
      if (!active || !target) return null;
      const pc = clamp(press.x);
      const hx = (mw.x / 2) * (1 + TRAVEL_W * pc);
      const hy = (mh.x / 2) * (1 + TRAVEL_H * pc);
      const padX = Math.ceil(hx * 0.4) + 12;
      const padY = Math.ceil(hy * 0.6) + 14;
      const left = mx.x - hx - padX;
      const top = my.x - hy - padY;
      const width = hx * 2 + padX * 2;
      const height = hy * 2 + padY * 2;
      const rect = root.getBoundingClientRect();
      const unit = (mh.x / OPTION_UNITS) * OPTICS;
      return {
        left,
        top,
        width,
        height,
        unit,
        cx: width / 2,
        cy: height / 2,
        hx,
        hy,
        radius: 999,
        bodyX: 0,
        bevel: lerp(42, 62, pc),
        shadow: 0.1 * lerp(0.55, 1, pc),
        shadowSoftness: 28 * lerp(0.6, 1, pc),
        shadowOffset: 16 * lerp(0.5, 1, pc),
        strength: 1,
        color,
        surface,
        edgeClear: 0.25,
        cursorLight: true,
        pointerLight: true,
        reflection: {
          height: mh.x,
          live: false,
          paint: (around, reachPx) => {
            drawAround(around, document.body, { left: rect.left + left, top: rect.top + top, width, height }, reachPx, {
              skip: (el) => el === root || el.hasAttribute('data-glass-skip'),
            });
          },
        },
        refraction: {
          paint: (back) => {
            back.fillStyle = `rgb(${Math.round(surface[0] * 255)} ${Math.round(surface[1] * 255)} ${Math.round(surface[2] * 255)})`;
            back.fillRect(0, 0, width, height);
            return true;
          },
          refract: lerp(40, 34, pc),
          magnify: 0.16 * pc,
          dispersion: 0.18 * pc,
          blurCenter: 0.15,
          blurEdge: 1.8,
          frost: lerp(0.75, 0.12, pc),
          blur: 1.5,
        },
        screenX: rect.left + mx.x,
        screenY: rect.top + my.x,
        scale: 1,
      };
    },
    drawn: () => {},
    lost: () => {
      stop();
    },
  };

  const onDown = (e: PointerEvent) => {
    const item = (e.target as Element | null)?.closest?.(opts.itemSelector);
    if (!item || !root.contains(item)) return;
    const b = measureActive();
    if (b && !active) {
      target = b;
      place(b);
    }
    pressed = true;
    active = true;
    root.dataset.glassMoving = '';
    view.dirty = true;
    engine.wake();
  };
  const onUp = () => {
    if (!pressed) return;
    pressed = false;
    window.setTimeout(() => sync(true), 16);
  };

  root.addEventListener('pointerdown', onDown);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);

  const io = new IntersectionObserver(([entry]) => {
    view.visible = !!entry?.isIntersecting;
    if (view.visible && !active) sync(false);
  });
  io.observe(root);

  const ro = new ResizeObserver(() => {
    if (active) {
      const next = measureActive();
      if (next) {
        target = next;
        view.dirty = true;
        engine.wake();
      }
      return;
    }
    sync(false);
  });
  ro.observe(root);

  const mo = new MutationObserver(() => sync(true));
  mo.observe(root, {
    subtree: true,
    attributes: true,
    attributeFilter: ['class', 'aria-current', 'aria-checked', 'aria-selected', 'aria-pressed', 'data-lg-active'],
  });

  engine.add(view);
  sync(false);

  return () => {
    engine.remove(view);
    canvas.remove();
    io.disconnect();
    ro.disconnect();
    mo.disconnect();
    root.removeEventListener('pointerdown', onDown);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    delete root.dataset.glassMoving;
    delete root.dataset.glassTraveling;
    root.removeAttribute('data-glass-host');
  };
}
