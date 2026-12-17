import type { Locale } from '@hl/i18n';
import type { Scheme } from './scheme';

/**
 * "Garden" design tokens: the same values as the web app's globals.css (design/dashboard-garden.html),
 * light and a warm forest-charcoal dark. `c` is the six-colour chart palette.
 */
export interface Colors {
  bg: string;
  card: string;
  soft: string;
  ink: string;
  muted: string;
  line: string;
  inc: string;
  exp: string;
  accent: string;
  onAccent: string;
  tintInc: string;
  tintExp: string;
  tintNet: string;
  c: readonly [string, string, string, string, string, string];
}

export const colors: Record<Scheme, Colors> = {
  light: {
    bg: '#e6eed8',
    card: '#f6faec',
    soft: '#d9e5c5',
    ink: '#1f3125',
    muted: '#4c5e47',
    line: '#c9d8b0',
    inc: '#2a7a50',
    exp: '#b0431e',
    accent: '#2f7a52',
    onAccent: '#fffdf4',
    tintInc: '#d9ecc9',
    tintExp: '#fbdcc0',
    tintNet: '#dfe7c4',
    c: ['#3f9a63', '#eaa72a', '#3f9fb4', '#e46a34', '#9863b8', '#d9506f'],
  },
  dark: {
    bg: '#151b16',
    card: '#1e2620',
    soft: '#2a352c',
    ink: '#f0f3e4',
    muted: '#a3b19f',
    line: '#323f35',
    inc: '#82d99f',
    exp: '#f59a6c',
    accent: '#92d6a6',
    onAccent: '#13201a',
    tintInc: '#203826',
    tintExp: '#3c2c1f',
    tintNet: '#2a3a24',
    c: ['#6ec48c', '#f2c25c', '#76bdd0', '#f48b58', '#bb8ed3', '#f0839a'],
  },
};

export type Weight = 'regular' | 'bold' | 'extrabold';

/**
 * Loaded font family (`@expo-google-fonts`): Heebo covers Hebrew and Latin, so Hebrew uses it alone;
 * English uses Nunito, the Garden design's face.
 */
export function fontFamily(locale: Locale, weight: Weight = 'regular'): string {
  const family = locale === 'he' ? 'Heebo' : 'Nunito';
  const suffix = {
    regular: '400Regular',
    bold: '700Bold',
    extrabold: '800ExtraBold',
  }[weight];
  return `${family}_${suffix}`;
}
