import { Injectable, signal } from '@angular/core';

/**
 * The view that a dashboard's tab shows, as its URL keeps it (FR-NAV-07), for a link to the page
 * to open the same view (FR-SHARE-06). A dashboard provides it to its tabs.
 */
@Injectable()
export class TabView {
  /** The query string of the view, such as `?q=api&language=Rust`, or none. */
  readonly query = signal('');
}
