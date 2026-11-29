import { z } from 'zod';

/**
 * Reseller website theme. Every value is validated against a closed set or a
 * strict format so a theme can never inject CSS, scripts or remote resources
 * other than the whitelisted fonts and the reseller's own images.
 */

export const THEME_FONTS = [
  'Inter', 'Manrope', 'Plus Jakarta Sans', 'DM Sans', 'Poppins', 'Outfit',
  'Nunito Sans', 'Source Sans 3', 'Work Sans', 'Lora', 'Playfair Display',
] as const;

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a 6-digit hex colour like #3b82f6');
const text = (max: number) => z.string().trim().max(max);

const DATA_URL = /^data:image\/(png|jpeg|webp|gif|svg\+xml|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/;
const HTTPS_URL = /^https:\/\/[^\s"'<>()]+$/;

/** An uploaded image (data URL) or an https URL. Empty string = none. */
const image = (maxBytes: number) =>
  z.string()
    .max(Math.ceil(maxBytes * 1.37) + 64, `Image must be smaller than ${Math.round(maxBytes / 1024)} KB`)
    .refine((v) => v === '' || DATA_URL.test(v) || HTTPS_URL.test(v), 'Upload a PNG, JPG, WEBP, GIF, SVG or ICO image');

export const themeSchema = z.object({
  brand: z.object({
    siteName: text(60),
    tagline: text(120),
    logo: image(300 * 1024),
    favicon: image(100 * 1024),
  }),
  colors: z.object({
    primary: hex,
    secondary: hex,
    accent: hex,
    background: hex,
    surface: hex,
    text: hex,
    mutedText: hex,
    buttonBackground: hex,
    buttonText: hex,
    header: hex,
    footer: hex,
  }),
  typography: z.object({
    bodyFont: z.enum(THEME_FONTS),
    headingFont: z.enum(THEME_FONTS),
    baseSize: z.number().int().min(14).max(18),
    headingWeight: z.union([z.literal(500), z.literal(600), z.literal(700), z.literal(800)]),
    headingScale: z.enum(['compact', 'balanced', 'large']),
  }),
  appearance: z.object({
    radius: z.enum(['none', 'small', 'medium', 'large', 'extra']),
    buttonStyle: z.enum(['solid', 'outline', 'pill']),
    headerStyle: z.enum(['solid', 'transparent', 'bordered']),
    navStyle: z.enum(['pills', 'underline', 'minimal']),
    footerStyle: z.enum(['simple', 'columns', 'minimal']),
    cardStyle: z.enum(['elevated', 'bordered', 'flat']),
    categoryLayout: z.enum(['grid', 'list', 'carousel']),
    pageBackground: z.enum(['plain', 'gradient', 'glow']),
  }),
  hero: z.object({
    enabled: z.boolean(),
    title: text(90),
    subtitle: text(200),
    ctaLabel: text(30),
    image: image(500 * 1024),
  }),
});

export type ThemeConfig = z.infer<typeof themeSchema>;

/** The platform's default theme; every new reseller starts from it. */
export const DEFAULT_THEME: ThemeConfig = {
  brand: { siteName: '', tagline: 'Everything your business needs, in one place', logo: '', favicon: '' },
  colors: {
    primary: '#3b82f6',
    secondary: '#ec4899',
    accent: '#8b5cf6',
    background: '#0b0d12',
    surface: '#141821',
    text: '#f5f7fb',
    mutedText: '#94a3b8',
    buttonBackground: '#2563eb',
    buttonText: '#ffffff',
    header: '#0f1219',
    footer: '#0f1219',
  },
  typography: { bodyFont: 'Inter', headingFont: 'Inter', baseSize: 16, headingWeight: 700, headingScale: 'balanced' },
  appearance: {
    radius: 'medium',
    buttonStyle: 'solid',
    headerStyle: 'bordered',
    navStyle: 'pills',
    footerStyle: 'simple',
    cardStyle: 'bordered',
    categoryLayout: 'grid',
    pageBackground: 'glow',
  },
  hero: {
    enabled: true,
    title: 'Welcome',
    subtitle: 'Sign in to access the services your account includes.',
    ctaLabel: 'Get started',
    image: '',
  },
};

/** Fill gaps in a stored theme (older documents) from the default. */
export const withDefaults = (stored: unknown): ThemeConfig => {
  const s = (stored ?? {}) as Partial<Record<keyof ThemeConfig, object>>;
  const merged = Object.fromEntries(
    (Object.keys(DEFAULT_THEME) as (keyof ThemeConfig)[]).map((k) => [k, { ...DEFAULT_THEME[k], ...(s[k] ?? {}) }]),
  );
  const parsed = themeSchema.safeParse(merged);
  return parsed.success ? parsed.data : DEFAULT_THEME;
};
