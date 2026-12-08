import { ChartTable } from '../chart/table';
import { ListedRepository } from '../dashboard/resources';

export type RoofStyle = 'spire' | 'stepped' | 'twin' | 'garden' | 'dome';

export interface LanguagePalette {
  top: string;
  left: string;
  right: string;
  trim: string;
  badge: string;
  roof: RoofStyle;
}

export interface UniverseBuilding {
  name: string;
  path: string;
  language: string;
  stars: number;
  commits26w: number | undefined;
  gx: number;
  gy: number;
  height: number;
  style: LanguagePalette;
}

export interface UniverseDistrict {
  language: string;
  badge: string;
  roof: RoofStyle;
  gx: number;
  gy: number;
  w: number;
  d: number;
  count: number;
}

export interface UniverseRoad {
  gx: number;
  gy: number;
  w: number;
  d: number;
  orientation: 'horizontal' | 'vertical';
}

export interface UniverseCity {
  buildings: UniverseBuilding[];
  districts: UniverseDistrict[];
  roads: UniverseRoad[];
  totalW: number;
  totalD: number;
}

const KNOWN_PALETTES: Record<string, LanguagePalette> = {
  Rust: {
    top: '#ea7d4d',
    left: '#c95c2e',
    right: '#963b16',
    trim: '#f6ad87',
    badge: 'RS',
    roof: 'spire',
  },
  TypeScript: {
    top: '#5daef7',
    left: '#3482ce',
    right: '#1e5894',
    trim: '#93cdfb',
    badge: 'TS',
    roof: 'stepped',
  },
  JavaScript: {
    top: '#f6d55c',
    left: '#d4ab2a',
    right: '#a38014',
    trim: '#fbe78e',
    badge: 'JS',
    roof: 'dome',
  },
  Go: {
    top: '#4fd1c5',
    left: '#2c9e94',
    right: '#1b6b64',
    trim: '#81e6d9',
    badge: 'GO',
    roof: 'twin',
  },
  Python: {
    top: '#68d391',
    left: '#3ca366',
    right: '#236b40',
    trim: '#9ae6b4',
    badge: 'PY',
    roof: 'garden',
  },
};

const FALLBACK_PALETTES: readonly LanguagePalette[] = [
  { top: '#b794f4', left: '#805ad5', right: '#553c9a', trim: '#d6bcfa', badge: 'L1', roof: 'spire' },
  { top: '#f687b3', left: '#d53f8c', right: '#97266d', trim: '#fbb6ce', badge: 'L2', roof: 'stepped' },
  { top: '#63b3ed', left: '#3182ce', right: '#2c5282', trim: '#90cdf4', badge: 'L3', roof: 'twin' },
  { top: '#a0aec0', left: '#718096', right: '#4a5568', trim: '#cbd5e0', badge: 'L4', roof: 'garden' },
  { top: '#fbd38d', left: '#dd6b20', right: '#9c4221', trim: '#feebc8', badge: 'L5', roof: 'dome' },
];

const ROOF_STYLES: readonly RoofStyle[] = ['spire', 'stepped', 'twin', 'garden', 'dome'];

/**
 * Picks a deterministic palette and non-color rooftop silhouette for `language` (NFR-UX-05).
 */
export function languageStyle(language: string, index: number): LanguagePalette {
  const known = KNOWN_PALETTES[language];
  if (known) return known;
  const fallback = FALLBACK_PALETTES[index % FALLBACK_PALETTES.length];
  const letters = language.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'OT';
  return {
    ...fallback,
    badge: letters,
    roof: ROOF_STYLES[index % ROOF_STYLES.length],
  };
}

/**
 * Lays out an organization's repositories into deterministic language districts (FR-UNIV-01).
 * High-star flagships sit near each district's center, and cached 26-week commit activity is
 * attached without making any extra requests (FR-UNIV-05).
 */
