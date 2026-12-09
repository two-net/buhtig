import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Privacy } from './privacy';

describe('Privacy', () => {
  async function page(): Promise<HTMLElement> {
    TestBed.configureTestingModule({
      imports: [Privacy],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(Privacy);
    fixture.autoDetectChanges();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('is a page of prose below the header, with the search box (UI-03)', async () => {
    const shown = await page();
    expect(shown.querySelector('app-header + main#main .prose h1')?.textContent).toBe('Privacy');
    expect(shown.querySelector('app-header form[role="search"]')).not.toBeNull();
  });

  it('says what BuhTig keeps of visitors and of signed-in users (NFR-PRIV-03)', async () => {
    const headings = [...(await page()).querySelectorAll('main h2')].map((heading) =>
      heading.textContent?.trim(),
    );
    expect(headings).toEqual([
      'Cookies',
      "If you don't sign in",
      'If you sign in',
      'GitHub data',
      'Deleting your data',
    ]);
  });

  it('names the only two cookies BuhTig sets (NFR-PRIV-01)', async () => {
    const cookies = [...(await page()).querySelectorAll('li strong')]
      .map((label) => label.textContent?.trim())
      .filter((label) => label?.startsWith('buhtig_'));
    expect(cookies).toEqual(['buhtig_session', 'buhtig_sign_in']);
  });

  it("says what BuhTig notes in the browser's storage, and that it stays there", async () => {
    const shown = await page();
    const text = shown.querySelector('main')?.textContent?.replace(/\s+/g, ' ');
    // Where single-key shortcuts are turned off.
    expect(shown.querySelector('main a[href="/-/about"]')?.textContent).toBe('About');
    expect(text).toContain("notes in your browser's session storage that it has played");
    expect(text).toContain(
      'If you turn off the single-key shortcuts, such as /, on the About page or in the list of ' +
        "shortcuts, BuhTig notes that in your browser's local storage, so that they stay off. " +
        'That note never leaves your browser either.',
    );
    // FR-HIGH-12, FR-HIGH-13: a year in review, played or not, and its images.
    expect(text).toContain(
      "A dashboard's year in review notes nothing of you: whether you play it, and where you " +
        'stop, stay on the page until you leave it. The image of each of its slides is drawn in ' +
        'your browser, and goes nowhere unless you download it and send it.',
    );
    // FR-DNA-04: whether a Developer DNA includes private contributions.
    expect(text).toContain(
      'If you choose to include private contributions in your Developer DNA, BuhTig notes that ' +
        "in your browser's local storage",
    );
    // FR-SHARE-14: the user's own colors for cards and badges.
    expect(text).toContain(
      "If you choose colors of your own for a summary card in a dashboard's or a comparison's " +
        "Share dialog, BuhTig notes them in your browser's local storage, so that it offers them " +
        'again. The note stays in your browser. BuhTig sees the colors only in the addresses of ' +
        'the cards and badges drawn in them',
    );
  });

  it('says what Explore shows and keeps (FR-EXPL-01, FR-EXPL-03, FR-EXPL-05)', async () => {
    const shown = await page();
    const text = shown.querySelector('main')?.textContent?.replace(/\s+/g, ' ');
    expect(shown.querySelector('main a[href="/-/explore"]')?.textContent).toBe('Explore');
    expect(text).toContain('It lists repositories, never who opened them, and counts no views.');
    expect(text).toContain("keeps the name of each day's repository for 30 days");
    expect(text).toContain('a private BuhTig has no Explore at all');
  });

  it("says that the demo's sample data is made up in the browser, and sent to no one (FR-DEMO-03)", async () => {
    const shown = await page();
    const text = shown.querySelector('main')?.textContent?.replace(/\s+/g, ' ');
    expect(shown.querySelector('main a[href="/-/demo"]')?.textContent).toBe('demo');
    expect(text).toContain('None of it comes from GitHub, and none of it goes to BuhTig');
  });

  it('says what a Developer DNA keeps, and what its shared card shows (FR-DNA-06, FR-SHARE-22)', async () => {
    const shown = await page();
    const text = shown.querySelector('main')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Your Developer DNA. If you open your Developer DNA');
    expect(text).toContain('Only you are shown it.');
    expect(text).toContain(
      'Your shared DNA card. If you share the card of your Developer DNA, what it shows',
    );
    expect(text).toContain('It names none of your repositories.');
    expect(text).toContain('until you stop sharing it or delete your data');
  });

  it('says what a profile keeps, and what a published one shows (FR-PROF-08, FR-PROF-09)', async () => {
    const shown = await page();
    const text = shown.querySelector('main')?.textContent?.replace(/\s+/g, ' ');
    expect(text).toContain('Your profile. If you open your profile');
    expect(text).toContain('Only you are shown it, unless you publish it.');
    expect(text).toContain(
      'Your published profile. If you publish your profile, what it shows of your public ' +
        'activity alone',
    );
    expect(text).toContain('until you stop publishing it or delete your data');
    expect(shown.querySelector('main a[href="/-/me"]')?.textContent).toBe('your profile');
  });

  it('says where to delete it all, and where to revoke access on GitHub (FR-PERS-04)', async () => {
    const links = [...(await page()).querySelectorAll('main a')].map((link) => [
      link.textContent?.trim(),
      link.getAttribute('href'),
    ]);
    expect(links).toContainEqual(['Settings', '/-/settings']);
    expect(links).toContainEqual([
      'Review your authorized apps on GitHub',
      'https://github.com/settings/applications',
    ]);
  });
});
