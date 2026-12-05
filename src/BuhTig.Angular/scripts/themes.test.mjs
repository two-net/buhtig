// Tests that the themes of cards and badges, which the server keeps in src/BuhTig/themes/
// (FR-SHARE-12), are those that the Share dialog offers, and that the light and dark ones are
// the UI's own colors, in src/styles.css: npm run test:scripts
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

const here = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(here(path), 'utf8');
const THEMES = '../BuhTig/themes/';

/** The colors that a theme's file sets, as `key = "#rrggbb"`, by key, without the `#`. */
function theme(name) {
  const file = read(`${THEMES}${name}.toml`);
  return Object.fromEntries(
    [...file.matchAll(/^(\w+)\s*=\s*"#([0-9a-f]{6})"/gm)].map(([, key, hex]) => [key, hex]),
  );
}

/** The custom properties that the CSS `block` sets to a color, by name, without the `#`. */
function colors(block) {
  return Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*#([0-9a-f]{6})\b/gi)].map(([, name, hex]) => [
      name,
      hex.toLowerCase(),
    ]),
  );
}

/** What is between the braces after the first `start` in `css`, with the blocks within. */
function block(css, start) {
  const open = css.indexOf('{', css.indexOf(start));
  let depth = 0;
  for (let at = open; at < css.length; at++) {
    if (css[at] === '{') depth++;
    if (css[at] === '}' && --depth === 0) return css.slice(open + 1, at);
  }
  throw new Error(`No block after ${start}`);
}

const files = readdirSync(here(THEMES))
  .filter((file) => file.endsWith('.toml'))
  .map((file) => file.slice(0, -'.toml'.length))
  .sort();

const source = read('src/app/dashboard/card-theme.ts');

test('the Share dialog offers each theme that the server has, light and dark', () => {
  const styles = source
    .match(/export const STYLES[^=]*=\s*\[([^\]]*)\]/)[1]
    .match(/'([a-z]+)'/g)
    .map((style) => style.slice(1, -1));
  assert.deepEqual(styles[0], 'default');
  const named = styles.flatMap((style) =>
    style === 'default' ? ['light', 'dark'] : [style, `${style}-dark`],
  );
  assert.deepEqual([...named].sort(), files);
});

test('the light and dark themes are the UI’s colors', () => {
  const css = read('src/styles.css');
  const light = colors(block(css, ':root'));
  const dark = { ...light, ...colors(block(css, '(prefers-color-scheme: dark)')) };
  const keys = {
    bg: 'bg',
    fg: 'fg',
    muted: 'fg-muted',
    border: 'border',
    accent: 'fg-accent',
    series: 's1',
  };
  for (const [name, ui] of Object.entries({ light, dark })) {
    const file = theme(name);
    for (const [key, property] of Object.entries(keys)) {
      assert.equal(file[key], ui[property], `${name}.toml: ${key} is not --${property}`);
    }
  }
});

test('the editor starts from the light and dark themes’ colors', () => {
  for (const mode of ['light', 'dark']) {
    const seed = source.match(
      new RegExp(`${mode}: \\{ bg: '(\\w+)', fg: '(\\w+)', accent: '(\\w+)' \\}`),
    );
    assert.ok(seed, `card-theme.ts has no seed for ${mode}`);
    const file = theme(mode);
    assert.deepEqual(seed.slice(1), [file.bg, file.fg, file.accent], mode);
  }
});
