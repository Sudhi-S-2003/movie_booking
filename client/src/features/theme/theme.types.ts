/**
 * Reseller website theme. Mirrors server/src/modules/theme/theme.schema.ts —
 * the server validates every field, the client only renders it.
 */

export const THEME_FONTS = [
  'Inter', 'Manrope', 'Plus Jakarta Sans', 'DM Sans', 'Poppins', 'Outfit',
  'Nunito Sans', 'Source Sans 3', 'Work Sans', 'Lora', 'Playfair Display',
] as const;
export type ThemeFont = (typeof THEME_FONTS)[number];

export type ThemeRadius = 'none' | 'small' | 'medium' | 'large' | 'extra';

export interface ThemeConfig {
  brand: { siteName: string; tagline: string; logo: string; favicon: string };
  colors: {
    primary: string; secondary: string; accent: string;
    background: string; surface: string; text: string; mutedText: string;
    buttonBackground: string; buttonText: string; header: string; footer: string;
  };
  typography: {
    bodyFont: ThemeFont; headingFont: ThemeFont; baseSize: number;
    headingWeight: 500 | 600 | 700 | 800; headingScale: 'compact' | 'balanced' | 'large';
  };
  appearance: {
    radius: ThemeRadius;
    buttonStyle: 'solid' | 'outline' | 'pill';
    headerStyle: 'solid' | 'transparent' | 'bordered';
    navStyle: 'pills' | 'underline' | 'minimal';
    footerStyle: 'simple' | 'columns' | 'minimal';
    cardStyle: 'elevated' | 'bordered' | 'flat';
    categoryLayout: 'grid' | 'list' | 'carousel';
    pageBackground: 'plain' | 'gradient' | 'glow';
  };
  hero: { enabled: boolean; title: string; subtitle: string; ctaLabel: string; image: string };
}

export interface ThemeEditorState {
  ownerId: string;
  draft: ThemeConfig;
  published: ThemeConfig;
  defaults: ThemeConfig;
  fonts: ThemeFont[];
  isPublished: boolean;
  publishedAt: string | null;
  updatedAt: string | null;
  version: number;
  hasUnpublishedChanges: boolean;
}

/** Client copy of the platform default, used before the API answers. */
export const DEFAULT_THEME: ThemeConfig = {
  brand: { siteName: '', tagline: 'Everything your business needs, in one place', logo: '', favicon: '' },
  colors: {
    primary: '#3b82f6', secondary: '#ec4899', accent: '#8b5cf6',
    background: '#0b0d12', surface: '#141821', text: '#f5f7fb', mutedText: '#94a3b8',
    buttonBackground: '#2563eb', buttonText: '#ffffff', header: '#0f1219', footer: '#0f1219',
  },
  typography: { bodyFont: 'Inter', headingFont: 'Inter', baseSize: 16, headingWeight: 700, headingScale: 'balanced' },
  appearance: {
    radius: 'medium', buttonStyle: 'solid', headerStyle: 'bordered', navStyle: 'pills',
    footerStyle: 'simple', cardStyle: 'bordered', categoryLayout: 'grid', pageBackground: 'glow',
  },
  hero: {
    enabled: true, title: 'Welcome',
    subtitle: 'Sign in to access the services your account includes.',
    ctaLabel: 'Get started', image: '',
  },
};
