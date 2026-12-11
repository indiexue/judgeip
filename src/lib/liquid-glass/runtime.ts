/**
 * JudgeIP Liquid Glass Runtime Orchestrator
 *
 * Mounts verbatim `bilalgursen/liquid-glass` WebGL2 refractive glass lenses & cards onto
 * JudgeIP's UI controls and panels whenever `<html data-theme="liquidglass">` is active,
 * triggers `sweepPage()` on theme entry, observes dynamic DOM & SPA swaps, and cleanly tears
 * everything down with zero overhead when switching back to Light or Dark mode.
 */
import { BUTTON_CLEAR_OPTICS, mountGlassLayer, removeGlassCoreStyles, type MountGlassLayerOptions } from './dom-layer';
import { mountGlassLens } from './dom-lens';
import { sweepFrom, sweepPage } from './glass-sweep';

const AMBIENT_ID = 'judgeip-lg-ambient';

let enabled = false;
let sweepController: AbortController | null = null;
let domObserver: MutationObserver | null = null;
let scanTimer = 0;
const cleanups = new Map<HTMLElement, () => void>();

/**
 * Component mapping from JudgeIP elements to Liquid Glass kit equivalents:
 * - GlassTabs / GlassLens (travel): navbar nav, theme switcher, section jump bar, subpage filter tabs
 * - GlassButton tinted (press): primary accent CTAs (WebGL2 spring swell, pull-stretch & specular light)
 * - GlassButton clear (press): key toolbar actions (WebGL2 optical refraction, scroll-idle refresh)
 * - Large structural cards (Hero, Panels, Rows, Tables, Navbar, Footer): native GPU-composited
 *   Liquid Glass frosted CSS surfaces so vertical scrolling stays locked at 60/120fps with zero drawDom jank.
 */
const MAX_BUTTON_LAYERS = 10;

const TINTED_BUTTON_SELECTORS = [
  '.secnav__submit',
  '.query__submit',
  '.probe__run:not(.probe__run--ghost)',
  '.foot-act.is-accent',
  '.btn--primary',
  '.shield-btn',
  '.contact-card__btn--primary',
  '.asn-cta__btn',
  '.radar-toggle.is-active',
];

const CLEAR_BUTTON_SELECTORS = [
  '.radar-toggle:not(.is-active)',
  '.cmdk-trigger',
  '.lang-switch',
];

const LENS_CONTAINERS: Array<{ selector: string; itemSelector: string; activeSelector: string }> = [
  { selector: '[data-theme-switcher]', itemSelector: '[data-theme-opt]', activeSelector: '[data-theme-opt][aria-checked="true"]' },
  { selector: '#site-nav', itemSelector: '.nav__item', activeSelector: '.nav__item.is-active' },
  { selector: '.secnav__links', itemSelector: '.secnav__link', activeSelector: '.secnav__link[data-lg-active="true"], .secnav__link.is-active' },
  { selector: '.tools-filter__categories', itemSelector: 'button', activeSelector: 'button[aria-pressed="true"]' },
  { selector: '.tabs', itemSelector: 'a, button', activeSelector: '.is-active, [aria-selected="true"]' },
  { selector: '.guides-tabs', itemSelector: '.guides-tab', activeSelector: '.guides-tab.is-active' },
  { selector: '.asndir__tabs', itemSelector: '.asndir__tab', activeSelector: '.asndir__tab.is-active' },
];

function bindSecnavSelection(root: HTMLElement): () => void {
  const setActive = (target: HTMLElement | null) => {
    const links = root.querySelectorAll<HTMLElement>('.secnav__link');
    links.forEach((link) => {
      if (link === target) link.setAttribute('data-lg-active', 'true');
      else link.removeAttribute('data-lg-active');
    });
  };

  const pickByHashOrFirst = () => {
    const hash = window.location.hash;
    if (hash) {
      const byHash = Array.from(root.querySelectorAll<HTMLElement>('.secnav__link')).find(
        (el) => !el.hidden && el.getAttribute('href') === hash,
      );
      if (byHash) {
        setActive(byHash);
        return;
      }
    }
    const existing = root.querySelector<HTMLElement>('.secnav__link[data-lg-active="true"]:not([hidden])');
    if (existing) return;
    const first = root.querySelector<HTMLElement>('.secnav__link:not([hidden])');
    if (first) setActive(first);
  };

  const onClick = (e: Event) => {
    const link = (e.target as Element | null)?.closest?.<HTMLElement>('.secnav__link');
    if (!link || !root.contains(link) || link.hidden) return;
    setActive(link);
  };

  const onHashChange = () => {
    const hash = window.location.hash;
    if (!hash) return;
    const match = Array.from(root.querySelectorAll<HTMLElement>('.secnav__link')).find(
      (el) => !el.hidden && el.getAttribute('href') === hash,
    );
    if (match) setActive(match);
  };

  pickByHashOrFirst();
  root.addEventListener('click', onClick);
  window.addEventListener('hashchange', onHashChange);

  return () => {
    root.removeEventListener('click', onClick);
    window.removeEventListener('hashchange', onHashChange);
    root.querySelectorAll<HTMLElement>('.secnav__link[data-lg-active]').forEach((el) => {
      el.removeAttribute('data-lg-active');
    });
  };
}

