/**
 * 中英文切换的最小实现：中文是默认语言、没有前缀；英文页一律挂在 /en 下。
 * src/middleware.ts 剥掉 /en 前缀后改写到同一个页面，并把语言写进 Astro.locals.lang，
 * 页面与布局通过 getLang() 读取，再按语言选文案或选 snippets/en/ 下的英文版片段。
 */
export type Lang = 'zh' | 'en';

export const EN_PREFIX = '/en';
export type SiteLang = Lang | 'ja' | 'ko';
export const languageTags = { zh: 'zh-CN', en: 'en', ja: 'ja', ko: 'ko' } as const;
export const languageNames = { zh: '中文', en: 'English', ja: '日本語', ko: '한국어' } as const;

export function getSiteLang(locals: App.Locals | undefined): SiteLang {
  return locals?.lang ?? 'zh';
}

export function getLang(locals: App.Locals | undefined): Lang {
  return getSiteLang(locals) === 'zh' ? 'zh' : 'en';
}

/** 站内路径加上当前语言的前缀：localePath('/ai', 'en') → '/en/ai'，localePath('/', 'en') → '/en' */
export function localePath(path: string, lang: SiteLang): string {
  if (lang === 'zh') return path;
  if (path === '/' || path === '') return `/${lang}`;
  return `/${lang}` + (path.startsWith('/') ? path : `/${path}`);
}

/** 按语言二选一，给页面里零散的短文案用 */
export function pick<T>(lang: Lang, zh: T, en: T): T {
  return lang === 'en' ? en : zh;
}

/** /en/xxx → { lang: 'en', path: '/xxx' }；其余原样返回中文 */
export function splitLocale(pathname: string): { lang: SiteLang; path: string } {
  const locale = /^\/(en|ja|ko)(?=\/|$)/.exec(pathname)?.[1] as Exclude<SiteLang, 'zh'> | undefined;
  if (locale) return { lang: locale, path: pathname.slice(locale.length + 1) || '/' };
  return { lang: 'zh', path: pathname };
}
