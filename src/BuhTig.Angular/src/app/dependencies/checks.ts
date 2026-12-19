import { Observable, map } from 'rxjs';
import { Advisories } from '../dashboard/resources';
import { loading } from '../widget/load';
import { Known } from './list';

/** What is known of the vulnerabilities of the packages read, and whether that is all of it. */
export interface Checks {
  known: Known | undefined;
  /** Whether they are being looked up, or wait for packages still being read. */
  checking: boolean;
  failed: boolean;
}

export const NOT_CHECKED_YET: Checks = { known: undefined, checking: true, failed: false };

/**
 * What changes of `Checks` as `advisories` are looked up, of which `knownOf` tells what is
 * known. What was known before stays until then, and when it fails.
 */
export function checking(
  advisories: Observable<Advisories>,
  knownOf: (advisories: Advisories) => Known,
): Observable<Partial<Checks>> {
  return loading(advisories).pipe(
    map((state): Partial<Checks> => {
      switch (state.status) {
        case 'ready':
          return { known: knownOf(state.data), checking: false, failed: false };
        case 'error':
          return { checking: false, failed: true };
        default:
          return { checking: true, failed: false };
      }
    }),
  );
}
