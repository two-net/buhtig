import { Component, ElementRef, computed, inject, signal, viewChild } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { of, scan, switchMap } from 'rxjs';
import { RepositoryData } from '../dashboard/data';
import { Resources } from '../dashboard/resources';
import { Checks, NOT_CHECKED_YET, checking } from '../dependencies/checks';
import { PackageDownloads } from '../dependencies/downloads';
import { PackageRow, knownOf, packagesOf, uncheckedIn, vulnerableIn } from '../dependencies/list';
import {
  ABOUT_DOWNLOADS,
  ACROSS_VERSIONS,
  CHECKING,
  COULD_NOT_CHECK,
  DEPENDENCIES,
  DIRECT_DEPENDENCIES,
  FROM_ADVISORIES,
  NAMED,
  NOT_CHECKED_VERSIONS,
  NO_DEPENDENCIES,
  NO_PACKAGES_IN_FILES,
  NO_REPORT,
  OF_FILES,
  OF_REPOSITORY,
  PACKAGES,
  RANGES,
  SIGN_IN,
  SIGN_IN_TO_READ_IT,
  TRY_AGAIN,
  VULNERABLE,
  fromFiles,
  lookedUp,
  lookingUp,
  missingFrom,
  noFiles,
  notDirect,
  showAll,
} from '../dependencies/messages';
import { PackageList } from '../dependencies/packages';
import { exactNumber } from '../format/format';
import { Icon } from '../icon/icon';
import { signInUrl } from '../session/session';
import { Load, Loader, emptyWhen } from '../widget/load';
import { Loaded, Widget } from '../widget/widget';

/**
 * A repository's Dependencies tab (FR-DEP-09): the packages that it depends on, with their
 * versions, licenses and known vulnerabilities, as its organization's tab lists those of many.
 * Once its report has come, it has the server look up GitHub's advisories of them (FR-DEP-06).
 * It can save them as CSV or SPDX (FR-DEP-08). Where GitHub gave no report, it says which of the
 * repository's own files they are from (FR-DEP-10).
 *
 * A visitor sees them once someone who signed in has read them, and is asked to sign in
 * otherwise (FR-DEP-04).
 */
@Component({
  selector: 'app-repository-dependencies-tab',
  imports: [Icon, Loaded, PackageDownloads, PackageList, Widget],
  templateUrl: './dependencies.html',
  styleUrl: '../dependencies/tab.css',
})
export class RepositoryDependenciesTab {
  protected readonly data = inject(RepositoryData);
  private readonly resources = inject(Resources);
  private readonly router = inject(Router);

  private readonly progress = viewChild<ElementRef<HTMLElement>>('progress');

  private readonly read = this.data.dependencies();
  /** What GitHub's report tells, empty without one, or `undefined` for a visitor when not held. */
  protected readonly report = emptyWhen(this.read, (found) => found?.packages.length === 0);
  private readonly found = computed(() => {
    const state = this.read.state();
    return state.status === 'ready' ? state.data : undefined;
  });
  /** Why there is nothing to list. */
  protected readonly nothing = computed(() => {
    const found = this.found();
    if (found?.files) {
      return found.available ? NO_PACKAGES_IN_FILES : noFiles(found.files);
    }
    return found?.available === false ? NO_REPORT : NO_DEPENDENCIES;
  });
  /** What the packages are, once there are any. */
  protected readonly summary = computed(() =>
    this.rows().length === 0 ? undefined : this.found()?.files ? OF_FILES : OF_REPOSITORY,
  );

  /** How many times the advisories have been asked for again. */
  private readonly attempts = signal(0);
  /** The packages to look up, each time they have been read or are to be tried again. */
  private readonly toCheck = computed(() => {
    this.attempts();
    return { packages: this.found()?.packages ?? [] };
  });

  /** What is known of the packages' vulnerabilities. */
  protected readonly checks = toSignal(
    toObservable(this.toCheck).pipe(
      switchMap(({ packages }) => {
        if (packages.length === 0) {
          return of(NOT_CHECKED_YET);
        }
        const [owner, repo] = this.data.name().split('/');
        return checking(this.resources.repositoryAdvisories(owner, repo), (advisories) =>
          // By the name that the server gives it, if it looked the packages up.
          knownOf(
            advisories,
            advisories.repositories.slice(0, 1).map((name) => ({ name, path: '', packages })),
          ),
        );
      }),
      scan(
        (checks: Checks, change: Partial<Checks>) => ({ ...checks, ...change }),
        NOT_CHECKED_YET,
      ),
    ),
    { initialValue: NOT_CHECKED_YET },
  );

  protected readonly rows = computed(() => {
    const name = this.data.name();
    const { known, checking } = this.checks();
    const packages = this.found()?.packages ?? [];
    return packagesOf(
      [{ name: name.slice(name.indexOf('/') + 1), path: `/${name}`, packages }],
      known,
      checking,
    );
  });
  protected readonly direct = computed(
    () => this.rows().filter(({ direct }) => direct === true).length,
  );
  protected readonly indirect = computed(
    () => this.rows().filter(({ direct }) => direct === false).length,
  );
  protected readonly vulnerable = computed(() => vulnerableIn(this.rows()));
  protected readonly unchecked = computed(() => uncheckedIn(this.rows()));

  /** The packages, for the widgets that show them once they are read. */
  protected readonly packages: Loader<PackageRow[]> = {
    state: computed((): Load<PackageRow[]> => ({ status: 'ready', data: this.rows() })),
    retry: () => this.read.retry(),
  };

  protected readonly status = computed(() =>
    this.checks().checking
      ? lookingUp(this.rows().length)
      : lookedUp(
          this.rows().length,
          this.checks().known ? this.vulnerable() : undefined,
          this.unchecked(),
        ),
  );

  protected checkAgain(): void {
    this.attempts.update((count) => count + 1);
    // The button goes, and the focus with it.
    this.progress()?.nativeElement.focus();
  }

  /** Where signing in starts, to come back to the tab (FR-AUTH-05). */
  protected signIn(): string {
    return signInUrl(this.router.url);
  }

  protected readonly exactNumber = (value: number) => exactNumber(value);
  protected readonly fromFiles = fromFiles;
  protected readonly missingFrom = missingFrom;
  protected readonly notDirect = notDirect;
  protected readonly showAll = showAll;
  protected readonly ABOUT_DOWNLOADS = ABOUT_DOWNLOADS;
  protected readonly ACROSS_VERSIONS = ACROSS_VERSIONS;
  protected readonly CHECKING = CHECKING;
  protected readonly COULD_NOT_CHECK = COULD_NOT_CHECK;
  protected readonly DEPENDENCIES = DEPENDENCIES;
  protected readonly DIRECT_DEPENDENCIES = DIRECT_DEPENDENCIES;
  protected readonly FROM_ADVISORIES = FROM_ADVISORIES;
  protected readonly NAMED = NAMED;
  protected readonly NOT_CHECKED_VERSIONS = NOT_CHECKED_VERSIONS;
  protected readonly PACKAGES = PACKAGES;
  protected readonly RANGES = RANGES;
  protected readonly SIGN_IN = SIGN_IN;
  protected readonly SIGN_IN_TO_READ_IT = SIGN_IN_TO_READ_IT;
  protected readonly TRY_AGAIN = TRY_AGAIN;
  protected readonly VULNERABLE = VULNERABLE;
}
