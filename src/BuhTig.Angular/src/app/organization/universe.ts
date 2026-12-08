import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { OrganizationData } from '../dashboard/data';
import { dashboardLinks } from '../dashboard/links';
import { ListedRepository } from '../dashboard/resources';
import { Motion } from '../motion/motion';
import { emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';
import {
  UniverseBuilding,
  UniverseCity,
  buildUniverseCity,
  universeTable,
} from './universe-layout';

const CYCLE_DURATION_MS = 10 * 60 * 1000;
const TILE_W = 20;
const TILE_H = 10;
const VOXEL_Z = 9.5;

interface HitBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  topCenter: { x: number; y: number };
}

type CycleMode = 'auto' | 'day' | 'night';

/**
 * An organization's Universe tab: a lazy-loaded 2.5D isometric voxel city of its repositories
 * (FR-UNIV-01 to FR-UNIV-08), laid out deterministically by primary language, sized by stars,
 * and lit at night by cached 26-week commit activity without extra GitHub requests.
 */
@Component({
  selector: 'app-organization-universe-tab',
  imports: [Loaded, Widget],
  styleUrl: './universe.css',
  template: `
    <app-widget
      heading="Universe"
      empty="No repositories to show."
      [summary]="summary()"
      [table]="table()"
      skeleton="chart"
    >
      <ng-template [appLoaded]="repositories" let-repos>
        <div class="universe-controls">
          <input
            type="search"
            class="universe-filter"
            placeholder="Filter repositories…"
            aria-label="Filter repositories in Universe"
            [value]="filterText()"
            (input)="onFilter($event)"
          />
          <div class="universe-actions">
            <button
              type="button"
              class="universe-btn"
              title="Rotate 90° (Q / E)"
              (click)="rotate(1)"
            >
              Rotate 90°
            </button>
            <button type="button" class="universe-btn" (click)="cycleDayNight()">
              {{ cycleLabel() }}
            </button>
            <button type="button" class="universe-btn" (click)="resetView()">Reset view</button>
          </div>
        </div>

        <div class="universe-stage">
          <canvas
            #canvas
            tabindex="0"
            class="universe-canvas"
            aria-label="Isometric voxel city of organization repositories. Drag to pan, scroll to zoom, Q or E to rotate, arrow keys to navigate, Enter to open."
            (pointerdown)="onPointerDown($event)"
            (pointermove)="onPointerMove($event)"
            (pointerup)="onPointerUp()"
            (wheel)="onWheel($event)"
            (keydown)="onKeyDown($event)"
          ></canvas>

          @if (activeBuilding(); as active) {
            <div
              class="universe-tooltip"
              [style.left.px]="active.left"
              [style.top.px]="active.top"
            >
              <div class="universe-tt-head">
                <span>{{ active.building.name }}</span>
                <span class="universe-tt-badge">
                  {{ active.building.language }} [{{ active.building.style.badge }}]
                </span>
              </div>
              <div class="universe-tt-meta">
                ★ {{ active.building.stars.toLocaleString() }} ·
                {{
                  active.building.commits26w === undefined
                    ? 'commits: not cached'
                    : active.building.commits26w.toLocaleString() + ' commits (26w)'
                }}
              </div>
            </div>
          }

          <div class="universe-hud">
            {{ city().buildings.length }} repositories · Q/E rotate · Arrows + Enter
          </div>
          <span class="sr" aria-live="polite">{{ announcement() }}</span>
        </div>
      </ng-template>
    </app-widget>
  `,
})
export class OrganizationUniverseTab {
  protected readonly data = inject(OrganizationData);
  private readonly router = inject(Router);
  private readonly links = dashboardLinks();
  private readonly motion = inject(Motion);
  private readonly destroyRef = inject(DestroyRef);

  private readonly canvasRef = viewChild<ElementRef<HTMLCanvasElement>>('canvas');

  protected readonly repositories = emptyWhen(
    this.data.repositories(),
    (repos) => repos.length === 0,
  );

  protected readonly filterText = signal('');
  protected readonly cycleMode = signal<CycleMode>('auto');
  protected readonly hoveredIndex = signal(-1);
  protected readonly focusedIndex = signal(-1);
  protected readonly tooltipPos = signal<{ left: number; top: number }>({ left: 8, top: 8 });

  protected readonly cycleLabel = computed(() => {
    const mode = this.cycleMode();
    if (mode === 'auto') return 'Cycle: Auto';
    return mode === 'day' ? 'Daylight' : 'Night Glow';
  });

  protected readonly city = computed<UniverseCity>(() => {
    const state = this.data.repositories().state();
    const repos = state.status === 'ready' ? state.data : [];
    const lookup = (name: string) => this.data.cachedActivity?.(name);
    return buildUniverseCity(repos, lookup);
  });

  protected readonly table = computed(() => universeTable(this.city().buildings));

  protected readonly summary = computed(() => {
    const { buildings, districts } = this.city();
    if (buildings.length === 0) return 'No repositories to map in Universe.';
    return `${buildings.length} repositories grouped across ${districts.length} language districts, sized by stars.`;
  });

  protected readonly announcement = computed(() => {
    const idx = this.focusedIndex();
    const b = this.city().buildings[idx];
    if (!b) return '';
    const commits =
      b.commits26w === undefined
        ? 'commit activity not cached'
        : `${b.commits26w} commits in the last 26 weeks`;
    return `${b.name}, ${b.language}, ${b.stars} stars, ${commits}. Press Enter to open.`;
  });

  protected readonly activeBuilding = computed(() => {
    const idx = this.hoveredIndex() !== -1 ? this.hoveredIndex() : this.focusedIndex();
    const building = this.city().buildings[idx];
    if (!building) return undefined;
    const pos = this.tooltipPos();
    return { building, left: pos.left, top: pos.top };
  });

  private angle = 0;
  private targetAngle = 0;
  private dayMix = 0;
  private cycleEpoch = performance.now();
  private angleAnim: { from: number; to: number; start: number; duration: number } | undefined;
  private dayAnim: { from: number; to: number; start: number; duration: number } | undefined;
  private panX = 0;
  private panY = 0;
  private targetPanX = 0;
  private targetPanY = 0;
  private zoom = 1;
  private dragging = false;
  private movedDuringDrag = false;
  private dragStart = { x: 0, y: 0 };
  private animNow = 0;
  private hitBoxes: HitBox[] = [];
  private rafId: number | undefined;

