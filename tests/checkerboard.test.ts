/**
 * Verify the checkerboard detector against real files.
 *
 * Mirrors `stripPaintedCheckerboard` from panel.ts, operating on raw RGBA so the
 * logic can be exercised without a browser. The important assertion is the pair
 * of negative cases: a real photo and a genuinely transparent PNG must be left
 * alone, or the feature would eat legitimate backgrounds.
 */
import { inflateSync } from "node:zlib";

function decodePng(buf: Uint8Array): { width: number; height: number; data: Uint8Array } {
  let width = 0, height = 0, bitDepth = 0, colorType = 0;
  const idat: Uint8Array[] = [];
  let offset = 8;
  while (offset < buf.length) {
    const len = (buf[offset] << 24) | (buf[offset + 1] << 16) | (buf[offset + 2] << 8) | buf[offset + 3];
    const type = String.fromCharCode(buf[offset + 4], buf[offset + 5], buf[offset + 6], buf[offset + 7]);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === "IHDR") {
      width = (data[0] << 24) | (data[1] << 16) | (data[2] << 8) | data[3];
      height = (data[4] << 24) | (data[5] << 16) | (data[6] << 8) | data[7];
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === "IDAT") idat.push(data);
    else if (type === "IEND") break;
    offset += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`unsupported png: depth=${bitDepth} colorType=${colorType}`);
  }
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = inflateSync(Buffer.concat(idat));
  const out = new Uint8Array(height * stride);
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    return pb <= pc ? b : c;
  };
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const rowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const rawByte = raw[pos + x];
      const left = x >= bpp ? out[rowStart + x - bpp] : 0;
      const up = y > 0 ? out[rowStart - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? out[rowStart - stride + x - bpp] : 0;
      let v: number;
      switch (filter) {
        case 0: v = rawByte; break;
        case 1: v = rawByte + left; break;
        case 2: v = rawByte + up; break;
        case 3: v = rawByte + ((left + up) >> 1); break;
        case 4: v = rawByte + paeth(left, up, upLeft); break;
        default: throw new Error(`bad filter ${filter}`);
      }
      out[rowStart + x] = v & 0xff;
    }
    pos += stride;
  }
  if (bpp === 3) {
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0, j = 0; i < out.length; i += 3, j += 4) {
      rgba[j] = out[i];
      rgba[j + 1] = out[i + 1];
      rgba[j + 2] = out[i + 2];
      rgba[j + 3] = 255;
    }
    return { width, height, data: rgba };
  }
  return { width, height, data: out };
}

/** The same decision the panel makes. */
function detector(width: number, height: number, data: Uint8Array): null | { converted: number } {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 250) return null;

  const counts = new Map<number, number>();
  const sample = Math.min(96, width, height);
  for (let y = 0; y < sample; y++) {
    for (let x = 0; x < sample; x++) {
      const i = (y * width + x) * 4;
      const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  if (ranked.length < 2) return null;
  const [aKey, aCount] = ranked[0];
  const [bKey, bCount] = ranked[1];
  const area = sample * sample;
  if (aCount + bCount < area * 0.75) return null;
  if (bCount < area * 0.15) return null;
  const ch = (k: number): [number, number, number] => [(k >> 16) & 0xff, (k >> 8) & 0xff, k & 0xff];
  const [ar, ag, ab] = ch(aKey);
  const [br, bg, bb] = ch(bKey);
  const neutral = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 6 && Math.min(r, g, b) >= 195;
  if (!neutral(ar, ag, ab) || !neutral(br, bg, bb)) return null;
  const delta = Math.abs(ar - br);
  if (delta < 4 || delta > 40) return null;

  const near = (v: number, t: number) => Math.abs(v - t) <= 4;
  let converted = 0;
  for (let i = 0; i < data.length; i += 4) {
    const m1 = near(data[i], ar) && near(data[i + 1], ag) && near(data[i + 2], ab);
    const m2 = near(data[i], br) && near(data[i + 1], bg) && near(data[i + 2], bb);
    if (m1 || m2) converted++;
  }
  if (converted < width * height * 0.05) return null;
  return { converted };
}

const failures: string[] = [];
function expect(label: string, actual: unknown, want: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(want);
  if (!ok) failures.push(`${label}: got ${JSON.stringify(actual)} want ${JSON.stringify(want)}`);
  console.log(`${ok ? "ok  " : "FAIL"}  ${label}  (${JSON.stringify(actual)})`);
}

// 1. The user's file: a painted 8px checkerboard of 255 and 235.
const painted = decodePng(new Uint8Array(await Bun.file(
  "C:\\Users\\imad2\\Pictures\\naruto-shippuden-logo-transparent-background-701751694777597l432acg8r4.png",
).arrayBuffer()));
const paintedResult = detector(painted.width, painted.height, painted.data);
expect("painted checkerboard IS detected", paintedResult !== null, true);
if (paintedResult) {
  const pct = ((100 * paintedResult.converted) / (painted.width * painted.height)).toFixed(1);
  console.log(`       would make ${paintedResult.converted} px transparent (${pct}%)`);
}

// 2. A synthetic genuinely-transparent image must be left alone.
const t = { width: 40, height: 40 };
const transparent = new Uint8Array(t.width * t.height * 4);
for (let i = 0; i < transparent.length; i += 4) {
  transparent[i] = 10; transparent[i + 1] = 20; transparent[i + 2] = 30; transparent[i + 3] = i % 8 === 0 ? 0 : 255;
}
expect("real transparency is left alone", detector(t.width, t.height, transparent), null);

// 3. A flat white background is not a checkerboard.
const flat = new Uint8Array(t.width * t.height * 4).fill(255);
expect("flat white is not treated as a checkerboard", detector(t.width, t.height, flat), null);

// 4. A colourful photo-like image is not touched.
const photo = new Uint8Array(t.width * t.height * 4);
for (let p = 0, i = 0; p < t.width * t.height; p++, i += 4) {
  photo[i] = (p * 37) % 256; photo[i + 1] = (p * 91) % 256; photo[i + 2] = (p * 13) % 256; photo[i + 3] = 255;
}
expect("a colourful image is untouched", detector(t.width, t.height, photo), null);

if (failures.length) {
  console.error(`\n${failures.length} failure(s):`);
  for (const f of failures) console.error(" - " + f);
  process.exit(1);
}
console.log("\nall detector checks passed");
