/**
 * Built-in stroke font for captcha images.
 *
 * Captcha SVGs used to rely on `<text font-family="monospace">`, which sharp
 * (librsvg) can only rasterise when the OS has fonts installed — on a bare
 * container every character became an empty box. Drawing characters as SVG
 * paths makes rendering identical everywhere, with no font dependency.
 *
 * Each glyph is a path in a 10 × 14 box (x right, y down). Captcha answers are
 * compared case-insensitively, so characters are drawn as capitals.
 */
export const GLYPH_WIDTH = 10;
export const GLYPH_HEIGHT = 14;

export const GLYPHS: Record<string, string> = {
  A: 'M0 14 L5 0 L10 14 M2 8.5 L8 8.5',
  B: 'M0 0 L0 14 L6 14 Q10 14 10 10.5 Q10 7 6 7 L0 7 M0 0 L5.5 0 Q9 0 9 3.5 Q9 7 5.5 7',
  C: 'M10 2 Q8 0 5.5 0 Q0 0 0 7 Q0 14 5.5 14 Q8 14 10 12',
  D: 'M0 0 L0 14 L4 14 Q10 14 10 7 Q10 0 4 0 Z',
  E: 'M10 0 L0 0 L0 14 L10 14 M0 7 L7 7',
  F: 'M10 0 L0 0 L0 14 M0 7 L7 7',
  G: 'M10 2 Q8 0 5.5 0 Q0 0 0 7 Q0 14 5.5 14 Q10 14 10 9 L10 8 L6 8',
  H: 'M0 0 L0 14 M10 0 L10 14 M0 7 L10 7',
  J: 'M7 0 L7 10.5 Q7 14 3.5 14 Q0 14 0 11',
  K: 'M0 0 L0 14 M10 0 L0 8.5 M3 6 L10 14',
  L: 'M0 0 L0 14 L9 14',
  M: 'M0 14 L0 0 L5 8 L10 0 L10 14',
  N: 'M0 14 L0 0 L10 14 L10 0',
  P: 'M0 14 L0 0 L6 0 Q10 0 10 4 Q10 8 6 8 L0 8',
  Q: 'M5 0 Q0 0 0 7 Q0 14 5 14 Q10 14 10 7 Q10 0 5 0 Z M6 10 L10 14',
  R: 'M0 14 L0 0 L6 0 Q10 0 10 4 Q10 8 6 8 L0 8 M5 8 L10 14',
  S: 'M10 2 Q8.5 0 5 0 Q0.5 0 0.5 3.5 Q0.5 7 5 7 Q9.5 7 9.5 10.5 Q9.5 14 5 14 Q1.5 14 0 12',
  T: 'M0 0 L10 0 M5 0 L5 14',
  U: 'M0 0 L0 9.5 Q0 14 5 14 Q10 14 10 9.5 L10 0',
  V: 'M0 0 L5 14 L10 0',
  W: 'M0 0 L2.5 14 L5 5 L7.5 14 L10 0',
  X: 'M0 0 L10 14 M10 0 L0 14',
  Y: 'M0 0 L5 7 L10 0 M5 7 L5 14',
  Z: 'M0 0 L10 0 L0 14 L10 14',
  '2': 'M0.5 3.5 Q0.5 0 5 0 Q9.5 0 9.5 3.8 Q9.5 6.5 6 9 L0 14 L10 14',
  '3': 'M0.5 1.5 Q2 0 5 0 Q9 0 9 3.5 Q9 7 5 7 Q9.8 7 9.8 10.5 Q9.8 14 5 14 Q2 14 0.3 12.3',
  '4': 'M7.5 14 L7.5 0 L0 10 L10 10',
  '5': 'M9 0 L1 0 L0.5 6.3 Q2.5 5.3 5 5.3 Q10 5.3 10 9.7 Q10 14 5 14 Q2 14 0.3 12.3',
  '6': 'M8.8 1 Q7.5 0 5.5 0 Q0.5 0 0.5 8 Q0.5 14 5 14 Q9.8 14 9.8 9.7 Q9.8 5.5 5.2 5.5 Q1.5 5.5 0.5 8.5',
  '7': 'M0 0 L10 0 L4 14',
  '8': 'M5 7 Q1 7 1 3.5 Q1 0 5 0 Q9 0 9 3.5 Q9 7 5 7 Q0 7 0 10.5 Q0 14 5 14 Q10 14 10 10.5 Q10 7 5 7',
  '9': 'M9.5 6 Q8.5 8.5 4.8 8.5 Q0.2 8.5 0.2 4.3 Q0.2 0 5 0 Q9.5 0 9.5 6 Q9.5 14 4.5 14 Q2.5 14 1.2 13',
};

/**
 * SVG for one character centred at (cx, cy), `height` px tall, rotated by
 * `rotate` degrees. Unknown characters render nothing.
 */
export const glyphSvg = (char: string, cx: number, cy: number, height: number, rotate: number, color: string): string => {
  const d = GLYPHS[char.toUpperCase()];
  if (!d) return '';
  const s = height / GLYPH_HEIGHT;
  const tx = cx - (GLYPH_WIDTH * s) / 2;
  const ty = cy - height / 2;
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="${(2.6 / s).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" transform="rotate(${rotate.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)}) translate(${tx.toFixed(1)} ${ty.toFixed(1)}) scale(${s.toFixed(3)})"/>`;
};
