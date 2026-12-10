/**
 * Vanilla DOM adapter for bilalgursen/liquid-glass GlassLayer.
 * Drives the verbatim WebGL2 `engine.ts` and `dom-snapshot.ts` directly on any HTMLElement
 * without requiring React, preserving the exact optical constants, spring physics, and pull-stretch math.
 */
import { drawAround, drawDom } from './dom-snapshot';
import {
  DESIGN_HEIGHT,
  PULL,
  SPRINGS,
  TEMPO_CSS,
  clamp,
  cohesionSoftness,
  getGlassEngine,
  lerp,
  mixRgb,
  rgbCss,
  stepSpring,
  surfaceColorOf,
  type GlassView,
  type Rgb,
  type Spring,
} from './engine';

export type GlassMaterial = 'clear' | 'tinted';

export type GlassOptics = {
  tintColor?: string;
  borderColor?: string;
  borderAlpha?: number;
  borderWidth?: number;
  outlineColor?: string;
  outlineAlpha?: number;
  outlineWidth?: number;
  frostMix?: number;
  frostEdge?: number;
  saturation?: number;
  clearBlur?: number;
  clearBlurEdge?: number;
  refraction?: number;
  bendMode?: 'edge' | 'radial' | 'bezel';
  bendDepth?: number;
  bendCurve?: number;
  dispersion?: number;
  magnify?: number;
  zoom?: number;
  rimShine?: number;
  light?: number;
  cursorLight?: boolean;
  bevel?: number;
  rim?: number;
  rimWidth?: number;
  fresnel?: number;
  inner?: number;
  reflection?: number;
  caustic?: number;
  mirror?: number;
  shadow?: number;
  shadowSoftness?: number;
  shadowOffset?: number;
  shadowFlush?: boolean;
  dark?: {
    tintColor?: string;
    tint?: number;
    borderColor?: string;
    borderAlpha?: number;
    outlineColor?: string;
    outlineAlpha?: number;
  };
};

export interface MountGlassLayerOptions {
  material?: GlassMaterial;
  tint?: number;
  blur?: number;
  live?: boolean;
  swell?: boolean;
  pull?: boolean;
  optics?: GlassOptics;
}

/** Verbatim GlassCard optics from bilalgursen/liquid-glass/glass-card.tsx */
export const CARD_OPTICS: GlassOptics = {
  bendMode: 'radial',
  borderColor: '#ffffff',
  borderAlpha: 0.55,
  borderWidth: 1,
  outlineColor: '#000000',
  outlineAlpha: 0.08,
  outlineWidth: 0.5,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  cursorLight: false,
  shadow: 0,
  dark: {
    tintColor: '#282828',
    tint: 0.62,
    borderColor: '#ffffff',
    borderAlpha: 0.45,
    outlineColor: '#000000',
    outlineAlpha: 0.17,
  },
};

/** Verbatim GlassButton clear optics */
export const BUTTON_CLEAR_OPTICS: GlassOptics = {
  borderColor: '#ffffff',
  borderAlpha: 0.5,
  borderWidth: 0.9,
  saturation: 1.35,
  refraction: 1.05,
  dispersion: 0.14,
  cursorLight: true,
};

const HOVER_GROW = 0.08;
const MAX_GROW_PX = 6;
const PRESS_SCALE = 1.045;
const HOVER_SCALE = 1.02;

const SETTLE = { after: 250, gap: 50 };
let settleAt = 0;

function whenSettled(arm: (timer: number) => void, take: () => void) {
  const now = performance.now();
  const at = Math.max(now + SETTLE.after, settleAt + SETTLE.gap);
  settleAt = at;
  arm(window.setTimeout(take, Math.max(0, at - now)));
}

const STYLE_ID = 'judgeip-liquid-glass-core-css';

export const GLASS_CORE_CSS = `
${TEMPO_CSS}
[data-theme="liquidglass"] [data-glass-host]{position:relative;isolation:isolate;-webkit-tap-highlight-color:transparent}
[data-theme="liquidglass"] [data-glass-host][data-glass-ready]{background:transparent!important;border-color:transparent!important;box-shadow:none!important;-webkit-backdrop-filter:none!important;backdrop-filter:none!important}
[data-theme="liquidglass"] [data-glass-host][data-glass-card][data-glass-ready]{box-shadow:0 16.5px 36px rgba(15,23,42,.08),0 26.4px 55.9px rgba(15,23,42,.06)!important}
@keyframes glass-in{from{opacity:0;filter:blur(3px);transform:translateY(4px)}}
@media (prefers-reduced-motion:reduce){[data-glass-in]{animation:none}}
`;

