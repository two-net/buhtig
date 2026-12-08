import { Component, ViewEncapsulation, computed, inject } from '@angular/core';
import { OrganizationData, RepositoryData } from '../dashboard/data';
import { SAMPLE_DATA, dashboardLinks } from '../dashboard/links';
import { Clock } from '../format/clock';
import { periodEnd } from '../highlights/frame';
import { period } from '../highlights/messages';
import { SAMPLE_DATA_LABEL } from '../messages';
import { OrganizationHighlightsPanel } from '../organization/highlights';
import { RepositoryHighlightsPanel } from '../repository/highlights';
import { Failure, Load, Loader } from '../widget/load';
import { FAILED, HELD, UNAVAILABLE } from '../widget/messages';
import { Slide, coverSlide, organizationSlides, repositorySlides, yearOf } from './slides';
import { Story } from './story';

// A dashboard's Highlights told as a story, its year in review (FR-HIGH-10), in a chunk of its
// own, which the dashboards load once it opens, and the server ahead of need on its page.

/** The styles of a year in review, which come with its code. */
@Component({
  selector: 'app-review-styles',
  template: '',
  styleUrls: ['../styles/review.css'],
  encapsulation: ViewEncapsulation.None,
})
export class ReviewStyles {}

/** What a failure of the Highlights says (NFR-UX-06), as their widgets say it. */
const FAILURES: Record<Failure, string> = {
  github: FAILED,
  held: HELD,
  unavailable: UNAVAILABLE,
};

/**
 * Whether `loaders` have all loaded, or failed, as the story waits for all of them, so that its
 * slides do not change as they come (FR-HIGH-14): while any loads, or GitHub computes it, it waits.
 */
function settled(loaders: Loader<unknown>[]): boolean {
  return loaders.every(({ state }) => !['loading', 'computing'].includes(state().status));
}

/** The data of `state`, once loaded. */
function ready<T>(state: Load<T>): T | undefined {
  return state.status === 'ready' ? state.data : undefined;
}

/** The period that Highlights from `from` to `to` cover, as their panel says it (FR-HIGH-01). */
function covered(
  from: Date | undefined,
  to: Date | undefined,
  now: number,
  sample: boolean,
): string | undefined {
  if (from === undefined || to === undefined) {
    return undefined;
  }
  const dates = period(from, periodEnd(to, now));
  return sample ? `${dates} · ${SAMPLE_DATA_LABEL}` : dates;
}

/**
 * A repository's year in review (FR-HIGH-10, FR-HIGH-11): its Highlights one figure at a time,
 * from what they load, and no more (FR-HIGH-14), ending on their panel.
 */
@Component({
  selector: 'app-repository-review',
  imports: [RepositoryHighlightsPanel, ReviewStyles, Story],
  template: `
    <app-review-styles />
    <app-story
      [name]="data.name()"
      [files]="data.name()"
      [state]="state()"
      [slides]="slides()"
      [period]="period()"
      [close]="close()"
      [path]="path()"
      [failure]="failure()"
      (retried)="highlights.retry()"
    >
      <app-repository-highlights-panel />
    </app-story>
  `,
  host: { style: 'display: contents' },
})
export class RepositoryReview {
  protected readonly data = inject(RepositoryData);
  private readonly clock = inject(Clock);
  private readonly sample = inject(SAMPLE_DATA);
  private readonly links = dashboardLinks();

  protected readonly highlights = this.data.highlights();
  private readonly committers = this.data.committers();
  private readonly hours = this.data.hours();

  protected readonly state = computed(() => {
    if (!settled([this.highlights, this.committers, this.hours])) {
      return 'loading';
    }
    return this.highlights.state().status === 'ready' ? 'ready' : 'failed';
  });

  protected readonly failure = computed(() => {
    const state = this.highlights.state();
    return state.status === 'error' ? FAILURES[state.failure] : '';
  });

  private readonly year = computed(() => ready(this.highlights.state()));
  protected readonly period = computed(() => {
    const year = this.year();
    return covered(year?.from, year?.to, this.clock.now(), this.sample) ?? '';
  });

  protected readonly slides = computed((): Slide[] => {
    const year = this.year();
    if (year === undefined || this.state() !== 'ready') {
      return [];
    }
    return [
      coverSlide(this.data.name(), yearOf(year.from, year.to), this.period() || undefined),
      ...repositorySlides(
        year,
        ready(this.committers.state()),
        ready(this.hours.state()),
      ),
    ];
  });

  protected readonly close = computed(() => this.links.repository(this.data.name(), 'highlights'));
  protected readonly path = computed(() => this.links.repository(this.data.name(), 'review'));
}

/**
 * An organization's year in review (FR-HIGH-10, FR-HIGH-11): its Highlights one figure at a time,
 * from what they load, and no more (FR-HIGH-14), ending on their panel.
 */
@Component({
  selector: 'app-organization-review',
  imports: [OrganizationHighlightsPanel, ReviewStyles, Story],
  template: `
    <app-review-styles />
    <app-story
      [name]="data.displayName()"
      [files]="data.login()"
      [state]="state()"
      [slides]="slides()"
      [period]="period()"
      [close]="close()"
      [path]="path()"
      [failure]="failure()"
      (retried)="highlights.retry()"
    >
      <app-organization-highlights-panel />
    </app-story>
  `,
  host: { style: 'display: contents' },
})
export class OrganizationReview {
  protected readonly data = inject(OrganizationData);
  private readonly clock = inject(Clock);
  private readonly sample = inject(SAMPLE_DATA);
  private readonly links = dashboardLinks();

  protected readonly highlights = this.data.highlights();

  protected readonly state = computed(() => {
    if (!settled([this.highlights])) {
      return 'loading';
    }
    return this.highlights.state().status === 'ready' ? 'ready' : 'failed';
  });

  protected readonly failure = computed(() => {
    const state = this.highlights.state();
    return state.status === 'error' ? FAILURES[state.failure] : '';
  });

  private readonly year = computed(() => ready(this.highlights.state()));
  protected readonly period = computed(() => {
    const year = this.year();
    return covered(year?.from, year?.to, this.clock.now(), this.sample) ?? '';
  });

  protected readonly slides = computed((): Slide[] => {
    const year = this.year();
    if (year === undefined) {
      return [];
    }
    return [
      coverSlide(this.data.displayName(), yearOf(year.from, year.to), this.period() || undefined),
      ...organizationSlides(year),
    ];
  });

  protected readonly close = computed(() =>
    this.links.organization(this.data.login(), 'highlights'),
  );
  protected readonly path = computed(() => this.links.organization(this.data.login(), 'review'));
}
