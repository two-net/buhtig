// A GIF89a encoder of BuhTig's own (FR-SHARE-21), served from its origin like the rest of its code
// (NFR-SEC-06), for the frames of a card coming in. It writes each frame as it is given, keeping
// only the last one's colors, so that a portrait card's many frames never sit in memory together:
// each frame stores only the box of what changed, with what did not left transparent, and frames
// that change nothing lengthen the one before. Its colors are the 255 that best fit the frames
// it is shown first, and the 256th is transparent.

/** The index of the transparent color, after the 255 of the palette. */
const TRANSPARENT = 255;

/** The most colors in a palette. */
export const COLORS = 255;

/** How many pixels are given colors before the browser gets a turn (FR-ANIM-11). */
const SLICE = 1 << 18;

/** Gives the browser a turn, to paint and to take input, before going on. */
export function yieldToBrowser(): Promise<void> {
  const scheduler = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof scheduler?.yield === 'function') {
    return scheduler.yield();
  }
  // Not a timeout, which a hidden page delays by a second or more.
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/**
 * The palette that best fits `images`, of RGBA pixels, as `rgb` triples: their colors, if there
 * are `max` at most, or else `max` of them by median cut, each the mean of those it stands for.
 */
export function paletteOf(images: readonly Uint8ClampedArray[], max = COLORS): Uint8Array {
  const counts = new Map<number, number>();
  for (const image of images) {
    for (let at = 0; at < image.length; at += 4) {
      const rgb = (image[at] << 16) | (image[at + 1] << 8) | image[at + 2];
      counts.set(rgb, (counts.get(rgb) ?? 0) + 1);
    }
  }
  // Each color its own, if they are few enough; else as many as there may be, each of several.
  const boxes =
    counts.size > max ? medianCut([...counts], max) : [...counts].map((color) => [color]);
  const palette = new Uint8Array(boxes.length * 3);
  boxes.forEach((box, index) => {
    let [r, g, b, total] = [0, 0, 0, 0];
    for (const [rgb, count] of box) {
      r += (rgb >> 16) * count;
      g += ((rgb >> 8) & 0xff) * count;
      b += (rgb & 0xff) * count;
      total += count;
    }
    palette.set([r / total, g / total, b / total].map(Math.round), index * 3);
  });
  return palette;
}

/** `colors`, with their counts, cut into `max` boxes, each time the widest at its median. */
function medianCut(colors: [number, number][], max: number): [number, number][][] {
  const channel = (rgb: number, shift: number) => (rgb >> shift) & 0xff;
  const widest = (box: [number, number][]) => {
    let best = { shift: 16, range: -1 };
    for (const shift of [16, 8, 0]) {
      let [low, high] = [255, 0];
      for (const [rgb] of box) {
        const value = channel(rgb, shift);
        low = Math.min(low, value);
        high = Math.max(high, value);
      }
      if (high - low > best.range) {
        best = { shift, range: high - low };
      }
    }
    return best;
  };
  const boxes = [colors];
  while (boxes.length < max) {
    let [chosen, cut] = [-1, { shift: 16, range: 0 }];
    boxes.forEach((box, index) => {
      if (box.length > 1) {
        const width = widest(box);
        if (width.range > cut.range) {
          [chosen, cut] = [index, width];
        }
      }
    });
    if (chosen < 0) {
      break;
    }
    const box = boxes[chosen].sort((a, b) => channel(a[0], cut.shift) - channel(b[0], cut.shift));
    // At the median of the pixels, but never leaving a side empty.
    const half = box.reduce((total, [, count]) => total + count, 0) / 2;
    let [at, sum] = [0, 0];
    while (at < box.length - 1 && sum + box[at][1] <= half) {
      sum += box[at][1];
      at++;
    }
    at = Math.min(Math.max(at, 1), box.length - 1);
    boxes.splice(chosen, 1, box.slice(0, at), box.slice(at));
  }
  return boxes;
}

/** The index in `palette` of each color, the nearest, found once each. */
class Colors {
  private readonly indices = new Map<number, number>();

  constructor(private readonly palette: Uint8Array) {}