function ensureAmbientBackdrop(): void {
  if (document.getElementById(AMBIENT_ID)) return;
  const el = document.createElement('div');
  el.id = AMBIENT_ID;
  el.className = 'lg-ambient';
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('data-glass-skip', '');
  document.body.insertBefore(el, document.body.firstChild);
}

function removeAmbientBackdrop(): void {
  const el = document.getElementById(AMBIENT_ID);
  if (el) el.remove();
}

function mountIfEligible(el: HTMLElement, opts: MountGlassLayerOptions): void {
  if (cleanups.has(el)) return;
  if (!el.isConnected || el.hidden) return;
  const rect = el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) return;
  cleanups.set(el, mountGlassLayer(el, opts));
}

function pruneDetached(): void {
  for (const [el, stop] of cleanups.entries()) {
    if (!el.isConnected || el.hidden) {
      stop();
      cleanups.delete(el);
    }
  }
}

export function scanAndMountLiquidGlass(): void {
  if (!enabled) return;
  pruneDetached();

  // 1. Traveling GlassLens containers (Theme Switcher, Navbar, Section Jump Bar, Subpage Filter Tabs)
  for (const cfg of LENS_CONTAINERS) {
    document.querySelectorAll<HTMLElement>(cfg.selector).forEach((el) => {
      if (cleanups.has(el) || !el.isConnected || el.hidden) return;
      const stopSelection = cfg.selector === '.secnav__links' ? bindSecnavSelection(el) : null;
      const stopLens = mountGlassLens(el, cfg);
      cleanups.set(el, () => {
        stopLens();
        stopSelection?.();
      });
    });
  }

  // 2. Tinted & Clear interactive GlassButtons (capped for low idle & scroll overhead)
  let mountedButtons = 0;
  for (const sel of TINTED_BUTTON_SELECTORS) {
    if (mountedButtons >= MAX_BUTTON_LAYERS) break;
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (mountedButtons >= MAX_BUTTON_LAYERS) return;
      if (cleanups.has(el)) {
        mountedButtons++;
        return;
      }
      mountIfEligible(el, {
        material: 'tinted',
        tint: 0.7,
        swell: true,
        pull: true,
      });
      if (cleanups.has(el)) mountedButtons++;
    });
  }

  for (const sel of CLEAR_BUTTON_SELECTORS) {
    if (mountedButtons >= MAX_BUTTON_LAYERS) break;
    document.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (mountedButtons >= MAX_BUTTON_LAYERS) return;
      if (cleanups.has(el)) {
        mountedButtons++;
        return;
      }
      mountIfEligible(el, {
        material: 'clear',
        tint: 0.56,
        blur: 1.5,
        swell: true,
        pull: true,
        optics: BUTTON_CLEAR_OPTICS,
      });
      if (cleanups.has(el)) mountedButtons++;
    });
  }
}

function scheduleScan(): void {
  if (!enabled) return;
  window.clearTimeout(scanTimer);
  scanTimer = window.setTimeout(scanAndMountLiquidGlass, 180);
}

const onAfterSwap = () => scheduleScan();
const onReport = () => scheduleScan();

export function enableLiquidGlass(opts: { sweep?: boolean; originEl?: HTMLElement | null } = {}): void {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const doSetup = () => {
    if (document.documentElement.getAttribute('data-theme') !== 'liquidglass') return;
    if (enabled) {
      scheduleScan();
      return;
    }
    enabled = true;
    ensureAmbientBackdrop();
    scanAndMountLiquidGlass();

    domObserver = new MutationObserver((records) => {
      for (let i = 0; i < records.length; i++) {
        const added = records[i].addedNodes;
        for (let j = 0; j < added.length; j++) {
          const n = added[j];
          if (n instanceof Element && !n.hasAttribute('data-glass-canvas') && !n.hasAttribute('data-glass-lens-canvas')) {
            scheduleScan();
            return;
          }
        }
      }
    });
    domObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    document.addEventListener('judgeip:after-swap', onAfterSwap);
    window.addEventListener('judgeip:report', onReport);
  };

  if (opts.sweep && !reduced && opts.originEl && !sweepController) {
    try {
      const origin = sweepFrom(opts.originEl, 'top');
      const controller = new AbortController();
      const started = sweepPage({
        ...origin,
        colors: ['#047857', '#10B981', '#D1FAE5', '#F8FAFC'],
        work: Promise.resolve(),
        signal: controller.signal,
        onFinish: () => { sweepController = null; },
        change: () => {
          doSetup();
        },
      });
      if (started) {
        sweepController = controller;
        return;
      }
    } catch {
      // Graceful fallback if WebGL2 sweep cannot initialize
    }
  }
  doSetup();
}

export function disableLiquidGlass(): void {
  sweepController?.abort();
  if (!enabled) return;
  enabled = false;
  window.clearTimeout(scanTimer);
  if (domObserver) {
    domObserver.disconnect();
    domObserver = null;
  }
  document.removeEventListener('judgeip:after-swap', onAfterSwap);
  window.removeEventListener('judgeip:report', onReport);

  for (const stop of cleanups.values()) {
    try {
      stop();
    } catch { /* ignore */ }
  }
  cleanups.clear();
  removeAmbientBackdrop();
  removeGlassCoreStyles();
}
