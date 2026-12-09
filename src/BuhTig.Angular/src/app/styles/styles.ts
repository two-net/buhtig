import { Component, ViewEncapsulation } from '@angular/core';

// The styles that only some pages need, as classes for the whole page, apart from those of
// src/styles.css, so that they come with those pages' code rather than with the home page's
// (NFR-PERF-01). Each page that needs them shows one of these, which shows nothing else.

/**
 * The styles of dashboards: their layout, boxes, widgets, stat cards, charts and lists, the
 * dialogs that share them and compare them, their Highlights, comparisons, streaks, Roast or
 * toast, and personalities.
 */
@Component({
  selector: 'app-dashboard-styles',
  template: '',
  styleUrls: [
    './dashboard.css',
    './dialog.css',
    './share.css',
    './notice.css',
    './stats.css',
    './charts.css',
    './lists.css',
    './sidebar.css',
    './highlights.css',
    './compare.css',
    './lines.css',
    './streaks.css',
    './roast.css',
    './personality.css',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class DashboardStyles {}

/** The styles of the signed-in home page. */
@Component({
  selector: 'app-home-styles',
  template: '',
  styleUrls: ['./home.css'],
  encapsulation: ViewEncapsulation.None,
})
export class HomeStyles {}

/**
 * The styles of a Developer DNA's page and of a shared card's: those of pages, with the widgets,
 * stat cards, charts and personality of dashboards, the choices of Share, and their own.
 */
@Component({
  selector: 'app-dna-styles',
  template: '',
  styleUrls: [
    './pages.css',
    './notice.css',
    './dashboard.css',
    './stats.css',
    './charts.css',
    './sidebar.css',
    './highlights.css',
    './personality.css',
    './share.css',
    './dna.css',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class DnaStyles {}

/**
 * The styles of a profile's page, its user's own and one published (§4.25): those of pages, with
 * the widgets, stat cards, charts, lists and Highlights of dashboards, the choices of Share, and
 * their own.
 */
@Component({
  selector: 'app-profile-styles',
  template: '',
  styleUrls: [
    './pages.css',
    './notice.css',
    './dashboard.css',
    './stats.css',
    './charts.css',
    './lists.css',
    './highlights.css',
    './streaks.css',
    './share.css',
    './profile.css',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class ProfileStyles {}

/** The styles of Settings, its dialog, and the pages of prose. */
@Component({
  selector: 'app-page-styles',
  template: '',
  styleUrls: ['./pages.css', './dialog.css', './notice.css'],
  encapsulation: ViewEncapsulation.None,
})
export class PageStyles {}

/**
 * The styles of Explore's page (§4.26): those of pages, with the lists and the skeletons of
 * dashboards, Share's dialog and choices, and their own.
 */
@Component({
  selector: 'app-explore-styles',
  template: '',
  styleUrls: [
    './pages.css',
    './notice.css',
    './dashboard.css',
    './lists.css',
    './dialog.css',
    './share.css',
    './explore.css',
  ],
  encapsulation: ViewEncapsulation.None,
})
export class ExploreStyles {}