  index(rgb: number): number {
    let index = this.indices.get(rgb);
    if (index === undefined) {
      const [r, g, b] = [rgb >> 16, (rgb >> 8) & 0xff, rgb & 0xff];
      let nearest = Infinity;
      for (let at = 0; at < this.palette.length; at += 3) {
        const distance =
          (r - this.palette[at]) ** 2 +
          (g - this.palette[at + 1]) ** 2 +
          (b - this.palette[at + 2]) ** 2;
        if (distance < nearest) {
          [nearest, index] = [distance, at / 3];
        }
      }
      this.indices.set(rgb, index!);
    }
    return index!;
  }
}

/** A frame waiting to be written, until it is known whether the next changes anything. */
interface Pending {
  x: number;
  y: number;
  width: number;
  height: number;
  indices: Uint8Array;
  transparent: boolean;
  /** How long it shows, in milliseconds. */
  ms: number;
}

/** Writes a GIF that loops forever, a frame at a time. */
export class GifWriter {
  private readonly parts: Uint8Array[] = [];
  private readonly colors: Colors;
  private previous?: Uint8Array;
  private pending?: Pending;

  constructor(
    readonly width: number,
    readonly height: number,
    palette: Uint8Array,
    private readonly pause: () => Promise<void> = yieldToBrowser,
  ) {
    if (palette.length > COLORS * 3) {
      throw new Error('A GIF has 255 colors and the transparent one at most.');
    }
    this.colors = new Colors(palette);
    const bytes = new Bytes();
    bytes.text('GIF89a');
    bytes.short(width).short(height);
    // A global color table of 256 colors, of 8 bits each, and the first behind the image.
    bytes.byte(0xf7).byte(0).byte(0);
    const table = new Uint8Array(256 * 3);
    table.set(palette);
    bytes.bytes(table);
    // Loop forever.
    bytes.byte(0x21).byte(0xff).byte(11).text('NETSCAPE2.0').byte(3).byte(1).short(0).byte(0);
    this.parts.push(bytes.done());
  }

  /** Adds `rgba`, a frame of the GIF's size, to show for `ms` milliseconds. */
  async add(rgba: Uint8ClampedArray, ms: number): Promise<void> {
    const { width, height } = this;
    if (rgba.length !== width * height * 4) {
      throw new Error('A frame is of the GIF’s size.');
    }
    const indices = new Uint8Array(width * height);
    for (let pixel = 0; pixel < indices.length; pixel++) {
      const at = pixel * 4;
      indices[pixel] = this.colors.index((rgba[at] << 16) | (rgba[at + 1] << 8) | rgba[at + 2]);
      if ((pixel + 1) % SLICE === 0) {
        await this.pause();
      }
    }
    const previous = this.previous;
    this.previous = indices;
    if (previous === undefined) {
      this.pending = { x: 0, y: 0, width, height, indices, transparent: false, ms };
      return;
    }
    const box = changed(previous, indices, width, height);
    if (box === undefined) {
      this.pending!.ms += ms;
      return;
    }
    this.flush();
    const part = new Uint8Array(box.width * box.height);
    for (let row = 0; row < box.height; row++) {
      for (let column = 0; column < box.width; column++) {
        const at = (box.y + row) * width + box.x + column;
        part[row * box.width + column] = indices[at] === previous[at] ? TRANSPARENT : indices[at];
      }
    }
    this.pending = { ...box, indices: part, transparent: true, ms };
  }

  /** The GIF, once its frames are all added. */
  finish(): Blob {
    this.flush();
    this.parts.push(Uint8Array.of(0x3b));
    return new Blob(this.parts as BlobPart[], { type: 'image/gif' });
  }

  /** Writes the frame waiting, if any. */
  private flush(): void {
    const frame = this.pending;
    if (frame === undefined) {
      return;
    }
    this.pending = undefined;
    const bytes = new Bytes();
    // Graphic control: left in place for the next, which draws over it, how long it shows, in
    // hundredths of a second, and its transparent color, if it has one.
    bytes.byte(0x21).byte(0xf9).byte(4);
    bytes.byte((1 << 2) | (frame.transparent ? 1 : 0));
    bytes.short(Math.max(2, Math.round(frame.ms / 10)));
    bytes.byte(TRANSPARENT).byte(0);
    // Where it is, with no color table of its own, nor interlacing.
    bytes.byte(0x2c).short(frame.x).short(frame.y).short(frame.width).short(frame.height).byte(0);
    bytes.byte(8);
    this.parts.push(bytes.done(), lzw(frame.indices, 8));
  }
}