export function ensureGlassCoreStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = GLASS_CORE_CSS;
  document.head.appendChild(style);
}

export function removeGlassCoreStyles(): void {
  const el = document.getElementById(STYLE_ID);
  if (el) el.remove();
}

export function mountGlassLayer(host: HTMLElement, opts: MountGlassLayerOptions = {}): () => void {
  const engine = getGlassEngine();
  if (!engine) return () => {};

  ensureGlassCoreStyles();

  const material: GlassMaterial = opts.material ?? 'clear';
  const clear = material === 'clear';
  const tint = opts.tint ?? (clear ? 0.72 : 0.6);
  const blur = opts.blur ?? 0;
  const live = opts.live ?? false;
  const swell = opts.swell ?? true;
  const pull = opts.pull ?? true;
  const optics = opts.optics;

  host.setAttribute('data-glass-host', '');
  if (!swell) host.setAttribute('data-glass-card', '');

  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('data-glass-canvas', '1');
  canvas.style.cssText = 'position:absolute;z-index:-1;max-width:none;pointer-events:none;width:0;height:0;';
  host.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    host.removeAttribute('data-glass-host');
    host.removeAttribute('data-glass-card');
    return () => {};
  }

  let w = 0;
  let h = 0;
  let corner: number | null = null;
  let corners: [number, number, number, number] | null = null;
  let surface: Rgb = [0.95, 0.96, 0.97];
  let color: [Rgb, Rgb] = [[1, 1, 1], [1, 1, 1]];
  let border: [Rgb, Rgb] | null = null;
  let borderAlpha = 1;
  let outline: { color: Rgb; alpha: number } | null = null;
  let darkGlass = false;
  let colorT = 1;
  let unpaintable = false;
  let sampled = false;
  let pressed = false;
  let hovered = false;
  let ready = false;
  let unstretched = '';
  let unstretchedAt = '';

  const page = {
    canvas: document.createElement('canvas'),
    ctx: null as CanvasRenderingContext2D | null,
    key: '',
    at: 0,
    stale: true,
    fill: '',
    size: '',
    lx: 0,
    ly: 0,
    sx: 0,
    sy: 0,
    pinned: [] as Element[],
    painted: [] as Element[],
    pins: [] as { left: number; top: number; right: number; bottom: number }[],
    rigid: false,
    read: '',
    scrolled: false,
    timer: 0,
    near: undefined as Element[] | undefined,
  };

  const press: Spring = { x: 0, v: 0 };
  const growX: Spring = { x: 0, v: 0 };
  const growY: Spring = { x: 0, v: 0 };
  const scale: Spring = { x: 1, v: 0 };

  const maxScale = () => 1 + MAX_GROW_PX / Math.max(Math.min(w, h), 1);

  const view: GlassView = {
    canvas,
    ctx,
    dirty: true,
    visible: false,
    button: swell,
    pull: pull && swell,
    grow: 1,
    step: (dt, still) => {
      if (still) {
        press.x = growX.x = growY.x = press.v = growX.v = growY.v = 0;
        scale.x = 1;
        view.grow = 1;
        if (colorT !== 1) view.dirty = true;
        colorT = 1;
        return false;
      }
      const hov = hovered ? 1 : 0;
      const down = pressed || (swell && view.held === true);
      const target = down ? Math.min(PRESS_SCALE, maxScale()) : hov ? Math.min(HOVER_SCALE, maxScale()) : 1;
      const a = stepSpring(press, down ? 1 : 0, SPRINGS.press, dt);
      const b = stepSpring(growX, hov, SPRINGS.hoverX, dt);
      const c = stepSpring(growY, hov, SPRINGS.hoverY, dt);
      const d = stepSpring(scale, target, SPRINGS.press, dt);
      view.grow = scale.x;
      const fading = 1 - colorT > 0.004;
      colorT = fading ? colorT + (1 - colorT) * Math.min(1, dt * 14) : 1;
      return a || b || c || d || fading || (clear && live && view.visible);
    },
    lens: (refresh) => {
      if (refresh) {
        w = host.offsetWidth;
        h = host.offsetHeight;
        const style = getComputedStyle(host);
        const pxOf = (rounding: string) =>
          rounding.endsWith('%') ? (Math.min(w, h) * parseFloat(rounding)) / 100 : parseFloat(rounding) || 0;
        const px = pxOf(style.borderTopLeftRadius);
        corner = px >= Math.min(w, h) / 2 - 0.5 ? null : px;
        const four: [number, number, number, number] = [
          px,
          pxOf(style.borderTopRightRadius),
          pxOf(style.borderBottomRightRadius),
          pxOf(style.borderBottomLeftRadius),
        ];
        corners = corner !== null && four.some((r) => Math.abs(r - px) > 0.01) ? four : null;

        const s = engine.resolveColor(surfaceColorOf(host.parentElement));
        surface = [s[0], s[1], s[2]];
        if (clear) {
          const o = optics;
          const luminance = 0.2126 * surface[0] + 0.7152 * surface[1] + 0.0722 * surface[2];
          const custom =
            o?.tintColor
            || getComputedStyle(host).getPropertyValue('--glass-tint').trim()
            || (luminance > 0.5 ? '' : (o?.dark?.tintColor ?? ''));
          const t = custom ? engine.resolveColor(custom) : null;
          const tc: Rgb = t ? [t[0], t[1], t[2]] : luminance > 0.5 ? [1, 1, 1] : [0.14, 0.17, 0.24];
          const tone = 0.2126 * tc[0] + 0.7152 * tc[1] + 0.0722 * tc[2] > 0.5 ? 'light' : 'dark';
          if (host.dataset.glassTone !== tone) host.dataset.glassTone = tone;
          darkGlass = tone === 'dark';
          color = [tc, tc];
          const line = darkGlass ? { ...o, ...o?.dark } : o;
          const bc = line?.borderColor && (line.borderAlpha ?? 0) > 0 ? engine.resolveColor(line.borderColor) : null;
          border = bc ? [[bc[0], bc[1], bc[2]], [bc[0], bc[1], bc[2]]] : null;
          borderAlpha = bc ? clamp((line?.borderAlpha ?? 0) * bc[3]) : 1;
          const oc = (line?.outlineAlpha ?? 0) > 0 ? engine.resolveColor(line?.outlineColor || '#000000') : null;
          outline = oc ? { color: [oc[0], oc[1], oc[2]], alpha: clamp((line?.outlineAlpha ?? 0) * oc[3]) } : null;
          colorT = 1;
          sampled = true;
        } else {
          const had = 'glassReady' in host.dataset;
          const transition = host.style.transition;
          host.style.transition = 'none';
          if (had) delete host.dataset.glassReady;
          const st = getComputedStyle(host);
          const fill = engine.resolveColor(st.backgroundColor);
          const bw = st.borderTopStyle === 'solid' ? parseFloat(st.borderTopWidth) || 0 : 0;
          const bc = engine.resolveColor(st.borderTopColor);
          const cannot = st.backgroundImage !== 'none' || (st.borderTopStyle !== 'solid' && st.borderTopStyle !== 'none');
          if (had) {
            host.dataset.glassReady = '';
            void getComputedStyle(host).backgroundColor;
          }
          host.style.transition = transition;
          const next = mixRgb(surface, [fill[0], fill[1], fill[2]], fill[3]);
          const nextBorder: Rgb | null = bw > 0 && bc[3] > 0.02 ? mixRgb(next, [bc[0], bc[1], bc[2]], bc[3]) : null;
          unpaintable = cannot || (fill[3] < 0.02 && !nextBorder);
          const now = sampled ? mixRgb(color[0], color[1], colorT) : next;
          const nowBorder = sampled && border ? mixRgb(border[0], border[1], colorT) : (nextBorder ?? next);
          const changed = sampled && (now.some((v, i) => Math.abs(v - next[i]) > 0.004) || !!border !== !!nextBorder);
          color = [now, next];
          border = nextBorder ? [nowBorder, nextBorder] : null;
          colorT = changed ? 0 : 1;
          sampled = true;
          if (changed) engine.wake();
        }
      }
      if (w < 2 || h < 2) return null;
      if (unpaintable) {
        if (ready) {
          ready = false;
          delete host.dataset.glassReady;
        }
        return null;
      }

      const p = clamp(press.x, -0.12, 1.15);
      const s = Math.max(0.5, scale.x);
      const k = lerp(1, Math.min(PRESS_SCALE, maxScale()), p) / s;
      const grow = (h * HOVER_GROW) / s;
      const sh = Math.max(1, h);
      const hy = (h / 2) * k + grow * growY.x;
      const reach = (w / 2) * k + grow * growX.x;
      const px = view.pulled?.sx ?? 1;
      const py = view.pulled?.sy ?? 1;
      const most = px === 1 && py === 1 ? 0 : Math.max(w, h) <= PULL.smallUntil ? PULL.smallStretchMax : PULL.stretchMax;
      const melt = swell ? Math.ceil(cohesionSoftness(h) / 4) + 3 : 0;
      const tuned = optics;
      const cast = (tuned?.shadow ?? 1) > 0;
      const softly = (swell ? 34 : 34 * 0.6) * Math.max(0.05, tuned?.shadowSoftness ?? 1) * 1.5;
      const below = ((swell ? 22 : 22 * 0.5) * Math.max(0, tuned?.shadowOffset ?? 1) * 1.6 + softly) / DESIGN_HEIGHT;
      const beside = cast && (tuned?.shadowSoftness ?? 1) > 1 ? Math.ceil((sh * softly) / DESIGN_HEIGHT) + 8 : 0;

      const padX = Math.max(8, Math.ceil(reach * (1 + most) - w / 2 + 2), melt, beside);
      const above = Math.max(10, Math.ceil(hy * (1 + most) - h / 2 + 2), melt, Math.ceil(beside / 3));
      const padBottom = !cast ? above : Math.round(sh * Math.max(0.8, below + 0.08) + 4) + (beside ? 8 : 0);
      const padTop = above;

      const origin = `${padX + w / 2}px ${padTop + h / 2}px`;
      const undo = px === 1 && py === 1 ? '' : `${(1 / px).toFixed(6)} ${(1 / py).toFixed(6)}`;
      if (undo !== unstretched || (undo && origin !== unstretchedAt)) {
        canvas.style.transformOrigin = unstretchedAt = origin;
        canvas.style.scale = unstretched = undo;
      }

      const rect = host.getBoundingClientRect();
      const pc = clamp(press.x);
      const unit = sh / DESIGN_HEIGHT;
      const bevel = lerp(DESIGN_HEIGHT * 0.42, 62, pc);
      const radius = corner === null ? 999 : corner * (hy / (h / 2));
      const each = corners ? (corners.map((r) => r * (hy / (h / 2))) as [number, number, number, number]) : undefined;
      const o = optics;
      const strength = Math.max(clamp(o?.light ?? 1, 0, 3), 1e-4);

      return {
        left: -padX - host.clientLeft,
        top: -padTop - host.clientTop,
        width: w + 2 * padX,
        height: h + padTop + padBottom,
        unit,
        cx: padX + w / 2,
        cy: padTop + h / 2,
        hx: ((w / 2) * k + grow * growX.x) * px,
        hy: hy * py,
        radius,
        corners: each,
        bodyX: 0,
        bevel: (corner === null ? bevel : Math.min(bevel, (radius / unit) * 1.2)) * Math.max(0.05, o?.bevel ?? 1),
        band: corner === null ? undefined : bevel * 0.35 * Math.max(0.05, o?.bendDepth ?? 1),
        shadow: (0.12 * lerp(0.55, 1, pc) * Math.max(0, o?.shadow ?? 1)) / strength,
        shadowSoftness: 34 * lerp(0.6, 1, pc) * Math.max(0.05, o?.shadowSoftness ?? 1),
        shadowOffset: 22 * lerp(0.5, 1, pc) * Math.max(0, o?.shadowOffset ?? 1),
        shadowFlush: o?.shadowFlush,
        strength,
        tune: o && {
          rim: o.rim,
          rimWidth: o.rimWidth,
          fresnel: o.fresnel,
          inner: o.inner,
          reflection: o.reflection,
          caustic: o.caustic,
          mirror: o.mirror,
          bendCurve: o.bendCurve,
          bendDepth: o.bendDepth,
          saturation: o.saturation,
          frostEdge: o.frostEdge,
        },
        color: mixRgb(color[0], color[1], colorT),
        border: border ? mixRgb(border[0], border[1], colorT) : undefined,
        borderAlpha: clear ? borderAlpha : undefined,
        borderWidth: clear ? o?.borderWidth : undefined,
        outline: clear && outline ? { ...outline, width: Math.max(0, o?.outlineWidth ?? 1) } : undefined,
        surface,
        edgeClear: 0.2,
        cursorLight: o?.cursorLight ?? true,
        pointerLight: true,
        reflection: !clear ? undefined : {
          height: sh,
          live,
          paint: (around, reachPx) => {
            const r = host.getBoundingClientRect();
            const box = {
              left: r.left + (r.width - w) / 2 - padX,
              top: r.top + (r.height - h) / 2 - padTop,
              width: w + 2 * padX,
              height: h + padTop + padBottom,
            };
            drawAround(around, document.body, box, reachPx, {
              skip: (el) => el === host || el.hasAttribute('data-glass-skip'),
              onStale: dirty,
            });
          },
        },
        refraction: clear
          ? {
              paint: (back) => {
                back.translate(padX, padTop);
                const fill = rgbCss(surface);
                const recoloured = fill !== page.fill;
                page.fill = fill;
                back.fillStyle = fill;
                back.fillRect(-padX, -padTop, w + 2 * padX, h + padTop + padBottom);
                const r = host.getBoundingClientRect();
                const lx = r.left + (r.width - w) / 2;
                const ly = r.top + (r.height - h) / 2;
                const target = back.canvas;
                const key = `${target.width}:${target.height}:${Math.round(lx * 2)}:${Math.round(ly * 2)}:${Math.round(scrollX)}:${Math.round(scrollY)}`;
                const now = performance.now();
                if (!page.ctx) page.ctx = page.canvas.getContext('2d');
                const region = { left: lx - padX, top: ly - padTop, right: lx + w + padX, bottom: ly + h + padBottom };
                const dx = lx - page.lx + scrollX - page.sx;
                const dy = ly - page.ly + scrollY - page.sy;
                const touching = page.pinned.filter((el) => {
                  const b = el.getBoundingClientRect();
                  return b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom;
                });
                const still = scrollX === page.sx && scrollY === page.sy
                  ? touching.every((el) => page.painted.includes(el))
                  : page.rigid && !touching.length && !page.pins.some((b) => b.right > dx - padX && b.left < dx + w + padX && b.bottom > dy - padTop && b.top < dy + h + padBottom);
                const rides = !live && still && page.size === `${target.width}:${target.height}` && Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05;
                const at = back.getTransform();
                const moved = key !== page.key;
                const byScroll = page.scrolled;
                page.scrolled = false;
                if (page.near !== view.near) {
                  page.near = view.near;
                  page.stale = true;
                }
                const aged = now - page.at > (live ? 16 : 160);
                const carried = rides && byScroll;
                const again = !!page.ctx && (page.stale || (moved && !rides) || (aged && !carried) || recoloured);
                clearTimeout(page.timer);
                page.timer = 0;
                if (page.ctx && again) {
                  page.stale = false;
                  page.key = key;
                  page.at = now;
                  page.size = `${target.width}:${target.height}`;
                  page.lx = lx;
                  page.ly = ly;
                  page.sx = scrollX;
                  page.sy = scrollY;
                  if (page.canvas.width !== target.width || page.canvas.height !== target.height) {
                    page.canvas.width = target.width;
                    page.canvas.height = target.height;
                  }
                  const pc2 = page.ctx;
                  pc2.setTransform(1, 0, 0, 1, 0, 0);
                  pc2.clearRect(0, 0, page.canvas.width, page.canvas.height);
                  pc2.setTransform(at.a, at.b, at.c, at.d, at.e, at.f);
                  const found = { pinned: [] as Element[], touched: false, loose: false };
                  drawDom(pc2, document.body, {
                    origin: { left: lx, top: ly },
                    region,
                    pinnedIn: region,
                    skip: (el) => el === host || el.hasAttribute('data-glass-skip') || !!view.near?.includes(el),
                    onStale: () => {
                      page.stale = true;
                      view.dirty = true;
                      engine.wake();
                    },
                    found,
                  });
                  page.pinned = found.pinned;
                  page.rigid = !found.loose;
                  page.painted = [];
                  page.pins = [];
                  for (const el of found.touched ? found.pinned : []) {
                    const b = el.getBoundingClientRect();
                    if (!(b.width > 0 && b.height > 0 && b.right > region.left && b.left < region.right && b.bottom > region.top && b.top < region.bottom)) continue;
                    page.painted.push(el);
                    page.pins.push({ left: b.left - lx, top: b.top - ly, right: b.right - lx, bottom: b.bottom - ly });
                  }
                }
                back.save();
                back.setTransform(1, 0, 0, 1, 0, 0);
                back.drawImage(page.canvas, 0, 0);
                back.restore();
                if (carried && aged && !again) {
                  whenSettled(
                    (timer) => (page.timer = timer),
                    () => {
                      page.stale = true;
                      view.repaint = true;
                      engine.wake();
                    },
                  );
                }
                const read = `${target.width}:${target.height}`;
                const shifted = read !== page.read;
                page.read = read;
                return again || recoloured || shifted;
              },
              refract: lerp(44, 37, pc) * Math.max(0, o?.refraction ?? 1),
              magnify: Math.max(0, o?.magnify ?? 0),
              dispersion: Math.max(0, o?.dispersion ?? 0.12),
              blurCenter: Math.max(0, o?.clearBlur ?? 0.35),
              blurEdge: Math.max(0, o?.clearBlurEdge ?? 2.2),
              frost: clamp(darkGlass ? (o?.dark?.tint ?? tint) : tint),
              blur,
              blurMix: o?.frostMix,
              radial: o?.bendMode === 'radial' ? 0.065 * Math.max(0, o?.refraction ?? 1) : undefined,
            }
          : undefined,
        screenX: rect.left + rect.width / 2,
        screenY: rect.top + rect.height / 2,
        scale: rect.width / Math.max(w * px, 1e-3),
      };
    },
    drawn: () => {
      if (ready) return;
      ready = true;
      host.dataset.glassReady = '';
    },
    lost: () => {
      delete host.dataset.glassReady;
      view.grow = 1;
    },
  };

  const isDisabled = () => host.matches(":disabled, [aria-disabled='true']");
  const dirty = () => {
    view.dirty = true;
    engine.wake();
  };

  const onDown = () => {
    if (!swell || isDisabled()) return;
    pressed = true;
    engine.wake();
  };
  const onUp = () => {
    pressed = false;
    engine.wake();
  };
  const onEnter = (e: PointerEvent) => {
    if (!swell || e.pointerType !== 'mouse' || isDisabled()) return;
    hovered = true;
    dirty();
  };
  const onLeave = () => {
    pressed = false;
    hovered = false;
    dirty();
  };

  host.addEventListener('pointerdown', onDown);
  host.addEventListener('pointerup', onUp);
  host.addEventListener('pointercancel', onUp);
  host.addEventListener('pointerenter', onEnter);
  host.addEventListener('pointerleave', onLeave);

  const io = new IntersectionObserver(([entry]) => {
    view.visible = !!entry?.isIntersecting;
    dirty();
  });
  io.observe(host);

  const ro = new ResizeObserver(dirty);
  ro.observe(host);

  const mo = new MutationObserver(dirty);
  mo.observe(host, {
    attributes: true,
    attributeFilter: ['class', 'disabled', 'aria-pressed', 'aria-checked', 'aria-selected', 'aria-expanded', 'open'],
  });

  let scrollSettleTimer = 0;
  const onScroll = () => {
    if (!view.visible) return;
    page.scrolled = true;
    window.clearTimeout(scrollSettleTimer);
    scrollSettleTimer = window.setTimeout(() => {
      scrollSettleTimer = 0;
      if (!view.visible) return;
      page.stale = true;
      view.repaint = true;
      engine.wake();
    }, 220);
  };
  if (clear) window.addEventListener('scroll', onScroll, { passive: true, capture: true });

  engine.add(view);

  return () => {
    engine.remove(view);
    clearTimeout(page.timer);
    window.clearTimeout(scrollSettleTimer);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    canvas.remove();
    io.disconnect();
    ro.disconnect();
    mo.disconnect();
    if (clear) window.removeEventListener('scroll', onScroll, { capture: true });
    host.removeEventListener('pointerdown', onDown);
    host.removeEventListener('pointerup', onUp);
    host.removeEventListener('pointercancel', onUp);
    host.removeEventListener('pointerenter', onEnter);
    host.removeEventListener('pointerleave', onLeave);
    delete host.dataset.glassReady;
    delete host.dataset.glassTone;
    host.removeAttribute('data-glass-host');
    host.removeAttribute('data-glass-card');
  };
}
