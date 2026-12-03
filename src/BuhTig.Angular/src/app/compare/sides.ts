import { Signal, computed, effect, inject, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { map, of, switchMap } from 'rxjs';
import { Resources, Summary } from '../dashboard/resources';
import { Followed, followSummary } from '../dashboard/summary';
import { Announcer } from '../live/announcer';
import { Resource, dashboardPath } from '../search/parse';
import { comparisonIncomplete, comparisonLoaded } from './messages';
import { comparisonPath } from './route';

/** One side of a comparison, as `followSides` follows it. */
export interface Side {
  /** The resource, as the URL names it. */
  readonly resource: Signal<Resource>;
  readonly summary: Signal<Summary | undefined>;
  /** Its name as GitHub spells it, once BuhTig knows, or else as the URL has it. */
  readonly name: Signal<string>;
  /**
   * What the account of an organization that GitHub says is not there is, once BuhTig knows: a
   * user's, which has no dashboard (FR-SRCH-06), or else `unknown`. `undefined` until then, and
   * for a side that is there.
   */
  readonly account: Signal<'user' | 'organization' | 'unknown' | undefined>;
  /** Whether the side shows its resource, rather than why it cannot (FR-COMP-07). */
  readonly shown: Signal<boolean>;
  /** Asks for the side again, as after a failure. */
  retry(): void;
}

/** The two sides of a comparison, and whether to compare them. */
export interface Sides {
  readonly sides: readonly [Side, Side];
  /** Whether both sides turned out to be one, as when one was renamed into the other. */
  readonly same: Signal<boolean>;
  /** Whether both sides show their resources, two of them, so that their figures compare. */
  readonly both: Signal<boolean>;
}

/**
 * Follows the two sides of a comparison, `first` and `second`, as the URL names them, each as its
 * dashboard follows it, and from the same cache (FR-COMP-08): but not into a signed-in user's
 * history (FR-PERS-01). Called where `inject` works, as in a field's initializer.
 *
 * Once it knows how GitHub spells a side's names, the comparison moves there, in place of the URL
 * it was opened at, unless both sides turn out to be one (FR-COMP-01). Once both sides have
 * loaded, or failed to, assistive technology is told, once for both.
 */
export function followSides(first: Signal<Resource>, second: Signal<Resource>): Sides {
  const router = inject(Router);
  const announcer = inject(Announcer);
  const resources = inject(Resources);

  const asked = [first, second] as const;
  const followed: Followed[] = [];
  /** The path of the dashboard of side `index`, as GitHub spells it once BuhTig knows. */
  const known = (index: number) =>
    followed[index]?.summary()?.path ?? dashboardPath(asked[index]());
  /** Where the comparison is, with side `index` at `path`, unless both sides are one. */
  const at = (index: number) => (path: string) => {
    const paths = index === 0 ? [path, known(1)] : [known(0), path];
    return paths[0].toLowerCase() === paths[1].toLowerCase()
      ? router.url.split(/[?#]/)[0]
      : comparisonPath(paths[0], paths[1]);
  };
  followed.push(
    followSummary(first, at(0), { record: false, announce: false }),
    followSummary(second, at(1), { record: false, announce: false }),
  );

  const sides = asked.map((resource, index): Side => {
    const summary = followed[index].summary;
    const account = toSignal(
      toObservable(
        computed(() => {
          const current = resource();
          return summary()?.notFound && current.kind === 'organization' ? current.org : undefined;
        }),
      ).pipe(
        switchMap((name) =>
          name === undefined
            ? of(undefined)
            : resources.accountType(name).pipe(map((type) => type ?? ('unknown' as const))),
        ),
      ),
      { initialValue: undefined },
    );
    return {
      resource,
      summary,
      name: computed(() => (summary()?.path ?? dashboardPath(resource())).slice(1)),
      account,
      shown: computed(() => {
        const known = summary();
        return (
          known !== undefined &&
          !known.invalid &&
          !known.notFound &&
          !known.failure &&
          !known.denied &&
          (known.repository ?? known.organization) !== undefined
        );
      }),
      retry: () => followed[index].retry(),
    };
  }) as unknown as readonly [Side, Side];

  const same = computed(() => {
    const [a, b] = sides.map((side) => side.summary()?.path?.toLowerCase());
    return a !== undefined && a === b;
  });
  const both = computed(() => sides[0].shown() && sides[1].shown() && !same());

  // Once for each pair of resources, once both have settled: loaded, or not to be shown.
  const settled = computed(() =>
    sides.every((side) => {
      const known = side.summary();
      return (
        known !== undefined &&
        (!known.notFound || side.resource().kind === 'repository' || side.account() !== undefined)
      );
    }),
  );
  let announced: string | undefined;
  effect(() => {
    const pair = asked.map((resource) => dashboardPath(resource()).toLowerCase()).join('...');
    if (!settled() || announced === pair) {
      return;
    }
    announced = pair;
    const [a, b] = sides.map((side) => side.name());
    const message = both() ? comparisonLoaded(a, b) : comparisonIncomplete(a, b);
    untracked(() => announcer.announce(message));
  });

  return { sides, same, both };
}
