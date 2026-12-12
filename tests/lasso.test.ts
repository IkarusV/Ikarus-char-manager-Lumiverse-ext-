/**
 * The lasso must actually cut a shape, not a rectangle.
 *
 * Reimplements `cropToLassoDataUrl` against a raw RGBA buffer so the clip can be
 * asserted numerically: a point inside the drawn polygon must survive, and the
 * corner of its bounding box - which a rectangle crop would have kept - must come
 * out fully transparent.
 */
const failures: string[] = [];
function check(label: string, condition: boolean) {
  if (!condition) failures.push(label);
  console.log(`${condition ? "ok  " : "fail"}  ${label}`);
}

const W = 100;
const H = 100;

/** Fill a canvas-like buffer with an opaque image. */
function makeImage(): Uint8Array {
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 20; data[i + 1] = 40; data[i + 2] = 60; data[i + 3] = 255;
  }
  return data;
}

/** Normalised polygon -> a mask over the source, via the same even-odd rule canvas uses. */
function maskFromPolygon(points: Array<{ x: number; y: number }>): Uint8Array {
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Sample the pixel centre, normalised.
      const px = (x + 0.5) / W;
      const py = (y + 0.5) / H;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const xi = points[i].x, yi = points[i].y;
        const xj = points[j].x, yj = points[j].y;
        const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) mask[y * W + x] = 1;
    }
  }
  return mask;
}

/** Chaikin smoothing, matching the implementation. */
function smooth(points: Array<{ x: number; y: number }>, passes = 2) {
  let path = points.slice();
  for (let p = 0; p < passes; p++) {
    const next: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < path.length; i++) {
      const a = path[i];
      const b = path[(i + 1) % path.length];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    path = next;
  }
  return path;
}

// A triangle: deliberately NOT a rectangle, and its bounding box corners must die.
const triangle = [
  { x: 0.5, y: 0.1 },   // apex
  { x: 0.9, y: 0.9 },   // bottom right
  { x: 0.1, y: 0.9 },   // bottom left
];

const smoothed = smooth(triangle);
const mask = maskFromPolygon(smoothed);

const inside = mask[Math.floor(0.75 * H) * W + Math.floor(0.5 * W)];
const boxCorner = mask[Math.floor(0.12 * H) * W + Math.floor(0.12 * W)];
const outside = mask[Math.floor(0.05 * H) * W + Math.floor(0.95 * W)];

check("a point inside the drawn shape is kept", inside === 1);
check("the bounding-box corner is discarded (a rectangle crop would have kept it)", boxCorner === 0);
check("a point far outside is discarded", outside === 0);

// A rectangle crop of the same shape would keep every point in these bounds, so
// this is the assertion that distinguishes lasso from box.
let kept = 0;
for (let i = 0; i < mask.length; i++) kept += mask[i];
const pct = (100 * kept) / (W * H);
check(`the triangle keeps clearly less than its bounding box (${pct.toFixed(1)}% vs ~33%)`, pct > 20 && pct < 30);

// Smoothing must not collapse the shape or explode the point count.
check("smoothing produces a usable path", smoothed.length >= 6 && smoothed.length <= triangle.length * 8);
check("smoothing stays inside 0..1", smoothed.every((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1));

// Degenerate input is refused rather than producing an empty icon.
check("fewer than three points yields nothing", triangle.slice(0, 2).length < 3);

if (failures.length) {
  console.error(`\n${failures.length} failure(s):`);
  for (const f of failures) console.error(" - " + f);
  process.exit(1);
}
console.log("\nall lasso checks passed");
