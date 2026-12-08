// WCAG contrast check for the colour tokens in src/index.css.
//
//   node scripts/check-contrast.mjs
//
// Reads the light ramp (:root, the default) and the dark ramp
// (:root[data-theme='dark']) straight from the stylesheet, so the numbers can
// never drift from what ships. Prints both themes side by side and exits 1 if
// any pair falls under its floor.
//
// brand.md says "check those badges again before darkening or lightening the
// ramp". This is that check.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const css = readFileSync(fileURLToPath(new URL('../src/index.css', import.meta.url)), 'utf8');

function readTokens(selector) {
  const at = css.indexOf(selector + ' {');
  if (at === -1) throw new Error(`No "${selector}" block in src/index.css`);
  const block = css.slice(at, css.indexOf('}', at));
  const tokens = {};
  for (const m of block.matchAll(/--([\w-]+):\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/g)) {
    tokens[m[1]] = hslToRgb(+m[2], +m[3] / 100, +m[4] / 100);
  }
  return tokens;
}

// HSL to sRGB, each channel 0..1.
function hslToRgb(h, s, l) {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] :
    h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return [r + m, g + m, b + m];
}

// Paint `top` at `alpha` over `bottom`, the way a browser composites.
const over = (top, alpha, bottom) => top.map((v, i) => v * alpha + bottom[i] * (1 - alpha));

function luminance(rgb) {
  const [r, g, b] = rgb.map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// Each check: [label, floor, t => [foreground, background]].
// Floor 4.5 is WCAG AA for text. Floor 3 is AA for non-text (1.4.11).
// Floor 0 is reported for comparison only: card and border edges have no
// formal minimum, but they are what stops a layout reading as one slab.
const card = t => t['surface-raised'];
// Score badges and tags are opaque: their tint is mixed into Surface dim with
// color-mix() in src/index.css (.score-*, .tint-*), not laid see-through over
// what is behind them. So one ratio holds on the page, on a card and on a
// hovered row, and there is one check per colour.
const mixed = (name, share) => t => [t[name], over(t[name], share, t['surface-dim'])];
const checks = [
  ['Body text on page', 4.5, t => [t.fg, t.bg]],
  ['Body text on card', 4.5, t => [t.fg, card(t)]],
  ['Muted text on page', 4.5, t => [t['fg-muted'], t.bg]],
  ['Muted text on card', 4.5, t => [t['fg-muted'], card(t)]],
  ['Muted text on header', 4.5, t => [t['fg-muted'], over(t['surface-dim'], 0.85, t.bg)]],
  ['Muted text on section band', 4.5, t => [t['fg-muted'], over(t['surface-dim'], 0.4, t.bg)]],
  ['Muted text on grey chip', 4.5, t => [t['fg-muted'], over(t.fg, 0.06, card(t))]],
  ['Link text on page', 4.5, t => [t.accent, t.bg]],
  ['Link text on card', 4.5, t => [t.accent, card(t)]],
  ['Link text on source chip', 4.5, t => [t.accent, t.surface]],
  ['Primary button text', 4.5, t => [t['surface-dim'], t.accent]],
  ['Primary button text, hover', 4.5, t => [t['surface-dim'], t['accent-hover']]],
  ['Active filter chip text', 4.5, t => [t['surface-dim'], t.fg]],
  // .score-good / .score-warning / .score-danger, mixed at 12%.
  ['Score badge, good', 4.5, mixed('good', 0.12)],
  ['Score badge, warning', 4.5, mixed('warning', 0.12)],
  ['Score badge, danger', 4.5, mixed('danger', 0.12)],
  // .tint-* with its own text colour, mixed at 10%: Critical, Priority, high,
  // the Checker status tags and the teal tags.
  ['Word tag, good', 4.5, mixed('good', 0.1)],
  ['Word tag, warning', 4.5, mixed('warning', 0.1)],
  ['Word tag, danger', 4.5, mixed('danger', 0.1)],
  ['Word tag, teal', 4.5, mixed('accent', 0.1)],
  // .tint-own, mixed at 8.24%: the Compliance Checker framework tags.
  ['Framework tag, GDPR', 4.5, mixed('accent', 0.0824)],
  ['Framework tag, UK GDPR', 4.5, mixed('fw-ukgdpr', 0.0824)],
  ['Framework tag, HIPAA', 4.5, mixed('fw-hipaa', 0.0824)],
  ['Framework tag, EU AI Act', 4.5, mixed('fw-euaiact', 0.0824)],
  // Score colours as plain text on a card: the Checker percentages.
  ['Score text on card, good', 4.5, t => [t.good, card(t)]],
  ['Score text on card, warning', 4.5, t => [t.warning, card(t)]],
  ['Score text on card, danger', 4.5, t => [t.danger, card(t)]],
  ['Solid score pill text, good', 4.5, t => [t['surface-dim'], t.good]],
  ['Solid score pill text, warning', 4.5, t => [t['surface-dim'], t.warning]],
  ['Solid score pill text, danger', 4.5, t => [t['surface-dim'], t.danger]],
  ['Focus ring against page', 3, t => [t.accent, t.bg]],
  ['Score bar good against card', 3, t => [t.good, card(t)]],
  ['Score bar warning against card', 3, t => [t.warning, card(t)]],
  ['Score bar danger against card', 3, t => [t.danger, card(t)]],
  ['Redaction bar against page', 3, t => [over(t.fg, 0.92, t.bg), t.bg]],
  ['Card against page (tone only)', 0, t => [card(t), t.bg]],
  ['Border against page', 0, t => [t.border, t.bg]],
  ['Border against card', 0, t => [t.border, card(t)]],
  ['Strong border against page', 0, t => [t['border-strong'], t.bg]],
  ['Strong border against card', 0, t => [t['border-strong'], card(t)]],
  ['Meter track against card', 0, t => [t['meter-track'], card(t)]],
];

const themes = { light: readTokens(':root'), dark: readTokens(":root[data-theme='dark']") };
const fmt = n => n.toFixed(2).padStart(5) + ':1';
let failures = 0;

console.log('Check'.padEnd(34) + 'Floor   Light     Dark');
for (const [label, floor, pair] of checks) {
  const cells = Object.values(themes).map(t => {
    const ratio = contrast(...pair(t));
    const failed = ratio < floor;
    if (failed) failures++;
    return fmt(ratio) + (failed ? ' FAIL' : '     ');
  });
  console.log(label.padEnd(34) + (floor ? String(floor).padEnd(8) : 'none    ') + cells.join(' '));
}

console.log(failures ? `\n${failures} pair(s) under the floor.` : '\nEvery pair clears its floor in both themes.');
process.exit(failures ? 1 : 0);
