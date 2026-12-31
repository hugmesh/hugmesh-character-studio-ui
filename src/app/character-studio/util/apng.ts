import { Frame, bucket, sharedPalette } from './palette';

/**
 * Animated PNGs, made in the browser. A plain PNG viewer shows the first frame,
 * so the file works anywhere a sticker or an avatar does.
 *
 * All frames share one palette of 256 colours, transparency included: that
 * makes a file about a quarter of the size, and one palette cannot flicker.
 */
export async function encodeApng(frames: readonly Frame[], frameMs: number): Promise<Blob> {
  const [first] = frames;
  if (!first || frames.some(f => f.width !== first.width || f.height !== first.height)) {
    throw new Error('an animation needs frames of one size');
  }
  const { width, height } = first;
  const { palette, indexOf } = sharedPalette(frames);
  const parts: Uint8Array[] = [Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)];
  parts.push(chunk('IHDR', [...u32(width), ...u32(height), 8, 3, 0, 0, 0]));
  parts.push(chunk('acTL', [...u32(frames.length), ...u32(0)]));
  parts.push(chunk('PLTE', palette.flatMap(([r, g, b]) => [r, g, b])));
  parts.push(chunk('tRNS', palette.map(c => c[3])));
  let sequence = 0;
  for (const [i, frame] of frames.entries()) {
    const pixels = await deflate(indexed(frame, indexOf));
    parts.push(chunk('fcTL', [
      ...u32(sequence++), ...u32(width), ...u32(height), ...u32(0), ...u32(0),
      ...u16(Math.round(frameMs)), ...u16(1000), 0, 0,
    ]));
    parts.push(i === 0 ? chunk('IDAT', pixels) : chunk('fdAT', join([Uint8Array.from(u32(sequence++)), pixels])));
  }
  parts.push(chunk('IEND', []));
  return new Blob(parts as BlobPart[], { type: 'image/png' });
}

/** One byte a pixel, each row led by its filter type (none). */
function indexed({ data, width, height }: Frame, indexOf: Map<number, number>): Uint8Array {
  const out = new Uint8Array((width + 1) * height);
  for (let y = 0, i = 0, o = 0; y < height; y++) {
    o++;
    for (let x = 0; x < width; x++, i += 4) {
      out[o++] = indexOf.get(bucket(data[i], data[i + 1], data[i + 2], data[i + 3])) ?? 0;
    }
  }
  return out;
}

async function deflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const u32 = (v: number) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u16 = (v: number) => [(v >>> 8) & 255, v & 255];

function join(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function chunk(kind: string, data: ArrayLike<number>): Uint8Array {
  const out = new Uint8Array(data.length + 12);
  out.set(u32(data.length));
  out.set(Uint8Array.from(kind, c => c.charCodeAt(0)), 4);
  out.set(data, 8);
  out.set(u32(crc32(out.subarray(4, 8 + data.length))), 8 + data.length);
  return out;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) {
    n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  }
  return n;
});
function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC[(crc ^ byte) & 255] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
