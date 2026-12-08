import { Faces, Measure, fit } from '../picture/canvas';
import { Palette, arcs } from './art';
import { FingerprintFigures } from './figures';
import { GENOME_LABELS, contributorsCaption, languagesCaption, weeksCaption } from './messages';
import { Font, Shape } from './scene';

/** A box on a picture, in pixels. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** `font` as a canvas sets it, to measure text in. */
export function fontString(font: Font): string {
  return `${font.weight} ${font.size}px ${font.family}`;
}

/**
 * The genome of `figures` (FR-FING-04) in `box`: its languages, its last 52 weeks of commits and
 * its contributors, each a row with its label, what it says in words, and a bar, so that no
 * meaning is in color alone (NFR-UX-05). Its contributors are named by no one's login.
 */
export function genome(
  figures: FingerprintFigures,
  palette: Palette,
  faces: Faces,
  measure: Measure,
  box: Box,
): Shape[] {
  const { colors } = palette;
  const row = box.height / 3;
  const size = Math.max(1, row * 0.26);
  const label: Font = { family: faces.ui, size, weight: 600 };
  const caption: Font = { family: faces.ui, size, weight: 400 };
  const bar = row * 0.34;
  const space = size * 0.25;
  const shapes: Shape[] = [];

  const rows: { label: string; caption: string; draw: (top: number) => void }[] = [
    {
      label: GENOME_LABELS.languages,
      caption: languagesCaption(figures),
      draw: (top) => {
        let x = box.x;
        const known = figures.languages !== undefined && figures.languages.total > 0;
        for (const { share, color } of known ? arcs(figures, palette) : []) {
          const width = box.width * share;
          shapes.push({
            kind: 'rect',
            x,
            y: top,
            width: Math.max(0, width - space * 0.5),
            height: bar,
            fill: color,
          });
          x += width;
        }
        if (!known) {
          shapes.push({
            kind: 'rect',
            x,
            y: top + bar / 2,
            width: box.width,
            height: 1,
            fill: colors.border,
          });
        }
      },
    },
    {
      label: GENOME_LABELS.weeks,
      caption: weeksCaption(figures),
      draw: (top) => {
        const weeks = figures.weeks ?? [];
        const most = Math.max(0, ...weeks.map((week) => week.commits));
        const slot = box.width / Math.max(1, weeks.length);
        weeks.forEach((week, index) => {
          const height =
            most > 0 && week.commits > 0 ? Math.max(1, (bar * week.commits) / most) : 1;
          shapes.push({
            kind: 'rect',
            x: box.x + slot * index + slot * 0.15,
            y: top + bar - height,
            width: slot * 0.7,
            height,
            fill: week.commits > 0 ? colors.accent : colors.border,
          });
        });
        if (weeks.length === 0) {
          shapes.push({
            kind: 'rect',
            x: box.x,
            y: top + bar / 2,
            width: box.width,
            height: 1,
            fill: colors.border,
          });
        }
      },
    },
    {
      label: GENOME_LABELS.contributors,
      caption: contributorsCaption(figures),
      draw: (top) => {
        const commits = (figures.contributorCommits ?? []).filter((made) => made > 0);
        const all = commits.reduce((sum, made) => sum + made, 0);
        let x = box.x;
        commits.forEach((made, index) => {
          const width = (box.width * made) / all;
          shapes.push({
            kind: 'rect',
            x,
            y: top,
            width: Math.max(0, width - space * 0.5),
            height: bar,
            fill: index % 2 === 0 ? colors.muted : colors.border,
          });
          x += width;
        });
        if (commits.length === 0) {
          shapes.push({
            kind: 'rect',
            x: box.x,
            y: top + bar / 2,
            width: box.width,
            height: 1,
            fill: colors.border,
          });
        }
      },
    },
  ];

  rows.forEach(({ label: text, caption: said, draw }, index) => {
    const top = box.y + row * index;
    const baseline = top + size;
    const named = fit(text, box.width * 0.4, (part) => measure(part, fontString(label)));
    const room = box.width - measure(named, fontString(label)) - size;
    shapes.push({
      kind: 'text',
      x: box.x,
      y: baseline,
      text: named,
      font: label,
      fill: colors.fg,
      align: 'start',
    });
    shapes.push({
      kind: 'text',
      x: box.x + box.width,
      y: baseline,
      text: fit(said, Math.max(0, room), (part) => measure(part, fontString(caption))),
      font: caption,
      fill: colors.muted,
      align: 'end',
    });
    draw(baseline + size * 0.45);
  });
  return shapes;
}