export function buildUniverseCity(
  repositories: readonly ListedRepository[],
  cachedActivity: (repoName: string) => number | undefined,
): UniverseCity {
  if (repositories.length === 0) {
    return { buildings: [], districts: [], roads: [], totalW: 6, totalD: 6 };
  }

  const groups = new Map<string, ListedRepository[]>();
  for (const repo of repositories) {
    const lang = repo.language ?? 'Other';
    let list = groups.get(lang);
    if (!list) {
      list = [];
      groups.set(lang, list);
    }
    list.push(repo);
  }

  const sortedLangs = [...groups.entries()].sort(
    (a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]),
  );

  const cellStep = 2.1;
  const padMargin = 0.6;
  const districtBoxes = sortedLangs.map(([language, items], langIndex) => {
    const sortedItems = [...items].sort(
      (a, b) => b.stars - a.stars || a.name.localeCompare(b.name),
    );
    const cols = Math.max(2, Math.ceil(Math.sqrt(sortedItems.length)));
    const rows = Math.max(2, Math.ceil(sortedItems.length / cols));
    return {
      language,
      style: languageStyle(language, langIndex),
      items: sortedItems,
      cols,
      rows,
      w: cols * cellStep + padMargin,
      d: rows * cellStep + padMargin,
    };
  });

  const gridCols = Math.max(2, Math.ceil(Math.sqrt(districtBoxes.length)));
  const gridRows = Math.ceil(districtBoxes.length / gridCols);
  const colWidths = new Array<number>(gridCols).fill(0);
  const rowHeights = new Array<number>(gridRows).fill(0);

  districtBoxes.forEach((box, idx) => {
    const c = idx % gridCols;
    const r = Math.floor(idx / gridCols);
    colWidths[c] = Math.max(colWidths[c], box.w);
    rowHeights[r] = Math.max(rowHeights[r], box.d);
  });

  const gap = 1.6;
  const offsetX: number[] = [];
  const offsetY: number[] = [];
  let accX = 1.0;
  for (let c = 0; c < gridCols; c++) {
    offsetX.push(accX);
    accX += colWidths[c] + gap;
  }
  let accY = 1.0;
  for (let r = 0; r < gridRows; r++) {
    offsetY.push(accY);
    accY += rowHeights[r] + gap;
  }

  const totalW = accX - gap + 1.0;
  const totalD = accY - gap + 1.0;

  const buildings: UniverseBuilding[] = [];
  const districts: UniverseDistrict[] = [];
  const roads: UniverseRoad[] = [];

  // Create roads along the avenues separating district columns and rows.
  for (let c = 0; c < gridCols - 1; c++) {
    const roadX = offsetX[c] + colWidths[c];
    roads.push({
      gx: roadX,
      gy: 0.4,
      w: gap,
      d: totalD - 0.8,
      orientation: 'vertical',
    });
  }
  for (let r = 0; r < gridRows - 1; r++) {
    const roadY = offsetY[r] + rowHeights[r];
    roads.push({
      gx: 0.4,
      gy: roadY,
      w: totalW - 0.8,
      d: gap,
      orientation: 'horizontal',
    });
  }

  districtBoxes.forEach((box, idx) => {
    const c = idx % gridCols;
    const r = Math.floor(idx / gridCols);
    const bx = offsetX[c];
    const by = offsetY[r];

    districts.push({
      language: box.language,
      badge: box.style.badge,
      roof: box.style.roof,
      gx: bx,
      gy: by,
      w: box.w,
      d: box.d,
      count: box.items.length,
    });

    const slots: { rx: number; ry: number; dist: number }[] = [];
    const cx = (box.cols - 1) / 2;
    const cy = (box.rows - 1) / 2;
    for (let ry = 0; ry < box.rows; ry++) {
      for (let rx = 0; rx < box.cols; rx++) {
        slots.push({ rx, ry, dist: Math.hypot(rx - cx, ry - cy) });
      }
    }
    slots.sort((a, b) => a.dist - b.dist || a.ry - b.ry || a.rx - b.rx);

    box.items.forEach((repo, i) => {
      const slot = slots[i];
      buildings.push({
        name: repo.name,
        path: repo.path,
        language: box.language,
        stars: repo.stars,
        commits26w: cachedActivity(repo.name),
        gx: bx + 0.4 + slot.rx * cellStep,
        gy: by + 0.4 + slot.ry * cellStep,
        height: Math.max(1.4, Math.log10(repo.stars + 10) * 1.9),
        style: box.style,
      });
    });
  });

  return { buildings, districts, roads, totalW, totalD };
}

/**
 * Builds the accessible table representation of the Universe repositories (NFR-UX-04).
 */
export function universeTable(buildings: readonly UniverseBuilding[]): ChartTable {
  const sorted = [...buildings].sort(
    (a, b) => b.stars - a.stars || a.name.localeCompare(b.name),
  );
  return {
    headers: ['Repository', 'Language', 'Stars', 'Commits (26w)'],
    rows: sorted.map((b) => ({
      label: b.name,
      values: [
        b.language,
        b.stars.toLocaleString(),
        b.commits26w === undefined ? 'Not cached' : b.commits26w.toLocaleString(),
      ],
    })),
  };
}
