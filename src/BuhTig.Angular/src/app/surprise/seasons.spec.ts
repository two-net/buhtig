import { TestBed } from '@angular/core/testing';
import { Playful } from './playful';
import { Seasons, seasonOn } from './seasons';

describe('seasonOn (FR-PLAY-04)', () => {
  const on = (year: number, month: number, day: number) =>
    seasonOn(new Date(year, month - 1, day, 12));

  it('marks the turn of the year, from 31 December to 2 January', () => {
    expect(on(2026, 12, 30)).toBeUndefined();
    expect(on(2026, 12, 31)).toBe('new-year');
    expect(on(2027, 1, 1)).toBe('new-year');
    expect(on(2027, 1, 2)).toBe('new-year');
    expect(on(2027, 1, 3)).toBeUndefined();
  });

  it("marks BuhTig's anniversary, 20 October, from the year after it began", () => {
    expect(on(2026, 10, 20)).toBeUndefined();
    expect(on(2027, 10, 19)).toBeUndefined();
    expect(on(2027, 10, 20)).toBe('anniversary');
    expect(on(2031, 10, 20)).toBe('anniversary');
    expect(on(2027, 10, 21)).toBeUndefined();
  });

  it("marks Programmers' Day, the 256th day of the year", () => {
    expect(on(2027, 9, 12)).toBeUndefined();
    expect(on(2027, 9, 13)).toBe('programmers-day');
    // In a leap year, a day earlier.
    expect(on(2028, 9, 12)).toBe('programmers-day');
    expect(on(2028, 9, 13)).toBeUndefined();
  });

  it("goes by the browser's own day, whatever the hour", () => {
    expect(seasonOn(new Date(2027, 0, 2, 23, 59))).toBe('new-year');
    expect(seasonOn(new Date(2027, 0, 3, 0, 0))).toBeUndefined();
  });
});

describe('Seasons', () => {
  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
  });

  it('marks the day only in playful mode', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 9, 20, 9));
    const seasons = TestBed.inject(Seasons);
    expect(seasons.season()).toBeUndefined();
    TestBed.inject(Playful).set(true);
    expect(seasons.season()).toBe('anniversary');
  });

  it('marks no other day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 9, 21, 9));
    TestBed.inject(Playful).set(true);
    expect(TestBed.inject(Seasons).season()).toBeUndefined();
  });
});
