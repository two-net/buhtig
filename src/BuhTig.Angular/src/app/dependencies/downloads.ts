import { DOCUMENT } from '@angular/common';
import { Component, inject, input } from '@angular/core';
import { Clock } from '../format/clock';
import { Icon } from '../icon/icon';
import { Coverage, csvOf, documentId, fileName, save, spdxOf } from './export';
import { PackageRow } from './list';
import { DOWNLOAD_CSV, DOWNLOAD_SPDX } from './messages';

/** The buttons that save the packages that a Dependencies tab has read (FR-DEP-08). */
@Component({
  selector: 'app-package-downloads',
  imports: [Icon],
  template: `
    <button
      type="button"
      class="btn sm"
      [attr.aria-disabled]="ready() ? null : true"
      (click)="csv()"
    >
      <app-icon name="download" />{{ DOWNLOAD_CSV }}
    </button>
    <button
      type="button"
      class="btn sm"
      [attr.aria-disabled]="ready() ? null : true"
      (click)="spdx()"
    >
      <app-icon name="download" />{{ DOWNLOAD_SPDX }}
    </button>
  `,
  styles: ':host { display: contents; }',
})
export class PackageDownloads {
  private readonly clock = inject(Clock);
  private readonly document = inject(DOCUMENT);

  readonly rows = input.required<PackageRow[]>();
  /** What the rows are of, which the files say. */
  readonly covers = input.required<Coverage>();
  /** Whether nothing more is on its way, so that a file holds all that was asked for. */
  readonly ready = input.required<boolean>();

  protected csv(): void {
    if (this.ready()) {
      const name = fileName(this.covers(), 'csv');
      save(this.document, csvOf(this.rows()), 'text/csv;charset=utf-8', name);
    }
  }

  protected spdx(): void {
    if (this.ready()) {
      const made = spdxOf(this.rows(), this.covers(), new Date(this.clock.now()), documentId());
      save(this.document, made, 'application/json', fileName(this.covers(), 'spdx.json'));
    }
  }

  protected readonly DOWNLOAD_CSV = DOWNLOAD_CSV;
  protected readonly DOWNLOAD_SPDX = DOWNLOAD_SPDX;
}
