import type { ThemeConfig, ThemeFont, ThemeRadius } from './theme.types.js';

/** [control radius, card radius] per theme radius choice. */
const RADII: Record<ThemeRadius, [string, string]> = {
  none: ['0px', '0px'],
  small: ['0.375rem', '0.5rem'],
  medium: ['0.625rem', '1rem'],
  large: ['0.875rem', '1.25rem'],
  extra: ['1.25rem', '1.75rem'],
};

export const HEADING_SCALE = { compact: 0.9, balanced: 1, large: 1.15 } as const;

const fontStack = (font: ThemeFont) => {
  const serif = font === 'Lora' || font === 'Playfair Display';
  // Emoji font right after the text font: consistent colour emoji (incl. flags) on every OS.
  return `'${font}', 'Noto Color Emoji', ${serif ? "ui-serif, Georgia, serif" : "ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif"}`;
};

/** WCAG relative luminance of a #rrggbb colour. */
export const luminance = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio between two colours (1–21). */
export const contrastRatio = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

/**
 * CSS custom properties for a theme. Includes the legacy aliases so the map
 * also works when applied to a nested element (the editor's live preview),
 * where :root-level aliases would not pick up the overrides.
 */
export const themeToVars = (t: ThemeConfig): Record<string, string> => {
  const [ui, card] = RADII[t.appearance.radius];
  const light = luminance(t.colors.background) > 0.5;
  return {
    '--color-primary': t.colors.primary,
    '--color-primary-fg': luminance(t.colors.primary) > 0.45 ? '#0b0d12' : '#ffffff',
    '--color-secondary': t.colors.secondary,
    '--color-accent': t.colors.accent,
    '--color-background': t.colors.background,
    '--color-surface': t.colors.surface,
    '--color-surface-2': `color-mix(in oklab, ${t.colors.surface} 88%, ${t.colors.text})`,
    '--color-header': t.colors.header,
    '--color-footer': t.colors.footer,
    '--color-ink': t.colors.text,
    '--color-white': t.colors.text,
    '--color-muted': t.colors.mutedText,
    '--color-line': `color-mix(in oklab, ${t.colors.text} ${light ? 14 : 9}%, transparent)`,
    '--color-button': t.colors.buttonBackground,
    '--color-button-fg': t.colors.buttonText,
    '--color-accent-blue': t.colors.primary,
    '--color-accent-pink': t.colors.secondary,
    '--color-accent-purple': t.colors.accent,
    '--color-sky-300': `color-mix(in oklab, ${t.colors.primary} 55%, white)`,
    '--color-sky-400': `color-mix(in oklab, ${t.colors.primary} 80%, white)`,
    '--color-sky-500': t.colors.primary,
    '--font-body': fontStack(t.typography.bodyFont),
    '--font-sans': fontStack(t.typography.bodyFont),
    '--font-heading': fontStack(t.typography.headingFont),
    '--font-display': fontStack(t.typography.headingFont),
    '--font-weight-heading': String(t.typography.headingWeight),
    '--theme-heading-scale': String(HEADING_SCALE[t.typography.headingScale]),
    '--radius-ui': ui,
    '--radius-card': card,
    '--radius-button': t.appearance.buttonStyle === 'pill' ? '9999px' : ui,
    'color-scheme': light ? 'light' : 'dark',
  };
};

const loadedFonts = new Set<string>(['Inter']);

/** Load whitelisted Google Fonts on demand (one <link> per family). */
export const loadFonts = (fonts: ThemeFont[]) => {
  for (const font of new Set(fonts)) {
    if (loadedFonts.has(font)) continue;
    loadedFonts.add(font);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font).replace(/%20/g, '+')}:wght@400;500;600;700;800&display=swap`;
    document.head.appendChild(link);
  }
};

const setFavicon = (href: string) => {
  const link = document.getElementById('app-favicon') as HTMLLinkElement | null;
  if (link) {
    link.href = href || '/icon.svg';
    link.type = !href || href.startsWith('data:image/svg') ? 'image/svg+xml' : '';
  }
};

/** Apply a published theme to the whole document. */
export const applyThemeToDocument = (t: ThemeConfig) => {
  const root = document.documentElement;
  for (const [k, v] of Object.entries(themeToVars(t))) root.style.setProperty(k, v);
  root.style.setProperty('--theme-base-size', `${(t.typography.baseSize / 16) * 100}%`);
  loadFonts([t.typography.bodyFont, t.typography.headingFont]);
  setFavicon(t.brand.favicon);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.colors.header);
};
