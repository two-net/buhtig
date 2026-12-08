import { GifWriter, lzw, paletteOf } from './gif';

/** GIF's LZW, decoded, as a browser decodes it: `data` in blocks, after the minimum code size. */
function unlzw(data: Uint8Array, minimum: number): number[] {
  // The blocks, joined.
  const bytes: number[] = [];
  for (let at = 0; data[at] !== 0; at += data[at] + 1) {
    bytes.push(...data.subarray(at + 1, at + 1 + data[at]));
  }
  const clear = 1 << minimum;
  const end = clear + 1;
  let size = minimum + 1;
  let table: number[][] = [];
  const reset = () => {
    table = Array.from({ length: clear + 2 }, (_, index) => [index]);
    size = minimum + 1;
  };
  reset();
  const out: number[] = [];
  let [bit, previous] = [0, undefined as number[] | undefined];
  const read = () => {
    let code = 0;
    for (let at = 0; at < size; at++, bit++) {
      code |= ((bytes[bit >> 3] >> (bit & 7)) & 1) << at;
    }
    return code;
  };
  for (;;) {
    const code = read();
    if (code === clear) {
      reset();
      previous = undefined;
      continue;
    }
    if (code === end) {
      return out;
    }
    let entry: number[];
    if (code < table.length) {
      entry = table[code];
      if (previous !== undefined) table.push([...previous, entry[0]]);
    } else {
      entry = [...previous!, previous![0]];
      table.push(entry);
    }
    out.push(...entry);
    previous = entry;
    if (table.length === 1 << size && size < 12) size++;
  }
}

/** The GIF's frames, as its blocks say them: where each is, for how long, and its indices. */
function frames(gif: Uint8Array) {
  const found: {
    x: number;
    y: number;
    width: number;
    height: number;
    delay: number;
    transparent: boolean;
    disposal: number;
    indices: number[];
  }[] = [];
  const short = (at: number) => gif[at] | (gif[at + 1] << 8);
  // Past the header, the screen, and its table of 256 colors.
  let at = 13 + 256 * 3;
  let control = { delay: 0, transparent: false, disposal: 0 };
  while (gif[at] !== 0x3b) {
    if (gif[at] === 0x21) {
      if (gif[at + 1] === 0xf9) {
        control = {
          delay: short(at + 4),
          transparent: (gif[at + 3] & 1) === 1,
          disposal: (gif[at + 3] >> 2) & 7,
        };
      }
      at += 2;
      while (gif[at] !== 0) at += gif[at] + 1;
      at++;
    } else if (gif[at] === 0x2c) {
      const [x, y, width, height] = [short(at + 1), short(at + 3), short(at + 5), short(at + 7)];
      const minimum = gif[at + 10];
      const data = gif.subarray(at + 11);
      found.push({ x, y, width, height, ...control, indices: unlzw(data, minimum) });
      at += 11;
      while (gif[at] !== 0) at += gif[at] + 1;
      at++;
    } else {
      throw new Error(`no block at ${at}: ${gif[at]}`);
    }
  }
  return found;
}

/** An image of `width` × `height` RGBA pixels, each `color(x, y)` as `[r, g, b]`. */
function image(width: number, height: number, color: (x: number, y: number) => number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      data.set([...color(x, y), 255], (y * width + x) * 4);
    }
  }
  return data;
}

async function bytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

const RED = [200, 30, 40];
const WHITE = [255, 255, 255];
const now = async () => undefined;

