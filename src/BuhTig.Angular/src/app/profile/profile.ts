import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NEVER, catchError, throwError } from 'rxjs';
import { Center } from '../center/center';
import { staleData } from '../dashboard/messages';
import { PrivateWork } from '../dna/private';
import { Clock } from '../format/clock';
import { relativeTime } from '../format/format';
import { Header } from '../header/header';
import { Icon } from '../icon/icon';
import { Session, signInUrl } from '../session/session';
import { ProfileStyles } from '../styles/styles';
import { TipHost } from '../tip/tip';
import { Toasts } from '../toast/toasts';
import { load } from '../widget/load';
import { ProfileClient, TokenProblem } from './client';
import {
  FAILED,
  HELD,
  INTRO,
  LOADING,
  PARTIAL,
  PRIVATE_HELP,
  PRIVATE_WORK,
  PROFILE,
  SEE_DNA,
  SIGN_IN_FIRST,
  SIGN_IN_TO_SEE,
  TOKEN_NONE,
  TOKEN_REJECTED,
  TRY_AGAIN,
  UNAVAILABLE,
  asOf,
  restrictedText,
} from './messages';
import { ProfilePublish } from './publish';
import { ProfileYear } from './year';

// A published profile's page comes in the same chunk, which both pages need most of.
export { PublishedProfilePage } from './published';

/** Where the page is. */
const PATH = '/-/me';

/**
 * The signed-in user's profile, at `/-/me` (§4.25): their last 52 weeks on GitHub as a year in
 * review, in the manner of Highlights, with their passport (FR-PROF-01), and publishing it
 * (FR-PROF-09). It is only ever the user's own, and visitors are asked to sign in.
 *
 * It is of public activity, unless a user with a valid personal access token chooses to count
 * their private contributions too, as on their Developer DNA, with the same choice (FR-PROF-07).
 * When GitHub rejects the token, the page says so, and shows public activity alone.
 */
@Component({
  selector: 'app-profile',
  imports: [Center, Header, Icon, ProfilePublish, ProfileStyles, ProfileYear, RouterLink, TipHost],
  templateUrl: './profile.html',
})
export class ProfilePage {
  private readonly session = inject(Session);
  private readonly client = inject(ProfileClient);
  private readonly clock = inject(Clock);
  private readonly toasts = inject(Toasts);
  protected readonly privateWork = inject(PrivateWork);

  protected readonly user = this.session.user;
  protected readonly signIn = signInUrl(PATH);
  protected readonly path = PATH;

  /**
   * The profile, asked for once a user is known to be signed in, and never for a visitor, and
   * again whenever they choose to count private work or not.
   */
  private readonly profile = load(() =>
    !this.user()
      ? NEVER
      : this.client.read(this.privateWork.asked()).pipe(
          catchError((error: unknown) => {
            if (error instanceof TokenProblem) {
              this.tokenFailed(error);
            }
            return throwError(() => error);
          }),
        ),
  );

  protected readonly state = this.profile.state;
  protected readonly reading = computed(() => {
    const state = this.state();
    return state.status === 'ready' ? state.data : undefined;
  });

  /** Why the profile failed to load, in words. */
  protected readonly failed = computed(() => {
    const state = this.state();
    if (state.status !== 'error') {
      return undefined;
    }
    return state.failure === 'held' ? HELD : state.failure === 'unavailable' ? UNAVAILABLE : FAILED;
  });

  /** When it was read. */
  protected readonly fetched = computed(() => {
    const reading = this.reading();
    return reading ? new Date(reading.fetched_at) : undefined;
  });

  /** How long ago it was read, if it is saved data (FR-DATA-05). */
  protected readonly staleAge = computed(() => {
    const reading = this.reading();
    return reading?.stale
      ? relativeTime(new Date(reading.fetched_at), this.clock.now())
      : undefined;
  });

  /**
   * Takes note that private work could not be read: the token is no longer valid, so that the
   * profile is asked again of public activity alone, and the user is told why.
   */
  private tokenFailed(problem: TokenProblem): void {
    const token = this.session.token();
    if (token) {
      this.session.setToken({ ...token, status: 'invalid' });
    }
    this.toasts.show(problem.kind === 'rejected' ? TOKEN_REJECTED : TOKEN_NONE, 'alert');
  }

  protected retry(): void {
    this.profile.retry();
  }

  protected togglePrivate(event: Event): void {
    this.privateWork.set((event.target as HTMLInputElement).checked);
  }

  protected readonly asOf = asOf;
  protected readonly restrictedText = restrictedText;
  protected readonly staleData = staleData;
  protected readonly INTRO = INTRO;
  protected readonly LOADING = LOADING;
  protected readonly PARTIAL = PARTIAL;
  protected readonly PRIVATE_HELP = PRIVATE_HELP;
  protected readonly PRIVATE_WORK = PRIVATE_WORK;
  protected readonly PROFILE = PROFILE;
  protected readonly SEE_DNA = SEE_DNA;
  protected readonly SIGN_IN_FIRST = SIGN_IN_FIRST;
  protected readonly SIGN_IN_TO_SEE = SIGN_IN_TO_SEE;
  protected readonly TRY_AGAIN = TRY_AGAIN;
}
