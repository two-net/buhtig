import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Stamp } from './client';
import { OWN, UNDATED, firstOn, showAll } from './messages';
import { FIRST_STAMPS, Passport, stampArt } from './passport';

/** `count` stamps, of repositories named in order. */
function stamps(count: number): Stamp[] {
  return Array.from({ length: count }, (_, index) => ({
    name: `octo/repo-${index}`,
    language: index % 2 ? 'Rust' : null,
    first: `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
    contributions: index + 1,
    own: false,
  }));
}

describe('Passport (FR-PROF-06)', () => {
  let fixture: ComponentFixture<Passport>;

  async function show(shown: Stamp[]): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    fixture = TestBed.createComponent(Passport);
    fixture.componentRef.setInput('stamps', shown);
    fixture.autoDetectChanges();
    await fixture.whenStable();
  }

  const host = () => fixture.nativeElement as HTMLElement;
  const shown = () => [...host().querySelectorAll('.stamp')];

  it('stamps each repository with its day, language and contributions, linked to its dashboard', async () => {
    await show([
      { name: 'mona/widget', language: 'Rust', first: '2025-12-15', contributions: 206, own: true },
      { name: 'octo/<i>docs</i>', language: null, first: null, contributions: 1, own: false },
    ]);
    const [widget, docs] = shown();
    const link = widget.querySelector('a')!;
    expect([link.textContent?.trim(), link.getAttribute('href')]).toEqual([
      'mona/widget',
      '/mona/widget',
    ]);
    expect(widget.textContent).toContain(firstOn('2025-12-15'));
    expect(widget.textContent).toContain('Rust');
    expect(widget.textContent).toContain('206 contributions');
    expect(widget.querySelector('.label')!.textContent).toBe(OWN);
    // Of a day that GitHub did not tell, it says so; a name is text, never markup.
    expect(docs.textContent).toContain(UNDATED);
    expect(docs.textContent).toContain('1 contribution');
    expect(docs.querySelector('i')).toBeNull();
    expect(docs.querySelector('.label')).toBeNull();
    // The art is decoration, which says nothing.
    expect(widget.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the first stamps, then all of them on request', async () => {
    await show(stamps(30));
    expect(shown()).toHaveLength(FIRST_STAMPS);
    const more = host().querySelector('button')!;
    expect(more.textContent?.trim()).toBe(showAll(30));
    more.click();
    await fixture.whenStable();
    expect(shown()).toHaveLength(30);
    expect(host().querySelector('button')).toBeNull();
  });

  it('offers no more when all show', async () => {
    await show(stamps(FIRST_STAMPS));
    expect(host().querySelector('button')).toBeNull();
  });

  it("draws each stamp as its name says, the same each time, whatever the name's case", () => {
    const art = stampArt('mona/widget');
    expect(stampArt('Mona/Widget')).toEqual(art);
    expect(art.ink).toMatch(/^var\(--s[1-8]\)$/);
    expect(Number.parseInt(art.tilt, 10)).toBeGreaterThanOrEqual(-8);
    expect(Number.parseInt(art.tilt, 10)).toBeLessThanOrEqual(8);
    // Names differ in their stamps.
    const looks = new Set(stamps(20).map((stamp) => JSON.stringify(stampArt(stamp.name))));
    expect(looks.size).toBeGreaterThan(10);
  });
});
