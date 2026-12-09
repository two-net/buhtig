import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { CharacterKeys } from '../keys/character-keys';
import { About } from './about';

describe('About', () => {
  let fixture: ComponentFixture<About>;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      imports: [About],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    fixture = TestBed.createComponent(About);
    await fixture.whenStable();
  });

  afterEach(() => {
    localStorage.clear();
  });

  const element = () => fixture.nativeElement as HTMLElement;
  const box = () => element().querySelector<HTMLInputElement>('main input[type="checkbox"]')!;

  it('is a page of prose below the header, with the search box (UI-03)', () => {
    expect(element().querySelector('app-header + main#main .prose h1')?.textContent).toBe(
      'About BuhTig',
    );
    expect(element().querySelector('app-header form[role="search"]')).not.toBeNull();
  });

  it("says that BuhTig is not GitHub's (UI-08)", () => {
    expect(element().querySelector('main')?.textContent).toContain(
      'It is not affiliated with or endorsed by GitHub.',
    );
  });

  it('lists the keys that BuhTig answers to, by where they work (FR-KEY-04)', () => {
    const headings = [...element().querySelectorAll('main app-key-list h3')].map(
      (heading) => heading.textContent,
    );
    expect(headings).toEqual([
      'Anywhere',
      'In the search box',
      "On a repository's dashboard",
      "On an organization's dashboard",
      'In a chart',
      'In a year in review',
      'In the command palette',
    ]);
    const anywhere = [...element().querySelectorAll('main app-key-list section')][0];
    expect([...anywhere.querySelectorAll('kbd')].map((key) => key.textContent)).toEqual([
      'Ctrl',
      'K',
      '?',
      '/',
    ]);
  });

  it('turns single-key shortcuts off and on again (FR-KEY-06, WCAG 2.1.4)', async () => {
    const keys = TestBed.inject(CharacterKeys);
    expect(box().closest('label')?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Use single-key shortcuts: /, ? and g then a letter',
    );
    expect(box().checked).toBe(true);

    box().click();
    await fixture.whenStable();
    expect(keys.enabled()).toBe(false);
    expect(element().querySelector('main app-key-list')?.textContent).toContain(
      'Single-key shortcuts are off',
    );

    box().click();
    await fixture.whenStable();
    expect(keys.enabled()).toBe(true);
  });

  it('shows single-key shortcuts as off once they have been turned off', async () => {
    TestBed.inject(CharacterKeys).set(false);
    const again = TestBed.createComponent(About);
    await again.whenStable();
    expect(
      (again.nativeElement as HTMLElement).querySelector<HTMLInputElement>('main input')!.checked,
    ).toBe(false);
  });

  it('says what Explore shows, of this BuhTig alone (FR-EXPL-01)', () => {
    const main = element().querySelector('main')!;
    expect(main.querySelector('a[href="/-/explore"]')?.textContent).toBe('Explore');
    expect(main.textContent?.replace(/\s+/g, ' ')).toContain(
      'It shows what is busy here, not on GitHub as a whole.',
    );
  });

  it('offers no playful mode to turn on, as its touches are always there', () => {
    expect(element().querySelectorAll('main input[type="checkbox"]')).toHaveLength(1);
    expect(element().querySelector('main')?.textContent).not.toContain('Playful mode');
  });
});
