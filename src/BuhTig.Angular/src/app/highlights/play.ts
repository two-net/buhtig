import {
  Component,
  ElementRef,
  Injectable,
  afterNextRender,
  inject,
  input,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../icon/icon';
import { PLAY_REVIEW } from './messages';

/**
 * Whether Highlights are shown as their year in review closes (FR-HIGH-10), so that they give
 * focus back to the link that opened it, as the page would not move it within a dashboard.
 */
@Injectable({ providedIn: 'root' })
export class LeavingReview {
  private leaving = false;

  /** Notes that the year in review closes for its Highlights. */
  leave(): void {
    this.leaving = true;
  }

  /** Whether the year in review has just closed, once: asking again says no. */
  take(): boolean {
    const leaving = this.leaving;
    this.leaving = false;
    return leaving;
  }
}

/**
 * The link of Highlights to their year in review, their story one figure at a time (FR-HIGH-10),
 * outside their panel, so that a screenshot of the panel shows none of it. Back from the story,
 * it takes focus again.
 */
@Component({
  selector: 'app-play-review',
  imports: [Icon, RouterLink],
  template: `
    <p class="hl-play">
      <a #anchor class="btn" [routerLink]="link()"><app-icon name="play" />{{ PLAY_REVIEW }}</a>
    </p>
  `,
})
export class PlayReview {
  /** The path of the year in review. */
  readonly link = input.required<string>();

  private readonly anchor = viewChild.required<ElementRef<HTMLAnchorElement>>('anchor');

  constructor() {
    if (inject(LeavingReview).take()) {
      afterNextRender(() => this.anchor().nativeElement.focus());
    }
  }

  protected readonly PLAY_REVIEW = PLAY_REVIEW;
}
