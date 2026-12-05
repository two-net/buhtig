import {
  LEAST_CONTRAST,
  SEEDS,
  STYLES,
  color,
  colorQuery,
  contrast,
  illegible,
  isColor,
  themeName,
} from './card-theme';

describe('card themes (FR-SHARE-12, FR-SHARE-13)', () => {
  it("names each style's light and dark themes as the server does", () => {
    expect(
      STYLES.flatMap((style) => [themeName(style, 'light'), themeName(style, 'dark')]),
    ).toEqual([
      'light',
      'dark',
      'contrast',
      'contrast-dark',
      'muted',
      'muted-dark',
      'glass',
      'glass-dark',
    ]);
  });

  it('takes colors as six hexadecimal digits, and writes them lowercase, without a #', () => {
    expect(color('0d1117')).toBe('0d1117');
    expect(color(' #0D1117 ')).toBe('0d1117');
    for (const text of ['', '#', 'fff', '0d11177', 'zzzzzz', '0d 117', 'red']) {
      expect(color(text)).toBeUndefined();
    }
    expect(isColor('0d1117')).toBe(true);
    expect(isColor('0D1117')).toBe(false);
    expect(isColor('#0d1117')).toBe(false);
    expect(isColor(0xd1117)).toBe(false);
  });

  it('reckons contrast as WCAG does', () => {
    expect(contrast('000000', 'ffffff')).toBeCloseTo(21, 9);
    expect(contrast('ffffff', '000000')).toBe(contrast('000000', 'ffffff'));
    expect(contrast('ffffff', 'ffffff')).toBe(1);
    // The grays either side of 4.5:1 on white.
    expect(contrast('767676', 'ffffff')).toBeGreaterThanOrEqual(LEAST_CONTRAST);
    expect(contrast('777777', 'ffffff')).toBeLessThan(LEAST_CONTRAST);
  });

  it('tells which color the server would refuse: the text, or else the accent', () => {
    expect(illegible({ bg: '0d1117', fg: 'e6edf3', accent: '2f81f7' })).toBeUndefined();
    const text = illegible({ bg: 'ffffff', fg: '777777', accent: '000000' });
    expect(text?.part).toBe('fg');
    expect(text?.contrast).toBeCloseTo(4.48, 2);
    expect(illegible({ bg: 'ffffff', fg: '000000', accent: 'ffd60a' })?.part).toBe('accent');
    expect(illegible({ bg: 'ffffff', fg: 'ffffff', accent: 'ffffff' })?.part).toBe('fg');
  });

  it('starts from the light and the dark themes, which are legible', () => {
    expect(illegible(SEEDS.light)).toBeUndefined();
    expect(illegible(SEEDS.dark)).toBeUndefined();
  });

  it('asks for colors in a URL as the server takes them', () => {
    expect(colorQuery({ bg: '0d1117', fg: 'e6edf3', accent: '2f81f7' })).toBe(
      'bg=0d1117&fg=e6edf3&accent=2f81f7',
    );
  });
});
