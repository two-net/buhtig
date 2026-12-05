# Universe Tab — Implementation Plan (Scoped First Slice)

This document describes my plan to build the **Organization Universe** tab (`FR-UNIV-*` in `SRS.md`) as a scoped first slice: a lazy-loaded 2.5D isometric organization map using cached repository metadata, deterministic positioning, hover/focus labels, click-through to repository dashboards, and an accessible table view.

Follow-up PRs will add the repository contributor constellation (`FR-UNIV-04`) and client-side still image export (`FR-UNIV-06`).

---

## Approach & Constraints

I am choosing a **2.5D isometric `<canvas>`** over a full 3D engine because `src/BuhTig.Angular/package.json` has zero third-party graphics dependencies and all assets must be served from BuhTig's own origin (`NFR-SEC-06`). This avoids WebGL shader stalls and 3D camera occlusion while hitting **60 fps on mid-range mobile** (`NFR-PERF-05`) for up to `limits.org_repositories` (1,000) repositories (`FR-ORG-08`).

---

## Progression of Work

### 1. Server Route Recognition (`35297be` — Done)
I started on the Rust server (`src/BuhTig/src/navigation.rs` and `src/BuhTig/tests/navigation.rs`) by adding `Tab::OrganizationUniverse` for `/orgs/{org}/universe` along with case-insensitive matching and canonical lowercase redirects, and verified it with `cargo test navigation` and `cargo test --test navigation`.

### 2. Tab, Icon, and Shortcut Wiring
After this, I will wire the new `'universe'` tab into the Angular frontend (`src/BuhTig.Angular/src/app/dashboard/tabs.ts`, `icon.ts`, and `src/app/keys/`), adding the `g` then `u` keyboard shortcut and command-palette entry. I will wrap the `@case ('universe')` branch in `src/BuhTig.Angular/src/app/dashboard/organization.html` with `@defer` so the Universe code loads only when the tab is opened and keeps the home page within its 300 KB compressed transfer budget (`NFR-PERF-02`).

### 3. Deterministic 2.5D Isometric Layout
Next, I will create `src/BuhTig.Angular/src/app/organization/universe-layout.ts` to compute the map from the already-loaded `OrganizationData` (`src/app/dashboard/organization.ts`). It will group repositories deterministically by primary language (`FR-UNIV-01`), map star counts (log-scaled) to isometric block height and footprint, assign each language group a distinct shape/marker in addition to color (`NFR-UX-05`), and read already-cached 26-week commit activity without making any extra GitHub API requests (`FR-UNIV-05`).

### 4. Isometric Canvas Renderer & Interaction
Then, I will build `src/BuhTig.Angular/src/app/organization/universe.ts` to draw the 2.5D isometric blocks on `<canvas>` with `devicePixelRatio` scaling, pan/zoom, and spatial hit-testing at 60 fps (`NFR-PERF-05`). Hovering or focusing a repository will display its name, primary language, star count, and cached commit activity (when present), clicking or pressing `Enter` will open `/{owner}/{repo}`, and reduced-motion preferences (`prefers-reduced-motion` or `ui.animations === false`) will render a static frame (`FR-ANIM-10`).

### 5. Accessibility & Table View
Alongside the canvas, I will add a one-sentence summary and an on-request toggle to view the same repositories in `DataTable` (`src/BuhTig.Angular/src/app/chart/table.ts`, `NFR-UX-04`), plus keyboard-only navigation (arrow keys / roving focus with a visible focus indicator on the canvas and screen-reader announcements, `NFR-UX-03`).

### 6. Verification & Tests
Finally, I will add `Vitest` unit and component tests covering deterministic layout, non-color language markers, `@defer` lazy loading, keyboard navigation, the table toggle, reduced-motion behavior, and zero extra HTTP requests, and run `npm test`, `npm run build`, and `cargo test` to confirm everything passes within the transfer budget.
