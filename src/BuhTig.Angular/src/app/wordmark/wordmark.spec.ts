import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { Season } from '../surprise/seasons';
import { Wordmark } from './wordmark';

describe('Wordmark', () => {
  let fixture: ComponentFixture<Wordmark>;

  async function show(play?: boolean, season?: Season): Promise<HTMLElement> {
    fixture = TestBed.createComponent(Wordmark);
    if (play !== undefined) {
      fixture.componentRef.setInput('play', play);
    }
    if (season !== undefined) {
      fixture.componentRef.setInput('season', season);
    }
    await fixture.whenStable();
    // A season's decoration loads once the page is idle.
    for (const block of await fixture.getDeferBlocks()) {
      await block.render(DeferBlockState.Complete);
    }
    return fixture.nativeElement as HTMLElement;
  }

  it('reads as "BuhTig", and leaves its drawing out of what assistive technology reads', async () => {
    const wordmark = await show();
    expect(wordmark.getAttribute('role')).toBe('img');
    expect(wordmark.getAttribute('aria-label')).toBe('BuhTig');
    for (const child of wordmark.children) {
      expect(child.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('sets "BuhTig" letter by letter, above its reflection (CON-10)', async () => {
    const wordmark = await show();
    const letters = [...wordmark.querySelectorAll<HTMLElement>('.letters .ch')];
    expect(letters.map((letter) => letter.textContent)).toEqual(['B', 'u', 'h', 'T', 'i', 'g']);
    // Each in its turn, as they make their entrance.
    expect(letters.map((letter) => letter.style.getPropertyValue('--i'))).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
    ]);
    expect(wordmark.querySelector('.mirror')?.textContent).toBe('BuhTig');
  });

  it('makes its entrance only when asked to (FR-ANIM-01)', async () => {
    expect((await show()).classList).not.toContain('play');
    expect((await show(false)).classList).not.toContain('play');
    const playing = await show(true);
    expect(playing.classList).toContain('play');
    fixture.componentRef.setInput('play', false);
    await fixture.whenStable();
    expect(playing.classList).not.toContain('play');
  });

  it('wears nothing on other days', async () => {
    expect((await show()).querySelector('app-season')).toBeNull();
  });

  it("wears a season's decoration on its day, for the eye alone (FR-PLAY-04)", async () => {
    const decorations = {
      'new-year': '.bit',
      anniversary: 'svg.hat',
      'programmers-day': '.brace',
    } as const;
    for (const [season, part] of Object.entries(decorations) as [Season, string][]) {
      const wordmark = await show(false, season);
      const decoration = wordmark.querySelector('.letters app-season')!;
      expect(decoration, season).not.toBeNull();
      expect(decoration.getAttribute('aria-hidden')).toBe('true');
      expect(decoration.querySelector(part), season).not.toBeNull();
      // The word is read as it always is.
      expect(wordmark.getAttribute('aria-label')).toBe('BuhTig');
    }
  });

  it('brings its decoration in only where motion is welcome (FR-ANIM-10)', async () => {
    const meta = document.createElement('meta');
    meta.name = 'buhtig-animations';
    meta.content = 'off';
    document.head.append(meta);
    try {
      const wordmark = await show(true, 'new-year');
      expect(wordmark.querySelector('app-season')?.classList).not.toContain('play');
    } finally {
      meta.remove();
    }
  });
});
