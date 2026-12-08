import { film, gifFrames } from './animated';
import { Unreadable } from './scene';
import { HOLD_MS, LEAD_MS } from './timeline';

/** A fetch that answers with `body` at `status`, and remembers what it was asked. */
function answering(body: string, status = 200) {
  return vi.fn(
    async () =>
      ({
        ok: status >= 200 && status < 300,
        status,
        text: async () => body,
      }) as Response,
  );
}

const SUMMARY =
  '<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">' +
  '<g id="bt-f0-0"><path fill="#000000" stroke="none" visibility="hidden" d="M 0 0 Z"/></g>' +
  '<g id="bt-v0"><path fill="#000000" stroke="none" d="M 0 0 Z"/></g></svg>';

const HIGHLIGHTS =
  '<svg width="1200" height="630" xmlns="http://www.w3.org/2000/svg">' +
  '<g id="bt-h0"><path fill="#000000" stroke="none" d="M 0 0 Z"/></g></svg>';

describe('the card that a video or a GIF is made of (FR-SHARE-21)', () => {
  const signal = new AbortController().signal;

  it('is fetched afresh, never from the browser’s cache', async () => {
    const fetcher = answering(SUMMARY);
    const { scene, timeline } = await film(
      '/-/card/acme/widget?theme=dark&animate=1',
      'summary',
      signal,
      fetcher,
    );
    expect(fetcher).toHaveBeenCalledWith('/-/card/acme/widget?theme=dark&animate=1', {
      cache: 'no-cache',
      signal,
    });
    expect(scene.width).toBe(1200);
    expect(timeline.still).toBe(LEAD_MS + 100);
  });

  it('comes in as its kind does', async () => {
    const { timeline } = await film(
      '/-/card/acme/widget/pulse?theme=light',
      'highlights',
      signal,
      answering(HIGHLIGHTS),
    );
    expect(timeline.looks(0).get('bt-h0')?.opacity).toBe(0);
  });

  it('is not made of a card that is not there, or of Highlights with nothing to bring in', async () => {
    await expect(
      film('/-/card/acme/widget/pulse', 'highlights', signal, answering('', 404)),
    ).rejects.toThrow('404');
    // As a card drawn before Highlights' figures had ids, from a cache on the way.
    await expect(
      film('/-/card/acme/widget/pulse', 'highlights', signal, answering(SUMMARY)),
    ).rejects.toThrow(Unreadable);
  });
});

describe('the frames of a GIF (FR-SHARE-21)', () => {
  it('are 1/20 s apart while it moves, and then the end holds', () => {
    const frames = gifFrames({ still: 120, duration: 120 + HOLD_MS, looks: () => new Map() });
    expect(frames).toEqual([
      { at: 0, ms: 50 },
      { at: 50, ms: 50 },
      { at: 100, ms: 50 },
      { at: 120, ms: HOLD_MS },
    ]);
  });
});
