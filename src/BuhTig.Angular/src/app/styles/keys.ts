import { Component, ViewEncapsulation } from '@angular/core';

/**
 * The styles of the keyboard's dialogs, the command palette and the list of shortcuts, which may
 * open over any page, the home pages too, which bring no dialog's styles of their own. Apart from
 * the others of styles.ts, so that the palette's code loads only these as it first opens
 * (NFR-PERF-02).
 */
@Component({
  selector: 'app-key-styles',
  template: '',
  styleUrls: ['./dialog.css', './keys.css'],
  encapsulation: ViewEncapsulation.None,
})
export class KeyStyles {}