describe('a GIF of a card coming in (FR-SHARE-21)', () => {
  it('compresses as GIF decoders read it, codes growing and the table starting over', () => {
    for (const length of [0, 1, 2, 300, 5000, 70_000]) {
      // Noise enough to fill the table of codes more than once.
      const indices = Uint8Array.from({ length }, (_, at) => (at * 7919 + (at >> 3)) % 251);
      expect(unlzw(lzw(indices, 8), 8)).toEqual([...indices]);
    }
    const runs = new Uint8Array(100_000).fill(3);
    expect(unlzw(lzw(runs, 8), 8)).toEqual([...runs]);
  });

  it('is a GIF89a of the card’s size, with 256 colors, that loops forever', async () => {
    const writer = new GifWriter(300, 2, paletteOf([image(300, 2, () => WHITE)]), now);
    await writer.add(
      image(300, 2, () => WHITE),
      50,
    );
    const gif = await bytes(writer.finish());
    expect(new TextDecoder().decode(gif.subarray(0, 6))).toBe('GIF89a');
    expect([gif[6] | (gif[7] << 8), gif[8] | (gif[9] << 8), gif[10]]).toEqual([300, 2, 0xf7]);
    const loop = new TextDecoder().decode(gif.subarray(13 + 768 + 3, 13 + 768 + 14));
    expect(loop).toBe('NETSCAPE2.0');
    expect([...gif.subarray(13 + 768 + 14, 13 + 768 + 19)]).toEqual([3, 1, 0, 0, 0]);
    expect(gif.at(-1)).toBe(0x3b);
  });

  it('keeps of each frame only what changed, the rest transparent, and how long it shows', async () => {
    const [width, height] = [8, 6];
    const square = (left: number) =>
      image(width, height, (x, y) => (x >= left && x < left + 2 && y >= 2 && y < 4 ? RED : WHITE));
    const writer = new GifWriter(width, height, paletteOf([square(0)]), now);
    await writer.add(square(0), 50);
    await writer.add(square(3), 50);
    const gif = frames(await bytes(writer.finish()));
    expect(gif).toHaveLength(2);
    expect(gif[0]).toMatchObject({
      x: 0,
      y: 0,
      width,
      height,
      delay: 5,
      transparent: false,
      disposal: 1,
    });
    expect(gif[0].indices).toHaveLength(width * height);
    // From where the square was to where it is.
    expect(gif[1]).toMatchObject({ x: 0, y: 2, width: 5, height: 2, delay: 5, transparent: true });
    const [red, white] = [gif[0].indices[2 * width], gif[0].indices[0]];
    expect(gif[1].indices).toEqual([white, white, 255, red, red, white, white, 255, red, red]);
  });

  it('lengthens a frame by those after it that change nothing', async () => {
    const white = image(4, 4, () => WHITE);
    const red = image(4, 4, () => RED);
    const writer = new GifWriter(4, 4, paletteOf([white, red]), now);
    for (const [frame, ms] of [
      [white, 400],
      [white, 50],
      [red, 50],
      [red, 3000],
    ] as const) {
      await writer.add(frame, ms);
    }
    expect(frames(await bytes(writer.finish())).map((frame) => frame.delay)).toEqual([45, 305]);
  });

  it('gives the browser turns while it works, so that input is never held up (FR-ANIM-11)', async () => {
    const pause = vi.fn(now);
    const big = image(1024, 512, () => WHITE);
    const writer = new GifWriter(1024, 512, paletteOf([big]), pause);
    await writer.add(big, 50);
    expect(pause).toHaveBeenCalledTimes(2);
  });

  it('refuses a frame of another size', async () => {
    const writer = new GifWriter(4, 4, paletteOf([image(4, 4, () => WHITE)]), now);
    await expect(
      writer.add(
        image(2, 2, () => WHITE),
        50,
      ),
    ).rejects.toThrow();
  });
});

describe('the colors of a GIF', () => {
  it('are those of the frames, when there are 255 at most', () => {
    const palette = paletteOf([image(2, 1, (x) => (x === 0 ? RED : WHITE))]);
    expect([...palette]).toEqual([...RED, ...WHITE]);
  });

  it('are 255 that stand for many more, each the mean of its own', () => {
    // 4,096 grays and colors, of which the palette keeps 255.
    const many = image(64, 64, (x, y) => [x * 4, y * 4, (x * y) % 256]);
    const palette = paletteOf([many]);
    expect(palette).toHaveLength(255 * 3);
    // Every color is near one of the palette's.
    let worst = 0;
    for (let at = 0; at < many.length; at += 4) {
      let nearest = Infinity;
      for (let p = 0; p < palette.length; p += 3) {
        const distance = Math.max(...[0, 1, 2].map((c) => Math.abs(many[at + c] - palette[p + c])));
        nearest = Math.min(nearest, distance);
      }
      worst = Math.max(worst, nearest);
    }
    expect(worst).toBeLessThan(64);
  });
});