/** The box around what differs between `a` and `b`, frames of `width` × `height`, if anything. */
function changed(
  a: Uint8Array,
  b: Uint8Array,
  width: number,
  height: number,
): { x: number; y: number; width: number; height: number } | undefined {
  let [top, bottom, left, right] = [height, -1, width, -1];
  for (let y = 0; y < height; y++) {
    const row = y * width;
    for (let x = 0; x < width; x++) {
      if (a[row + x] !== b[row + x]) {
        top = Math.min(top, y);
        bottom = y;
        left = Math.min(left, x);
        right = Math.max(right, x);
      }
    }
  }
  return bottom < 0
    ? undefined
    : { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/** The size of the table of codes LZW looks strings up in: a prime above 4096. */
const TABLE = 5003;

/** The most codes of 12 bits. */
const CODES = 4096;

/**
 * `indices` compressed by GIF's LZW with codes from `minimum` + 1 bits, in blocks of 255 bytes at
 * most, and the empty block that ends them.
 */
export function lzw(indices: Uint8Array, minimum: number): Uint8Array {
  const clear = 1 << minimum;
  const end = clear + 1;
  const out = new Bytes();
  const block = new Uint8Array(255);
  let length = 0;
  const put = (byte: number) => {
    block[length++] = byte;
    if (length === 255) {
      out.byte(255).bytes(block);
      length = 0;
    }
  };
  let [size, bits, held] = [minimum + 1, 0, 0];
  const emit = (code: number) => {
    held |= code << bits;
    bits += size;
    while (bits >= 8) {
      put(held & 0xff);
      held >>>= 8;
      bits -= 8;
    }
  };
  // Strings, as the code of all but their last index and their last, to their own codes.
  const keys = new Int32Array(TABLE).fill(-1);
  const codes = new Uint16Array(TABLE);
  let next = end + 1;
  emit(clear);
  if (indices.length > 0) {
    let prefix = indices[0];
    for (let at = 1; at < indices.length; at++) {
      const index = indices[at];
      const key = (prefix << 8) | index;
      let slot = key % TABLE;
      const step = 1 + (key % (TABLE - 2));
      while (keys[slot] !== -1 && keys[slot] !== key) {
        slot = (slot + step) % TABLE;
      }
      if (keys[slot] === key) {
        prefix = codes[slot];
        continue;
      }
      emit(prefix);
      if (next < CODES) {
        keys[slot] = key;
        codes[slot] = next;
        // Once a code needs another bit, those after it are written with one more, as a
        // decoder that has added it to its table reads them.
        if (next >= 1 << size) {
          size++;
        }
        next++;
      } else {
        emit(clear);
        keys.fill(-1);
        [size, next] = [minimum + 1, end + 1];
      }
      prefix = index;
    }
    emit(prefix);
  }
  emit(end);
  if (bits > 0) {
    put(held & 0xff);
  }
  if (length > 0) {
    out.byte(length).bytes(block.subarray(0, length));
  }
  out.byte(0);
  return out.done();
}

/** Bytes, written as they come, in a buffer that grows. */
class Bytes {
  private buffer = new Uint8Array(1024);
  private length = 0;

  byte(value: number): this {
    this.room(1);
    this.buffer[this.length++] = value;
    return this;
  }

  /** A number of 16 bits, its low byte first. */
  short(value: number): this {
    return this.byte(value & 0xff).byte((value >> 8) & 0xff);
  }

  bytes(values: Uint8Array): this {
    this.room(values.length);
    this.buffer.set(values, this.length);
    this.length += values.length;
    return this;
  }

  text(value: string): this {
    for (const character of value) {
      this.byte(character.charCodeAt(0));
    }
    return this;
  }

  done(): Uint8Array {
    return this.buffer.slice(0, this.length);
  }

  private room(more: number): void {
    if (this.length + more > this.buffer.length) {
      const larger = new Uint8Array(Math.max(this.buffer.length * 2, this.length + more));
      larger.set(this.buffer.subarray(0, this.length));
      this.buffer = larger;
    }
  }
}
