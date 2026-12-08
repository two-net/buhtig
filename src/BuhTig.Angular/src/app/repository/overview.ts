import { Component, inject } from '@angular/core';
import { RepositoryRoast } from '../roast/repository';
import { RoastOrToast } from '../roast/tone';
import { RepositoryActivity } from './activity';
import { RepositoryCommits } from './commits';
import { RepositoryRecentIssues } from './issues';
import { RepositoryPulse } from './pulse';
import { RepositorySidebar } from './sidebar';

/**
 * A repository's Overview tab: its stat cards, commit activity, 5 latest commits and 6 issues and
 * pull requests that changed last, with what else it shows beside them. Atop them, in playful
 * mode, Roast or toast, once it is turned on (FR-ROAST-01), or in any mode, as a link that shares
 * it opens it (FR-ROAST-08).
 */
@Component({
  selector: 'app-repository-overview',
  imports: [
    RepositoryActivity,
    RepositoryCommits,
    RepositoryPulse,
    RepositoryRecentIssues,
    RepositoryRoast,
    RepositorySidebar,
  ],
  template: `
    <div class="layout">
      <div class="stack-v">
        @if (roast()) {
          <app-repository-roast />
        }
        <app-repository-pulse />
        <app-repository-activity />
        <app-repository-commits [limit]="5" [footer]="true" />
        <app-repository-recent-issues />
      </div>
      <app-repository-sidebar />
    </div>
  `,
})
export class RepositoryOverview {
  protected readonly roast = inject(RoastOrToast).shown;
}
