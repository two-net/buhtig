import { Routes } from '@angular/router';
import { Home } from './home/home';
import { organizationMatcher, repositoryMatcher } from './dashboard/tabs';
import { organizationTitle, repositoryTitle } from './dashboard/titles';
import { TITLES } from './messages';

/**
 * A dashboard: most of the app, and none of the home page's, so that the home page comes quickly
 * (NFR-PERF-01). Each page loads it ahead of need once it has settled, so that it opens at once
 * (NFR-PERF-04), from the search box as from a link.
 */
const repository = () =>
  import('./dashboard/repository').then((module) => module.RepositoryDashboard);
const organization = () =>
  import('./dashboard/organization').then((module) => module.OrganizationDashboard);

const notFound = () => import('./not-found/not-found').then((module) => module.NotFound);

export const routes: Routes = [
  { path: '', component: Home, title: TITLES.home },
  // BuhTig's own pages. No account name starts with a hyphen, so none is a dashboard's
  // (FR-NAV-03). Those that the home page links to come as they are opened.
  {
    path: '-',
    children: [
      {
        path: 'about',
        loadComponent: () => import('./about/about').then((module) => module.About),
        title: TITLES.about,
      },
      {
        path: 'privacy',
        loadComponent: () => import('./privacy/privacy').then((module) => module.Privacy),
        title: TITLES.privacy,
      },
      {
        path: 'settings',
        loadComponent: () => import('./settings/settings').then((module) => module.Settings),
        title: TITLES.settings,
      },
      // The signed-in user's own Developer DNA (FR-DNA-01), and a card of one, shared at a link
      // that no one can guess (FR-SHARE-22). Their file names name their chunks, which the
      // server preloads.
      {
        path: 'me/dna',
        loadComponent: () => import('./dna/dna').then((module) => module.DnaPage),
        title: TITLES.dna,
      },
      {
        path: 'dna/:id',
        loadComponent: () => import('./dna/shared-dna').then((module) => module.SharedDna),
        title: TITLES.dna,
      },
      // The signed-in user's own profile (FR-PROF-01), and one that its user published at their
      // login (FR-PROF-10), in one chunk, named by the file name, which the server preloads.
      {
        path: 'me',
        loadComponent: () => import('./profile/profile').then((module) => module.ProfilePage),
        title: TITLES.profile,
      },
      {
        path: 'u/:login',
        loadComponent: () =>
          import('./profile/profile').then((module) => module.PublishedProfilePage),
        title: TITLES.published,
      },
      // The public repositories opened on this BuhTig, and the repository of the day
      // (FR-EXPL-01), whose chunk the file name names, which the server preloads.
      {
        path: 'explore',
        loadComponent: () => import('./explore/explore').then((module) => module.ExplorePage),
        title: TITLES.explore,
      },
      // Where private mode sends visitors, to sign in and come back (FR-ACC-03).
      {
        path: 'sign-in',
        loadComponent: () => import('./sign-in/sign-in').then((module) => module.SignIn),
        title: TITLES.signIn,
      },
      // Where sign-in ends when it does not sign the user in (FR-AUTH-08).
      {
        path: 'not-allowed',
        loadComponent: () => import('./sign-in/not-allowed').then((module) => module.NotAllowed),
        title: TITLES.notAllowed,
      },
      {
        path: 'sign-in-failed',
        loadComponent: () => import('./sign-in/failed').then((module) => module.SignInFailed),
        title: TITLES.signInFailed,
      },
      // Two repositories, or two organizations, side by side (FR-COMP-01), with their routes in
      // their chunk, which the server preloads. What they do not match is not found.
      {
        path: 'compare',
        loadChildren: () => import('./compare/compare').then((module) => module.COMPARISON_ROUTES),
      },
      // The dashboards again, on sample data made up in the browser (FR-DEMO-02), with their
      // routes in their chunk. Only the sample's names are dashboards there.
      {
        path: 'demo',
        loadChildren: () => import('./demo/routes').then((module) => module.DEMO_ROUTES),
      },
      { path: '**', loadComponent: notFound, title: TITLES.notFound },
    ],
  },
  // A dashboard and its tabs, at the paths of the matching pages on GitHub (FR-NAV-01). Moving
  // between tabs keeps the dashboard, and what it has loaded.
  {
    matcher: organizationMatcher,
    loadComponent: organization,
    title: organizationTitle(),
    data: { preload: true },
  },
  {
    matcher: repositoryMatcher,
    loadComponent: repository,
    title: repositoryTitle(),
    data: { preload: true },
  },
  // Other paths below a dashboard are the server's to redirect, before the app loads.
  { path: '**', loadComponent: notFound, title: TITLES.notFound },
];