  constructor() {
    effect(() => {
      // Redraw when city data, filter, or motion preference changes.
      this.city();
      this.filterText();
      this.motion.full();
      this.draw();
    });

    afterNextRender(() => {
      const canvas = this.canvasRef()?.nativeElement;
      if (!canvas) return;
      const observer =
        typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.draw()) : undefined;
      observer?.observe(canvas);

      const tick = (now: number) => {
        let dirty = false;
        const fullMotion = this.motion.full();
        if (fullMotion) {
          if (this.angleAnim) {
            const t = Math.min(1, (now - this.angleAnim.start) / this.angleAnim.duration);
            this.angle = lerp(this.angleAnim.from, this.angleAnim.to, easeInOutCubic(t));
            if (t >= 1) this.angleAnim = undefined;
            dirty = true;
          }
          if (this.cycleMode() === 'auto') {
            this.dayMix = 0.5 - 0.5 * Math.cos(((now - this.cycleEpoch) / CYCLE_DURATION_MS) * Math.PI * 2);
            dirty = true;
          } else if (this.dayAnim) {
            const t = Math.min(1, (now - this.dayAnim.start) / this.dayAnim.duration);
            this.dayMix = lerp(this.dayAnim.from, this.dayAnim.to, easeInOutCubic(t));
            if (t >= 1) this.dayAnim = undefined;
            dirty = true;
          }
          if (Math.abs(this.targetPanX - this.panX) > 0.5 || Math.abs(this.targetPanY - this.panY) > 0.5) {
            this.panX += (this.targetPanX - this.panX) * 0.14;
            this.panY += (this.targetPanY - this.panY) * 0.14;
            dirty = true;
          }
          this.animNow = now;
          dirty = true;
        }
        if (dirty) this.draw();
        this.rafId = requestAnimationFrame(tick);
      };

      this.draw();
      this.rafId = requestAnimationFrame(tick);

      this.destroyRef.onDestroy(() => {
        observer?.disconnect();
        if (this.rafId !== undefined) cancelAnimationFrame(this.rafId);
      });
    });
  }

  protected empty(loader: ReturnType<OrganizationData['repositories']>): boolean {
    const state = loader.state();
    return state.status === 'ready' && state.data.length === 0;
  }

  protected onFilter(event: Event): void {
    this.filterText.set((event.target as HTMLInputElement).value.trim().toLowerCase());
  }

  protected rotate(steps: number): void {
    this.targetAngle += steps * (Math.PI / 2);
    if (!this.motion.full()) {
      this.angle = this.targetAngle;
      this.angleAnim = undefined;
      this.draw();
      return;
    }
    this.angleAnim = {
      from: this.angle,
      to: this.targetAngle,
      start: performance.now(),
      duration: 520,
    };
  }

  protected cycleDayNight(): void {
    const mode = this.cycleMode();
    if (mode === 'auto') {
      this.cycleMode.set('day');
      this.startDayAnim(1);
    } else if (mode === 'day') {
      this.cycleMode.set('night');
      this.startDayAnim(0);
    } else {
      this.cycleMode.set('auto');
      this.dayAnim = undefined;
      const phase = Math.acos(1 - 2 * Math.min(1, Math.max(0, this.dayMix)));
      this.cycleEpoch = performance.now() - (phase / (Math.PI * 2)) * CYCLE_DURATION_MS;
    }
  }

  protected resetView(): void {
    this.angle = 0;
    this.targetAngle = 0;
    this.angleAnim = undefined;
    this.panX = 0;
    this.panY = 0;
    this.targetPanX = 0;
    this.targetPanY = 0;
    this.zoom = this.city().buildings.length > 80 ? 0.55 : 1;
    this.draw();
  }

  protected onPointerDown(event: PointerEvent): void {
    this.dragging = true;
    this.movedDuringDrag = false;
    this.dragStart = { x: event.clientX - this.panX, y: event.clientY - this.panY };
    (event.target as HTMLCanvasElement).setPointerCapture?.(event.pointerId);
  }

  protected onPointerMove(event: PointerEvent): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    if (this.dragging) {
      const nx = event.clientX - this.dragStart.x;
      const ny = event.clientY - this.dragStart.y;
      if (Math.hypot(nx - this.panX, ny - this.panY) > 3) this.movedDuringDrag = true;
      this.panX = nx;
      this.panY = ny;
      this.targetPanX = nx;
      this.targetPanY = ny;
      this.draw();
      return;
    }
    const rect = canvas.getBoundingClientRect();
    const mx = event.clientX - rect.left;
    const my = event.clientY - rect.top;
    let hit = -1;
    for (let i = this.hitBoxes.length - 1; i >= 0; i--) {
      const box = this.hitBoxes[i];
      if (box && mx >= box.minX && mx <= box.maxX && my >= box.minY && my <= box.maxY) {
        hit = i;
        break;
      }
    }
    if (hit !== this.hoveredIndex()) {
      this.hoveredIndex.set(hit);
      canvas.style.cursor = hit !== -1 ? 'pointer' : 'grab';
      this.draw();
    }
  }

  protected onPointerUp(): void {
    if (this.dragging && !this.movedDuringDrag && this.hoveredIndex() !== -1) {
      const building = this.city().buildings[this.hoveredIndex()];
      if (building) this.openBuilding(building);
    }
    this.dragging = false;
  }

  protected onWheel(event: WheelEvent): void {
    event.preventDefault();
    this.zoom = Math.min(1.8, Math.max(0.35, this.zoom - event.deltaY * 0.001));
    this.draw();
  }

  protected onKeyDown(event: KeyboardEvent): void {
    const count = this.city().buildings.length;
    if (count === 0) return;
    if (event.key === 'q' || event.key === 'Q') {
      this.rotate(-1);
    } else if (event.key === 'e' || event.key === 'E') {
      this.rotate(1);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      const next = (this.focusedIndex() + 1) % count;
      this.focusedIndex.set(next);
      this.panToBuilding(next);
      this.draw();
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      const prev = (this.focusedIndex() - 1 + count) % count;
      this.focusedIndex.set(prev);
      this.panToBuilding(prev);
      this.draw();
    } else if (event.key === 'Enter' && this.focusedIndex() !== -1) {
      event.preventDefault();
      const building = this.city().buildings[this.focusedIndex()];
      if (building) this.openBuilding(building);
    }
  }

  private openBuilding(building: UniverseBuilding): void {
    void this.router.navigateByUrl(this.links.at(building.path));
  }

  private startDayAnim(to: number): void {
    if (!this.motion.full()) {
      this.dayMix = to;
      this.dayAnim = undefined;
      this.draw();
      return;
    }
    this.dayAnim = { from: this.dayMix, to, start: performance.now(), duration: 1250 };
  }

  private panToBuilding(index: number): void {
    const city = this.city();
    const building = city.buildings[index];
    if (!building) return;
    const rc = this.rotateCoord(building.gx + 0.7, building.gy + 0.7, city.totalW, city.totalD);
    const cx = city.totalW / 2;
    const cy = city.totalD / 2;
    this.targetPanX = -(rc.x - rc.y - (cx - cy)) * TILE_W * this.zoom;
    this.targetPanY = -(rc.x + rc.y - (cx + cy)) * TILE_H * this.zoom;
    if (!this.motion.full()) {
      this.panX = this.targetPanX;
      this.panY = this.targetPanY;
    }
  }

  private rotateCoord(gx: number, gy: number, totalW: number, totalD: number): { x: number; y: number } {
    const cx = totalW / 2;
    const cy = totalD / 2;
    const dx = gx - cx;
    const dy = gy - cy;
    const cos = Math.cos(this.angle);
    const sin = Math.sin(this.angle);
    return {
      x: cx + dx * cos - dy * sin,
      y: cy + dx * sin + dy * cos,
    };
  }

  private iso(gx: number, gy: number, gz: number, originX: number, originY: number) {
    return {
      x: originX + (gx - gy) * TILE_W * this.zoom,
      y: originY + (gx + gy) * TILE_H * this.zoom - gz * VOXEL_Z * this.zoom,
    };
  }

  private draw(): void {
    const canvas = this.canvasRef()?.nativeElement;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const dpr = typeof devicePixelRatio === 'number' ? devicePixelRatio : 1;
    const widthPx = Math.round(rect.width * dpr);
    const heightPx = Math.round(rect.height * dpr);
    if (canvas.width !== widthPx || canvas.height !== heightPx) {
      canvas.width = widthPx;
      canvas.height = heightPx;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const city = this.city();
    const dayMix = this.dayMix;

    // Smooth sky gradient transitioning between night, dawn/dusk, and daylight.
    const skyTop =
      dayMix < 0.5
        ? lerpColor('#0d1117', '#3b2f4a', dayMix * 2)
        : lerpColor('#3b2f4a', '#dbeafe', (dayMix - 0.5) * 2);
    const skyBot =
      dayMix < 0.5
        ? lerpColor('#161b22', '#7c4a58', dayMix * 2)
        : lerpColor('#7c4a58', '#f6f8fa', (dayMix - 0.5) * 2);
    const skyGrad = ctx.createLinearGradient(0, 0, 0, rect.height);
    skyGrad.addColorStop(0, skyTop);
    skyGrad.addColorStop(1, skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, rect.width, rect.height);

    // Atmospheric moonlight-to-sunlight glow arc without a visible orb.
    const arcX = lerp(rect.width * 0.18, rect.width * 0.82, dayMix);
    const arcY = 48 - Math.sin(dayMix * Math.PI) * 28;
    const haloRadius = lerp(120, 175, dayMix);
    const haloColor =
      dayMix < 0.5
        ? `rgba(148, 197, 255, ${lerp(0.16, 0.12, dayMix * 2).toFixed(2)})`
        : `rgba(253, 224, 71, ${lerp(0.18, 0.28, (dayMix - 0.5) * 2).toFixed(2)})`;
    const halo = ctx.createRadialGradient(arcX, arcY, 8, arcX, arcY, haloRadius);
    halo.addColorStop(0, haloColor);
    halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, rect.width, rect.height);

    const cx = city.totalW / 2;
    const cy = city.totalD / 2;
    const originX = rect.width * 0.5 + this.panX - (cx - cy) * TILE_W * this.zoom;
    const originY = rect.height * 0.56 + this.panY - (cx + cy) * TILE_H * this.zoom;

    // Diorama base slab.
    this.drawBox(
      ctx,
      0,
      0,
      -0.8,
      city.totalW,
      city.totalD,
      0.8,
      {
        top: lerpColor('#21262d', '#e2e8f0', dayMix),
        left: lerpColor('#161b22', '#cbd5e1', dayMix),
        right: lerpColor('#0d1117', '#94a3b8', dayMix),
      },
      originX,
      originY,
      city,
    );

    // Roads with raised concrete footpaths and dashed center lane markings.
    this.drawRoads(ctx, city, originX, originY, dayMix);

    // Language district pads.
    for (const dist of city.districts) {
      this.drawBox(
        ctx,
        dist.gx,
        dist.gy,
        0,
        dist.w,
        dist.d,
        0.08,
        {
          top: lerpColor('#262c36', '#f1f5f9', dayMix),
          left: lerpColor('#1c2128', '#cbd5e1', dayMix),
          right: lerpColor('#161b22', '#94a3b8', dayMix),
        },
        originX,
        originY,
        city,
      );
    }

    type RenderEntity =
      | { kind: 'repo'; idx: number; building: UniverseBuilding; depth: number }
      | { kind: 'person'; gx: number; gy: number; shirt: string; bob: number; depth: number }
      | { kind: 'lamp'; gx: number; gy: number; depth: number }
      | { kind: 'tree'; gx: number; gy: number; depth: number }
      | {
          kind: 'car';
          gx: number;
          gy: number;
          w: number;
          d: number;
          color: string;
          dirX: number;
          dirY: number;
          depth: number;
        };

    const people = this.pedestrians(city);
    const vehicles = this.cars(city);
    const streetLamps = this.lamps(city);
    const footpathTrees = this.trees(city);
    const entities: RenderEntity[] = [
      ...city.buildings.map((building, idx) => {
        const rc = this.rotateCoord(building.gx + 0.7, building.gy + 0.7, city.totalW, city.totalD);
        return { kind: 'repo' as const, idx, building, depth: rc.x + rc.y };
      }),
      ...people.map((person) => {
        const rc = this.rotateCoord(person.gx + 0.08, person.gy + 0.08, city.totalW, city.totalD);
        return { kind: 'person' as const, ...person, depth: rc.x + rc.y };
      }),
      ...streetLamps.map((lamp) => {
        const rc = this.rotateCoord(lamp.gx + 0.04, lamp.gy + 0.04, city.totalW, city.totalD);
        return { kind: 'lamp' as const, ...lamp, depth: rc.x + rc.y };
      }),
      ...footpathTrees.map((tree) => {
        const rc = this.rotateCoord(tree.gx + 0.14, tree.gy + 0.14, city.totalW, city.totalD);
        return { kind: 'tree' as const, ...tree, depth: rc.x + rc.y };
      }),
      ...vehicles.map((car) => {
        const rc = this.rotateCoord(car.gx + car.w / 2, car.gy + car.d / 2, city.totalW, city.totalD);
        return { kind: 'car' as const, ...car, depth: rc.x + rc.y };
      }),
    ].sort((a, b) => a.depth - b.depth);

    this.hitBoxes = new Array<HitBox>(city.buildings.length);
    const filter = this.filterText();
    const hovered = this.hoveredIndex();
    const focused = this.focusedIndex();

    for (const item of entities) {
      if (item.kind === 'person') {
        this.drawPerson(ctx, item.gx, item.gy, item.shirt, item.bob, originX, originY, city);
        continue;
      }
      if (item.kind === 'lamp') {
        this.drawLamp(ctx, item.gx, item.gy, originX, originY, city, dayMix);
        continue;
      }
      if (item.kind === 'tree') {
        this.drawTree(ctx, item.gx, item.gy, originX, originY, city);
        continue;
      }
      if (item.kind === 'car') {
        this.drawCar(
          ctx,
          item.gx,
          item.gy,
          item.w,
          item.d,
          item.color,
          item.dirX,
          item.dirY,
          originX,
          originY,
          city,
          dayMix,
        );
        continue;
      }
      const b = item.building;
      const dim =
        filter.length > 0 &&
        !b.name.toLowerCase().includes(filter) &&
        !b.language.toLowerCase().includes(filter);
      const isActive = item.idx === hovered || item.idx === focused;
      const w = 1.45;
      const d = 1.45;

      // Cast ground shadow shifting smoothly with the lighting arc.
      const shiftX = lerp(0.45, -0.35, dayMix);
      const shiftY = lerp(0.35, 0.42, dayMix);
      const sc = [
        this.rotateCoord(b.gx - 0.05, b.gy - 0.05, city.totalW, city.totalD),
        this.rotateCoord(b.gx + w + Math.max(0, shiftX), b.gy - 0.05, city.totalW, city.totalD),
        this.rotateCoord(b.gx + w + Math.max(0, shiftX), b.gy + d + shiftY, city.totalW, city.totalD),
        this.rotateCoord(b.gx + Math.min(0, shiftX) - 0.05, b.gy + d + shiftY, city.totalW, city.totalD),
      ];
      const sp = sc.map((p) => this.iso(p.x, p.y, 0.09, originX, originY));
      ctx.fillStyle = `rgba(10, 15, 28, ${lerp(0.46, 0.18, dayMix).toFixed(2)})`;
      ctx.beginPath();
      ctx.moveTo(sp[0].x, sp[0].y);
      ctx.lineTo(sp[1].x, sp[1].y);
      ctx.lineTo(sp[2].x, sp[2].y);
      ctx.lineTo(sp[3].x, sp[3].y);
      ctx.closePath();
      ctx.fill();

      // Warm street glow at night for repositories with cached commit activity.
      if (dayMix < 0.95 && !dim && b.commits26w !== undefined && b.commits26w > 0) {
        const rc = this.rotateCoord(b.gx + w / 2, b.gy + d / 2, city.totalW, city.totalD);
        const center = this.iso(rc.x, rc.y, 0.12, originX, originY);
        const glow = ctx.createRadialGradient(center.x, center.y, 2, center.x, center.y, 38 * this.zoom);
        glow.addColorStop(0, `rgba(251, 191, 36, ${(0.24 * (1 - dayMix)).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(center.x, center.y, 38 * this.zoom, 0, Math.PI * 2);
        ctx.fill();
      }

      // Base plinth.
      this.drawBox(
        ctx,
        b.gx - 0.06,
        b.gy - 0.06,
        0.08,
        w + 0.12,
        d + 0.12,
        0.42,
        { top: '#6e7681', left: '#484f58', right: '#30363d' },
        originX,
        originY,
        city,
        { dim },
      );

      // Main concrete-textured tower + room windows.
      const mainH = b.height * 0.72;
      const bounds = this.drawBox(
        ctx,
        b.gx,
        b.gy,
        0.5,
        w,
        d,
        mainH,
        b.style,
        originX,
        originY,
        city,
        { highlight: isActive, textured: true, ao: true, dim },
      );
      this.drawWindows(ctx, b.gx, b.gy, 0.5, w, d, mainH, b.commits26w, originX, originY, city, dim);

      // Stepped upper tier + language-specific rooftop silhouette (NFR-UX-05).
      const topZ = 0.5 + mainH;
      const tierH = b.height * 0.28;
      this.drawBox(
        ctx,
        b.gx + 0.22,
        b.gy + 0.22,
        topZ,
        w - 0.44,
        d - 0.44,
        tierH,
        { top: b.style.trim, left: b.style.left, right: b.style.right },
        originX,
        originY,
        city,
        { highlight: isActive, ao: true, dim },
      );

      const roofZ = topZ + tierH;
      this.drawRoof(ctx, b, roofZ, originX, originY, city, dim);

      this.hitBoxes[item.idx] = {
        minX: bounds.minX - 6,
        maxX: bounds.maxX + 6,
        minY: bounds.minY - 22 * this.zoom,
        maxY: bounds.maxY + 6,
        topCenter: bounds.topCenter,
      };
    }

    // Draw district labels at each district's front-most corner so buildings never occlude them.
    ctx.font = '700 12px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (const dist of city.districts) {
      const corners = [
        this.rotateCoord(dist.gx, dist.gy, city.totalW, city.totalD),
        this.rotateCoord(dist.gx + dist.w, dist.gy, city.totalW, city.totalD),
        this.rotateCoord(dist.gx + dist.w, dist.gy + dist.d, city.totalW, city.totalD),
        this.rotateCoord(dist.gx, dist.gy + dist.d, city.totalW, city.totalD),
      ];
      const front = corners.reduce((best, c) => (c.x + c.y > best.x + best.y ? c : best), corners[0]);
      const pt = this.iso(front.x, front.y, 0.14, originX, originY);
      const label = `${dist.language.toUpperCase()} [${dist.badge}]`;
      const tw = ctx.measureText(label).width;
      const px = pt.x - tw / 2 - 6;
      const py = pt.y + 4;
      ctx.fillStyle = dayMix < 0.45 ? 'rgba(13, 17, 23, 0.92)' : 'rgba(255, 255, 255, 0.94)';
      ctx.strokeStyle = dayMix < 0.45 ? 'rgba(240, 246, 252, 0.25)' : 'rgba(15, 23, 42, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(px, py, tw + 12, 18, 4);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = dayMix < 0.45 ? '#f0f6fc' : '#0f172a';
      ctx.fillText(label, px + 6, py + 13);
    }

    const activeIdx = hovered !== -1 ? hovered : focused;
    const activeBox = this.hitBoxes[activeIdx];
    if (activeBox) {
      const left = Math.min(Math.max(8, activeBox.topCenter.x - 105), rect.width - 256);
      const top = Math.max(8, activeBox.topCenter.y - 54);
      this.tooltipPos.set({ left, top });
    }
  }

  private pedestrians(city: UniverseCity): { gx: number; gy: number; shirt: string; bob: number }[] {
    const shirts = ['#f97316', '#38bdf8', '#a78bfa', '#f43f5e', '#34d399', '#facc15'];
    const tSec = this.motion.full() ? this.animNow * 0.001 : 0;
    const list: { gx: number; gy: number; shirt: string; bob: number }[] = [];
    const footpathCenter = 0.14;

    city.roads.forEach((road, rIdx) => {
      const span = Math.max(2, (road.orientation === 'vertical' ? road.d : road.w) - 0.8);
      const walkers = Math.min(8, Math.max(3, Math.floor(span / 2.2)));
      for (let w = 0; w < walkers; w++) {
        const side = w % 2 === 0 ? footpathCenter : (road.orientation === 'vertical' ? road.w : road.d) - footpathCenter;
        const speed = (w % 3 === 0 ? 0.55 : 0.38) * (w % 2 === 0 ? 1 : -1);
        const offset = ((w * 2.37 + rIdx * 1.13 + tSec * speed) % span + span) % span;
        const bob = this.motion.full() ? Math.abs(Math.sin(tSec * 6.5 + w * 1.7)) * 0.04 : 0;
        const shirt = shirts[(w + rIdx * 2) % shirts.length];

        if (road.orientation === 'vertical') {
          list.push({ gx: road.gx + side - 0.06, gy: road.gy + 0.35 + offset, shirt, bob });
        } else {
          list.push({ gx: road.gx + 0.35 + offset, gy: road.gy + side - 0.06, shirt, bob });
        }
      }
    });

    return list;
  }

  private cars(
    city: UniverseCity,
  ): { gx: number; gy: number; w: number; d: number; color: string; dirX: number; dirY: number }[] {
    const colors = ['#ef4444', '#3b82f6', '#eab308', '#e2e8f0', '#10b981', '#ec4899'];
    const tSec = this.motion.full() ? this.animNow * 0.001 : 0;
    const list: { gx: number; gy: number; w: number; d: number; color: string; dirX: number; dirY: number }[] = [];

    const roadCount = Math.max(1, city.roads.length);
    const cityCarBudget = city.buildings.length > 60 ? 6 : 8;
    const maxPerRoad = Math.max(1, Math.min(3, Math.floor(cityCarBudget / roadCount)));

    city.roads.forEach((road, rIdx) => {
      if (list.length >= cityCarBudget) return;
      const span = Math.max(3, (road.orientation === 'vertical' ? road.d : road.w) - 0.8);
      const count = Math.min(maxPerRoad, Math.max(1, Math.floor(span / 4.5)));
      for (let c = 0; c < count; c++) {
        const forward = c % 2 === 0;
        const speed = (1.15 + (c % 3) * 0.25) * (forward ? 1 : -1);
        const offset = ((c * 3.7 + rIdx * 1.9 + tSec * speed) % span + span) % span;
        const color = colors[(c + rIdx * 3) % colors.length];
        const laneOffset = forward ? 0.24 : -0.24;

        if (road.orientation === 'vertical') {
          const midX = road.gx + road.w / 2;
          list.push({
            gx: midX + laneOffset - 0.14,
            gy: road.gy + 0.3 + offset,
            w: 0.28,
            d: 0.52,
            color,
            dirX: 0,
            dirY: forward ? 1 : -1,
          });
        } else {
          const midY = road.gy + road.d / 2;
          list.push({
            gx: road.gx + 0.3 + offset,
            gy: midY + laneOffset - 0.14,
            w: 0.52,
            d: 0.28,
            color,
            dirX: forward ? 1 : -1,
            dirY: 0,
          });
        }
      }
    });

    return list;
  }

  private drawCar(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    w: number,
    d: number,
    color: string,
    dirX: number,
    dirY: number,
    originX: number,
    originY: number,
    city: UniverseCity,
    dayMix: number,
  ): void {
    // Headlight beam on road at night.
    if (dayMix < 0.75) {
      const hx = gx + w / 2 + dirX * (w * 0.6);
      const hy = gy + d / 2 + dirY * (d * 0.6);
      const rc = this.rotateCoord(hx, hy, city.totalW, city.totalD);
      const hp = this.iso(rc.x, rc.y, 0.03, originX, originY);
      const beam = ctx.createRadialGradient(hp.x, hp.y, 1, hp.x, hp.y, 16 * this.zoom);
      beam.addColorStop(0, `rgba(254, 240, 138, ${(0.34 * (1 - dayMix / 0.75)).toFixed(3)})`);
      beam.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.arc(hp.x, hp.y, 16 * this.zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // Ground shadow.
    const sc = this.rotateCoord(gx + w / 2, gy + d / 2, city.totalW, city.totalD);
    const sp = this.iso(sc.x, sc.y, 0.02, originX, originY);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.38)';
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y, 6 * this.zoom, 3 * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();

    // Car body chassis.
    this.drawBox(
      ctx,
      gx,
      gy,
      0.03,
      w,
      d,
      0.16,
      { top: color, left: color, right: '#1e293b' },
      originX,
      originY,
      city,
    );

    // Car cabin / windshield.
    const cw = w > d ? w * 0.52 : w * 0.76;
    const cd = d > w ? d * 0.52 : d * 0.76;
    this.drawBox(
      ctx,
      gx + (w - cw) / 2,
      gy + (d - cd) / 2,
      0.19,
      cw,
      cd,
      0.13,
      { top: '#bae6fd', left: '#60a5fa', right: '#1e3a8a' },
      originX,
      originY,
      city,
    );

    // Visible front headlamp bulbs on the nose of the car.
    const bulbColor = dayMix < 0.75 ? '#fef08a' : '#e2e8f0';
    const frontX = gx + w / 2 + dirX * (w * 0.48);
    const frontY = gy + d / 2 + dirY * (d * 0.48);
    const perpX = dirY !== 0 ? 0.08 : 0;
    const perpY = dirX !== 0 ? 0.08 : 0;
    for (const side of [-1, 1]) {
      const bc = this.rotateCoord(frontX + perpX * side, frontY + perpY * side, city.totalW, city.totalD);
      const bp = this.iso(bc.x, bc.y, 0.11, originX, originY);
      ctx.fillStyle = bulbColor;
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, Math.max(1.2, 1.8 * this.zoom), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  private lamps(city: UniverseCity): { gx: number; gy: number }[] {
    const list: { gx: number; gy: number }[] = [];
    const edgeOffset = 0.22;
    for (const road of city.roads) {
      if (road.orientation === 'vertical') {
        for (let y = road.gy + 0.9; y < road.gy + road.d - 0.7; y += 2.6) {
          list.push({ gx: road.gx + edgeOffset, gy: y });
          list.push({ gx: road.gx + road.w - edgeOffset - 0.06, gy: y });
        }
      } else {
        for (let x = road.gx + 0.9; x < road.gx + road.w - 0.7; x += 2.6) {
          list.push({ gx: x, gy: road.gy + edgeOffset });
          list.push({ gx: x, gy: road.gy + road.d - edgeOffset - 0.06 });
        }
      }
    }
    return list;
  }

  private trees(city: UniverseCity): { gx: number; gy: number }[] {
    const list: { gx: number; gy: number }[] = [];
    const curbEdge = 0.02;
    for (const road of city.roads) {
      if (road.orientation === 'vertical') {
        for (let y = road.gy + 2.2; y < road.gy + road.d - 0.9; y += 2.6) {
          list.push({ gx: road.gx + curbEdge, gy: y });
          list.push({ gx: road.gx + road.w - curbEdge - 0.24, gy: y });
        }
      } else {
        for (let x = road.gx + 2.2; x < road.gx + road.w - 0.9; x += 2.6) {
          list.push({ gx: x, gy: road.gy + curbEdge });
          list.push({ gx: x, gy: road.gy + road.d - curbEdge - 0.24 });
        }
      }
    }
    return list;
  }

  private drawTree(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    originX: number,
    originY: number,
    city: UniverseCity,
  ): void {
    this.drawBox(
      ctx,
      gx + 0.07,
      gy + 0.07,
      0.09,
      0.1,
      0.1,
      0.34,
      { top: '#8d6e63', left: '#6d4c41', right: '#4e342e' },
      originX,
      originY,
      city,
    );
    this.drawBox(
      ctx,
      gx,
      gy,
      0.43,
      0.24,
      0.24,
      0.36,
      { top: '#68d391', left: '#38a169', right: '#276749' },
      originX,
      originY,
      city,
    );
  }

  private drawLamp(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    originX: number,
    originY: number,
    city: UniverseCity,
    dayMix: number,
  ): void {
    // Warm light pool on footpath at night.
    if (dayMix < 0.8) {
      const lc = this.rotateCoord(gx + 0.03, gy + 0.03, city.totalW, city.totalD);
      const lp = this.iso(lc.x, lc.y, 0.1, originX, originY);
      const glow = ctx.createRadialGradient(lp.x, lp.y, 1, lp.x, lp.y, 20 * this.zoom);
      glow.addColorStop(0, `rgba(253, 224, 71, ${(0.28 * (1 - dayMix / 0.8)).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(lp.x, lp.y, 20 * this.zoom, 0, Math.PI * 2);
      ctx.fill();
    }

    // Iron pole.
    this.drawBox(
      ctx,
      gx,
      gy,
      0.09,
      0.07,
      0.07,
      0.72,
      { top: '#475569', left: '#334155', right: '#1e293b' },
      originX,
      originY,
      city,
    );
    // Glowing lamp head.
    const headTop = dayMix < 0.75 ? '#fef08a' : '#e2e8f0';
    const headSide = dayMix < 0.75 ? '#facc15' : '#cbd5e1';
    this.drawBox(
      ctx,
      gx - 0.025,
      gy - 0.025,
      0.81,
      0.12,
      0.12,
      0.1,
      { top: headTop, left: headSide, right: '#94a3b8' },
      originX,
      originY,
      city,
    );
  }

  private drawPerson(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    shirt: string,
    bob: number,
    originX: number,
    originY: number,
    city: UniverseCity,
  ): void {
    // Tiny shadow on the footpath.
    const sc = this.rotateCoord(gx + 0.06, gy + 0.06, city.totalW, city.totalD);
    const sp = this.iso(sc.x, sc.y, 0.095, originX, originY);
    ctx.fillStyle = 'rgba(2, 6, 23, 0.35)';
    ctx.beginPath();
    ctx.ellipse(sp.x, sp.y, 2.8 * this.zoom, 1.4 * this.zoom, 0, 0, Math.PI * 2);
    ctx.fill();

    // Body / jacket voxel.
    this.drawBox(
      ctx,
      gx,
      gy,
      0.09 + bob,
      0.13,
      0.13,
      0.24,
      { top: shirt, left: shirt, right: '#1e293b' },
      originX,
      originY,
      city,
    );
    // Head voxel.
    this.drawBox(
      ctx,
      gx + 0.015,
      gy + 0.015,
      0.33 + bob,
      0.1,
      0.1,
      0.12,
      { top: '#fde68a', left: '#fcd34d', right: '#d97706' },
      originX,
      originY,
      city,
    );
  }

  private drawRoads(
    ctx: CanvasRenderingContext2D,
    city: UniverseCity,
    originX: number,
    originY: number,
    dayMix: number,
  ): void {
    const sidewalkColors = {
      top: lerpColor('#4b5563', '#cbd5e1', dayMix),
      left: lerpColor('#374151', '#94a3b8', dayMix),
      right: lerpColor('#1f2937', '#64748b', dayMix),
    };
    const roadColor = lerpColor('#111827', '#475569', dayMix);
    const laneColor = `rgba(248, 250, 252, ${lerp(0.38, 0.72, dayMix).toFixed(2)})`;
    const footpathWidth = 0.28;

    for (const road of city.roads) {
      if (road.orientation === 'vertical') {
        // Raised concrete footpaths on both sides.
        this.drawBox(ctx, road.gx, road.gy, 0, footpathWidth, road.d, 0.09, sidewalkColors, originX, originY, city);
        this.drawBox(
          ctx,
          road.gx + road.w - footpathWidth,
          road.gy,
          0,
          footpathWidth,
          road.d,
          0.09,
          sidewalkColors,
          originX,
          originY,
          city,
        );
        // Asphalt roadbed between footpaths.
        const rx = road.gx + footpathWidth;
        const rw = road.w - footpathWidth * 2;
        const rc = [
          this.rotateCoord(rx, road.gy, city.totalW, city.totalD),
          this.rotateCoord(rx + rw, road.gy, city.totalW, city.totalD),
          this.rotateCoord(rx + rw, road.gy + road.d, city.totalW, city.totalD),
          this.rotateCoord(rx, road.gy + road.d, city.totalW, city.totalD),
        ].map((p) => this.iso(p.x, p.y, 0.01, originX, originY));
        ctx.fillStyle = roadColor;
        ctx.beginPath();
        ctx.moveTo(rc[0].x, rc[0].y);
        ctx.lineTo(rc[1].x, rc[1].y);
        ctx.lineTo(rc[2].x, rc[2].y);
        ctx.lineTo(rc[3].x, rc[3].y);
        ctx.closePath();
        ctx.fill();

        // Dashed center lane markings.
        const midX = road.gx + road.w / 2;
        ctx.strokeStyle = laneColor;
        ctx.lineWidth = Math.max(1, 1.4 * this.zoom);
        for (let y = road.gy + 0.3; y < road.gy + road.d - 0.5; y += 0.95) {
          const p0 = this.rotateCoord(midX, y, city.totalW, city.totalD);
          const p1 = this.rotateCoord(midX, Math.min(y + 0.45, road.gy + road.d - 0.2), city.totalW, city.totalD);
          const s0 = this.iso(p0.x, p0.y, 0.02, originX, originY);
          const s1 = this.iso(p1.x, p1.y, 0.02, originX, originY);
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();
        }
      } else {
        this.drawBox(ctx, road.gx, road.gy, 0, road.w, footpathWidth, 0.09, sidewalkColors, originX, originY, city);
        this.drawBox(
          ctx,
          road.gx,
          road.gy + road.d - footpathWidth,
          0,
          road.w,
          footpathWidth,
          0.09,
          sidewalkColors,
          originX,
          originY,
          city,
        );
        const ry = road.gy + footpathWidth;
        const rd = road.d - footpathWidth * 2;
        const rc = [
          this.rotateCoord(road.gx, ry, city.totalW, city.totalD),
          this.rotateCoord(road.gx + road.w, ry, city.totalW, city.totalD),
          this.rotateCoord(road.gx + road.w, ry + rd, city.totalW, city.totalD),
          this.rotateCoord(road.gx, ry + rd, city.totalW, city.totalD),
        ].map((p) => this.iso(p.x, p.y, 0.01, originX, originY));
        ctx.fillStyle = roadColor;
        ctx.beginPath();
        ctx.moveTo(rc[0].x, rc[0].y);
        ctx.lineTo(rc[1].x, rc[1].y);
        ctx.lineTo(rc[2].x, rc[2].y);
        ctx.lineTo(rc[3].x, rc[3].y);
        ctx.closePath();
        ctx.fill();

        const midY = road.gy + road.d / 2;
        ctx.strokeStyle = laneColor;
        ctx.lineWidth = Math.max(1, 1.4 * this.zoom);
        for (let x = road.gx + 0.3; x < road.gx + road.w - 0.5; x += 0.95) {
          const p0 = this.rotateCoord(x, midY, city.totalW, city.totalD);
          const p1 = this.rotateCoord(Math.min(x + 0.45, road.gx + road.w - 0.2), midY, city.totalW, city.totalD);
          const s0 = this.iso(p0.x, p0.y, 0.02, originX, originY);
          const s1 = this.iso(p1.x, p1.y, 0.02, originX, originY);
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();
        }
      }
    }
  }

  private drawRoof(
    ctx: CanvasRenderingContext2D,
    b: UniverseBuilding,
    roofZ: number,
    originX: number,
    originY: number,
    city: UniverseCity,
    dim: boolean,
  ): void {
    const roof = b.style.roof;
    if (roof === 'spire') {
      this.drawBox(
        ctx,
        b.gx + 0.58,
        b.gy + 0.58,
        roofZ,
        0.28,
        0.28,
        0.9,
        { top: '#fef3c7', left: b.style.trim, right: b.style.left },
        originX,
        originY,
        city,
        { dim },
      );
    } else if (roof === 'twin') {
      this.drawBox(
        ctx,
        b.gx + 0.35,
        b.gy + 0.4,
        roofZ,
        0.2,
        0.2,
        0.7,
        { top: '#e2e8f0', left: '#94a3b8', right: '#64748b' },
        originX,
        originY,
        city,
        { dim },
      );
      this.drawBox(
        ctx,
        b.gx + 0.85,
        b.gy + 0.4,
        roofZ,
        0.2,
        0.2,
        0.5,
        { top: '#e2e8f0', left: '#94a3b8', right: '#64748b' },
        originX,
        originY,
        city,
        { dim },
      );
    } else if (roof === 'garden') {
      this.drawBox(
        ctx,
        b.gx + 0.35,
        b.gy + 0.35,
        roofZ,
        0.75,
        0.75,
        0.35,
        { top: '#86efac', left: '#4ade80', right: '#22c55e' },
        originX,
        originY,
        city,
        { dim },
      );
    } else if (roof === 'dome') {
      this.drawBox(
        ctx,
        b.gx + 0.32,
        b.gy + 0.32,
        roofZ,
        0.8,
        0.8,
        0.25,
        { top: b.style.trim, left: b.style.top, right: b.style.left },
        originX,
        originY,
        city,
        { dim },
      );
      this.drawBox(
        ctx,
        b.gx + 0.5,
        b.gy + 0.5,
        roofZ + 0.25,
        0.45,
        0.45,
        0.25,
        { top: '#fef9c3', left: b.style.trim, right: b.style.top },
        originX,
        originY,
        city,
        { dim },
      );
    } else {
      this.drawBox(
        ctx,
        b.gx + 0.42,
        b.gy + 0.42,
        roofZ,
        0.6,
        0.6,
        0.3,
        { top: '#e0f2fe', left: b.style.top, right: b.style.left },
        originX,
        originY,
        city,
        { dim },
      );
    }
  }

  private drawBox(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    gz: number,
    w: number,
    d: number,
    h: number,
    colors: { top: string; left: string; right: string },
    originX: number,
    originY: number,
    city: UniverseCity,
    options: { highlight?: boolean; textured?: boolean; ao?: boolean; dim?: boolean } = {},
  ): HitBox {
    const c = [
      this.rotateCoord(gx, gy, city.totalW, city.totalD),
      this.rotateCoord(gx + w, gy, city.totalW, city.totalD),
      this.rotateCoord(gx + w, gy + d, city.totalW, city.totalD),
      this.rotateCoord(gx, gy + d, city.totalW, city.totalD),
    ];
    const bot = c.map((p) => this.iso(p.x, p.y, gz, originX, originY));
    const top = c.map((p) => this.iso(p.x, p.y, gz + h, originX, originY));

    ctx.globalAlpha = options.dim ? 0.28 : 1;

    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const dx = c[j].x - c[i].x;
      const dy = c[j].y - c[i].y;
      const nx = dy;
      const ny = -dx;
      if (nx + ny <= 0.001) continue;

      ctx.beginPath();
      ctx.moveTo(bot[i].x, bot[i].y);
      ctx.lineTo(bot[j].x, bot[j].y);
      ctx.lineTo(top[j].x, top[j].y);
      ctx.lineTo(top[i].x, top[i].y);
      ctx.closePath();
      ctx.fillStyle = ny >= nx ? colors.left : colors.right;
      ctx.fill();

      // Cement / concrete panel texture.
      if (options.textured && h >= 1.0) {
        const seamStep = 0.65;
        for (let sz = gz + seamStep; sz < gz + h - 0.1; sz += seamStep) {
          const s0 = this.iso(c[i].x, c[i].y, sz, originX, originY);
          const s1 = this.iso(c[j].x, c[j].y, sz, originX, originY);
          ctx.strokeStyle = this.dayMix < 0.5 ? 'rgba(0, 0, 0, 0.22)' : 'rgba(15, 23, 42, 0.12)';
          ctx.lineWidth = 0.7;
          ctx.beginPath();
          ctx.moveTo(s0.x, s0.y);
          ctx.lineTo(s1.x, s1.y);
          ctx.stroke();

          for (let b = 0; b < 3; b++) {
            const hash = (Math.round(sz * 10) + b * 7 + i * 3 + Math.round(gx * 5)) % 4;
            if (hash === 0 || hash === 2) {
              const bt0 = b / 3;
              const bt1 = (b + 1) / 3;
              const pA = this.iso(c[i].x + dx * bt0, c[i].y + dy * bt0, sz - seamStep + 0.04, originX, originY);
              const pB = this.iso(c[i].x + dx * bt1, c[i].y + dy * bt1, sz - seamStep + 0.04, originX, originY);
              const pC = this.iso(c[i].x + dx * bt1, c[i].y + dy * bt1, sz - 0.03, originX, originY);
              const pD = this.iso(c[i].x + dx * bt0, c[i].y + dy * bt0, sz - 0.03, originX, originY);
              ctx.fillStyle = hash === 0 ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 0, 0, 0.07)';
              ctx.beginPath();
              ctx.moveTo(pA.x, pA.y);
              ctx.lineTo(pB.x, pB.y);
              ctx.lineTo(pC.x, pC.y);
              ctx.lineTo(pD.x, pD.y);
              ctx.closePath();
              ctx.fill();
            }
          }
        }
      }

      if (options.ao) {
        const aoH = Math.min(0.22, h * 0.2);
        const a2 = this.iso(c[j].x, c[j].y, gz + aoH, originX, originY);
        const a3 = this.iso(c[i].x, c[i].y, gz + aoH, originX, originY);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.25)';
        ctx.beginPath();
        ctx.moveTo(bot[i].x, bot[i].y);
        ctx.lineTo(bot[j].x, bot[j].y);
        ctx.lineTo(a2.x, a2.y);
        ctx.lineTo(a3.x, a3.y);
        ctx.closePath();
        ctx.fill();
      }
    }

    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    ctx.lineTo(top[1].x, top[1].y);
    ctx.lineTo(top[2].x, top[2].y);
    ctx.lineTo(top[3].x, top[3].y);
    ctx.closePath();
    ctx.fillStyle = colors.top;
    ctx.fill();

    ctx.strokeStyle = options.highlight
      ? '#ffffff'
      : this.dayMix < 0.5
        ? 'rgba(255,255,255,0.14)'
        : 'rgba(255,255,255,0.32)';
    ctx.lineWidth = options.highlight ? 2.1 : 0.75;
    ctx.beginPath();
    ctx.moveTo(top[0].x, top[0].y);
    ctx.lineTo(top[1].x, top[1].y);
    ctx.lineTo(top[2].x, top[2].y);
    ctx.lineTo(top[3].x, top[3].y);
    ctx.closePath();
    ctx.stroke();

    ctx.globalAlpha = 1;
    const allPts = [...bot, ...top];
    const centerRot = this.rotateCoord(gx + w / 2, gy + d / 2, city.totalW, city.totalD);
    return {
      minX: Math.min(...allPts.map((p) => p.x)),
      maxX: Math.max(...allPts.map((p) => p.x)),
      minY: Math.min(...allPts.map((p) => p.y)),
      maxY: Math.max(...allPts.map((p) => p.y)),
      topCenter: this.iso(centerRot.x, centerRot.y, gz + h, originX, originY),
    };
  }

  private drawWindows(
    ctx: CanvasRenderingContext2D,
    gx: number,
    gy: number,
    gz: number,
    w: number,
    d: number,
    h: number,
    commits26w: number | undefined,
    originX: number,
    originY: number,
    city: UniverseCity,
    dim: boolean,
  ): void {
    const c = [
      this.rotateCoord(gx, gy, city.totalW, city.totalD),
      this.rotateCoord(gx + w, gy, city.totalW, city.totalD),
      this.rotateCoord(gx + w, gy + d, city.totalW, city.totalD),
      this.rotateCoord(gx, gy + d, city.totalW, city.totalD),
    ];

    const floors = Math.max(1, Math.floor(h * 1.35));
    const floorStep = this.zoom < 0.5 && city.buildings.length > 150 ? 2 : 1;
    const isUncached = commits26w === undefined;
    const hasCommits = !isUncached && commits26w > 0;
    const litRatio = hasCommits ? Math.min(0.85, 0.25 + Math.log10(commits26w + 1) * 0.22) : 0;
    const fullMotion = this.motion.full();

    ctx.globalAlpha = dim ? 0.25 : 1;

    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const dx = c[j].x - c[i].x;
      const dy = c[j].y - c[i].y;
      const nx = dy;
      const ny = -dx;
      if (nx + ny <= 0.001) continue;

      const isLeftFace = ny >= nx;
      for (let f = 0; f < floors; f += floorStep) {
        const wz0 = gz + 0.28 + f * 0.65;
        const wz1 = wz0 + 0.34;
        if (wz1 > gz + h - 0.15) break;

        for (let col = 0; col < 3; col++) {
          const roomSeed =
            (f * 13 + col * 7 + Math.round(gx * 3) + Math.round(gy * 5) + i * 11) >>> 0;
          const roomHash = ((roomSeed * 2654435761) >>> 0) / 4294967296;

          let roomLitWeight = hasCommits && roomHash < litRatio ? 1 : 0;
          if (hasCommits && fullMotion && roomSeed % 7 === 0) {
            const period = 7.5 + (roomSeed % 5) * 1.4;
            const phase = ((this.animNow * 0.001 + (roomSeed % 31) * 0.7) % period) / period;
            if (phase < 0.12) {
              roomLitWeight = easeInOutCubic(phase / 0.12);
            } else if (phase < 0.5) {
              roomLitWeight = 1;
            } else if (phase < 0.62) {
              roomLitWeight = 1 - easeInOutCubic((phase - 0.5) / 0.12);
            } else {
              roomLitWeight = 0;
            }
          }

          if (isUncached && this.dayMix < 0.5) {
            ctx.fillStyle = isLeftFace ? 'rgba(148, 163, 184, 0.24)' : 'rgba(100, 116, 139, 0.18)';
          } else {
            const offR = 15;
            const offG = 23;
            const offB = 42;
            const offA = isLeftFace ? 0.58 : 0.7;
            const onR = isLeftFace ? 253 : 245;
            const onG = isLeftFace ? 224 : 180;
            const onB = isLeftFace ? 130 : 40;
            const onA = isLeftFace ? 0.92 : 0.76;
            const dayR = isLeftFace ? 147 : 96;
            const dayG = isLeftFace ? 197 : 165;
            const dayB = isLeftFace ? 253 : 250;
            const dayA = isLeftFace ? 0.52 : 0.38;

            const nR = lerp(offR, onR, roomLitWeight);
            const nG = lerp(offG, onG, roomLitWeight);
            const nB = lerp(offB, onB, roomLitWeight);
            const nA = lerp(offA, onA, roomLitWeight);

            const r = Math.round(lerp(nR, dayR, this.dayMix));
            const g = Math.round(lerp(nG, dayG, this.dayMix));
            const b = Math.round(lerp(nB, dayB, this.dayMix));
            const a = lerp(nA, dayA, this.dayMix);
            ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${a.toFixed(2)})`;
          }

          const t0 = 0.12 + col * 0.26;
          const t1 = t0 + 0.16;
          const aPt = this.iso(c[i].x + dx * t0, c[i].y + dy * t0, wz0, originX, originY);
          const bPt = this.iso(c[i].x + dx * t1, c[i].y + dy * t1, wz0, originX, originY);
          const cPt = this.iso(c[i].x + dx * t1, c[i].y + dy * t1, wz1, originX, originY);
          const dPt = this.iso(c[i].x + dx * t0, c[i].y + dy * t0, wz1, originX, originY);
          ctx.beginPath();
          ctx.moveTo(aPt.x, aPt.y);
          ctx.lineTo(bPt.x, bPt.y);
          ctx.lineTo(cPt.x, cPt.y);
          ctx.lineTo(dPt.x, dPt.y);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
    ctx.globalAlpha = 1;
  }
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpColor(hexA: string, hexB: string, t: number): string {
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(lerp((a >> 16) & 255, (b >> 16) & 255, t));
  const g = Math.round(lerp((a >> 8) & 255, (b >> 8) & 255, t));
  const bl = Math.round(lerp(a & 255, b & 255, t));
  return `rgb(${r}, ${g}, ${bl})`;
}
