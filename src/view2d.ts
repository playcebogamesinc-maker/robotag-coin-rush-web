// The 2D version's Mars look, flat (Vlad 2026-12-19: "keep the colours, make it look 2D"):
// every thing is one or two flat colour shapes with a thin darker outline. No shadows, no
// fake height, no gradients. Clean rails (no sleepers), round steel junction plates showing
// every turn they allow, Mars Base 01 and friends north of the track.
//
// Everything is drawn in metres (x right, z down the screen). The ground and scenery are drawn
// once into a big canvas; rails, coins and robots are drawn every frame so they stay sharp.
import type { Track, Poly } from './track';
import type { Rider } from './rider';
import type { Tuning } from './tuning';

const PLATE_R = 2.6;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lighten (f > 0) or darken (f < 0) a #rrggbb colour. */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.round(f >= 0 ? v + (255 - v) * f : v * (1 + f));
  return `rgb(${ch((n >> 16) & 255)}, ${ch((n >> 8) & 255)}, ${ch(n & 255)})`;
}

type Pt = [number, number];

/** A soft rounded blob (smooth outline through jittered points). */
function blobPath(R: () => number, x: number, z: number, r: number, n: number, jitter: number): Path2D {
  const pts: Pt[] = [];
  const a0 = R() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2;
    const rr = r * (1 - jitter / 2 + R() * jitter);
    pts.push([x + Math.cos(a) * rr, z + Math.sin(a) * rr]);
  }
  const p = new Path2D();
  const mid = (i: number): Pt => {
    const a = pts[i % n];
    const b = pts[(i + 1) % n];
    return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  };
  const m0 = mid(0);
  p.moveTo(m0[0], m0[1]);
  for (let k = 1; k <= n; k++) {
    const q = pts[k % n];
    const m = mid(k);
    p.quadraticCurveTo(q[0], q[1], m[0], m[1]);
  }
  p.closePath();
  return p;
}

export class Mars2D {
  readonly layer = document.createElement('canvas');
  /** World area the layer covers (m). */
  readonly area: { x: number; z: number; w: number; h: number };
  private ppm = 14;
  private rails: Path2D[] = [];
  private samples: Pt[] = [];

  constructor(private track: Track, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    this.area = { x: bounds.minX - 34, z: bounds.minZ - 80, w: bounds.maxX - bounds.minX + 68, h: bounds.maxZ - bounds.minZ + 160 };
    const tr = track;
    // Every turn a junction offers (both ways round are the same curve), plus the rails.
    const polys: Poly[] = tr.edges.map((e) => e.poly);
    for (const n of tr.nodes) {
      n.links.forEach((la, a) => {
        if (!la) return;
        n.links.forEach((lb, b) => {
          if (!lb || b <= a) return;
          const cls = tr.classify(tr.arrivalHeading(n.i, a), n.ports[b]);
          if (cls === 'left' || cls === 'right') polys.push(tr.turnCurve(la.edge, (la.dir > 0 ? -1 : 1) as 1 | -1, lb.edge, lb.dir));
        });
      });
    }
    for (const p of polys) {
      const path = new Path2D();
      p.pts.forEach((q, k) => (k ? path.lineTo(q.x, q.z) : path.moveTo(q.x, q.z)));
      this.rails.push(path);
    }
    for (const e of tr.edges) for (let s = 0; s <= e.poly.length; s += 1) this.samples.push(this.at(e.poly, s));
  }

  private at(P: Poly, s: number): Pt {
    let k = 1;
    while (k < P.cum.length - 1 && P.cum[k] < s) k++;
    const a = P.pts[k - 1];
    const b = P.pts[k];
    const span = P.cum[k] - P.cum[k - 1];
    const f = span > 1e-9 ? Math.min(1, Math.max(0, (s - P.cum[k - 1]) / span)) : 0;
    return [a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f];
  }

  private clearance(x: number, z: number): number {
    let d = Infinity;
    for (const [sx, sz] of this.samples) d = Math.min(d, Math.hypot(sx - x, sz - z));
    return d;
  }

  /** Draw the ground and all scenery into the layer (again after colour changes). */
  build(t: Tuning): void {
    const A = this.area;
    const ppm = this.ppm;
    this.layer.width = Math.round(A.w * ppm);
    this.layer.height = Math.round(A.h * ppm);
    const c = this.layer.getContext('2d')!;
    c.setTransform(ppm, 0, 0, ppm, -A.x * ppm, -A.z * ppm);
    c.lineJoin = 'round';
    const R = rng(19);
    const north = this.track.edges.reduce((m, e) => Math.min(m, ...e.poly.pts.map((p) => p.z)), 0);
    const south = this.track.edges.reduce((m, e) => Math.max(m, ...e.poly.pts.map((p) => p.z)), 0);
    const base = { x: 6, z: north - 30 };

    // Sand: one colour with a few big soft patches.
    c.fillStyle = t.ground;
    c.fillRect(A.x, A.z, A.w, A.h);
    c.fillStyle = shade(t.ground, -0.05);
    for (let i = 0; i < 26; i++) c.fill(blobPath(R, A.x + R() * A.w, A.z + R() * A.h, 6 + R() * 10, 8, 0.5));

    const free = (x: number, z: number, r: number) => this.clearance(x, z) > r + 1.6 && Math.hypot(x - base.x, z - base.z) > 26 + r;
    const outline = (p: Path2D, fill: string, line: string, w: number) => {
      c.fillStyle = fill;
      c.fill(p);
      c.strokeStyle = line;
      c.lineWidth = w;
      c.stroke(p);
    };

    // Mesas: flat rock tables, a lighter top on a darker rim. Big ones round the edge.
    for (let i = 0; i < 90; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const cl = this.clearance(x, z);
      const inner = x > A.x + 30 && x < A.x + A.w - 30 && z > A.z + 76 && z < A.z + A.h - 76;
      const r = inner ? Math.min(2 + R() * 2, cl - 3) : Math.min(6 + R() * 9, cl - 4);
      if (r < 1.8 || !free(x, z, r)) continue;
      const rim = blobPath(R, x, z, r, 9, 0.4);
      outline(rim, t.cliffBand, shade(t.cliffBand, -0.3), 0.25);
      c.fillStyle = t.cliff;
      c.save();
      c.translate(x, z);
      c.scale(0.78, 0.78);
      c.translate(-x, -z);
      c.fill(rim);
      c.restore();
    }
    // Rocks: small flat pebbles.
    for (let i = 0; i < 160; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const cl = this.clearance(x, z);
      const r = Math.min(cl > 8 ? 0.5 + R() * 1.2 : 0.3 + R() * 0.5, cl - 1.6);
      if (r < 0.25 || !free(x, z, r)) continue;
      const dark = R() < 0.4;
      outline(blobPath(R, x, z, r, 6, 0.5), dark ? t.rockDark : t.rock, shade(t.rockDark, -0.25), 0.14);
    }
    // Cacti.
    for (let i = 0; i < 30; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      if (!free(x, z, 1)) continue;
      this.cactus(c, x, z, 0.6 + R() * 0.4, R() * 6);
    }

    // Mars Base 01 and friends, north of the track.
    c.fillStyle = shade(t.ground, -0.08);
    c.fill(blobPath(R, base.x, base.z + 3, 27, 10, 0.15));
    this.baseBuilding(c, t, base.x, base.z);
    this.dome(c, t, base.x + 21, base.z, 6.5);
    this.dish(c, t, base.x - 16, base.z - 3, 3.8);
    this.tower(c, t, base.x - 9, base.z - 9);
    for (const bx of [-24, -13, 17, 28]) this.flag(c, t, base.x + bx, base.z + 12, 1.6, 2.6);
    for (let i = 0; i < 8; i++) {
      const s = 0.9 + R() * 0.4;
      this.crate(c, t, base.x - 28 + R() * 56, base.z + 15 + R() * 4, s);
    }
    // A rock arch south of the track.
    this.arch(c, t, -12, south + 24, R);
  }

  private cactus(c: CanvasRenderingContext2D, x: number, z: number, s: number, a: number): void {
    const p = new Path2D();
    p.arc(x, z, 0.45 * s, 0, Math.PI * 2);
    for (const k of [0, 1]) {
      const aa = a + k * Math.PI;
      p.moveTo(x + Math.cos(aa) * 0.65 * s + 0.26 * s, z + Math.sin(aa) * 0.65 * s);
      p.arc(x + Math.cos(aa) * 0.65 * s, z + Math.sin(aa) * 0.65 * s, 0.26 * s, 0, Math.PI * 2);
    }
    c.fillStyle = '#56663f';
    c.fill(p);
    c.strokeStyle = '#33401f';
    c.lineWidth = 0.12;
    c.stroke(p);
  }

  private crate(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, s: number): void {
    c.fillStyle = t.metal;
    c.strokeStyle = shade(t.metal, -0.4);
    c.lineWidth = 0.1;
    c.beginPath();
    c.rect(x - s / 2, z - s / 2, s, s);
    c.fill();
    c.stroke();
  }

  private baseBuilding(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number): void {
    const w = 20;
    const d = 12;
    c.fillStyle = t.metal;
    c.strokeStyle = shade(t.metal, -0.45);
    c.lineWidth = 0.25;
    c.beginPath();
    c.roundRect(x - w / 2, z - d / 2, w, d, 0.8);
    c.fill();
    c.stroke();
    c.fillStyle = shade(t.metal, -0.3);
    c.beginPath();
    c.roundRect(x - 6.5, z - 2.2, 13, 4.4, 0.5);
    c.fill();
    c.fillStyle = '#f2efe9';
    c.font = 'bold 2px Rajdhani, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('MARS BASE 01', x, z + 0.15);
    c.fillStyle = t.lamp;
    c.fillRect(x - w / 2 + 1.5, z + d / 2 - 1, w - 3, 0.35);
    this.flag(c, t, x - 7.5, z + d / 2 + 0.4, 2.4, 3.8);
    this.flag(c, t, x + 7.5, z + d / 2 + 0.4, 2.4, 3.8);
  }

  private tower(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number): void {
    c.fillStyle = t.metal;
    c.strokeStyle = shade(t.metal, -0.45);
    c.lineWidth = 0.2;
    c.beginPath();
    c.roundRect(x - 1.5, z - 1.5, 3, 3, 0.4);
    c.fill();
    c.stroke();
    c.fillStyle = t.lamp;
    for (const [dx, dz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
      c.beginPath();
      c.arc(x + dx, z + dz, 0.25, 0, Math.PI * 2);
      c.fill();
    }
  }

  private dish(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, r: number): void {
    c.fillStyle = '#e6e2dc';
    c.strokeStyle = shade(t.metal, -0.45);
    c.lineWidth = 0.2;
    c.beginPath();
    c.arc(x, z, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    c.strokeStyle = '#b9b4ae';
    c.beginPath();
    c.arc(x, z, r * 0.62, 0, Math.PI * 2);
    c.stroke();
    c.fillStyle = '#ff5a3a';
    c.beginPath();
    c.arc(x, z, 0.35, 0, Math.PI * 2);
    c.fill();
  }

  private dome(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, r: number): void {
    c.fillStyle = '#e8ddd6';
    c.strokeStyle = shade(t.metal, -0.45);
    c.lineWidth = 0.25;
    c.beginPath();
    c.arc(x, z, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // Geodesic panels as flat lines.
    c.strokeStyle = '#b8a9a2';
    c.lineWidth = 0.12;
    for (let ring = 1; ring <= 2; ring++) {
      c.beginPath();
      c.arc(x, z, (r * ring) / 3, 0, Math.PI * 2);
      c.stroke();
    }
    c.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      c.moveTo(x, z);
      c.lineTo(x + Math.cos(a) * r, z + Math.sin(a) * r);
    }
    c.stroke();
  }

  /** A red banner with the Robotag robot head on it. */
  private flag(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, w: number, l: number): void {
    c.fillStyle = t.banner;
    c.strokeStyle = shade(t.banner, -0.45);
    c.lineWidth = 0.12;
    c.beginPath();
    c.moveTo(x - w / 2, z);
    c.lineTo(x + w / 2, z);
    c.lineTo(x + w / 2, z + l);
    c.lineTo(x, z + l - w * 0.3);
    c.lineTo(x - w / 2, z + l);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = '#f4e9e4';
    const s = w * 0.44;
    c.beginPath();
    c.roundRect(x - s / 2, z + l * 0.22, s, s * 0.8, s * 0.2);
    c.fill();
    c.fillStyle = t.banner;
    c.fillRect(x - s * 0.28, z + l * 0.22 + s * 0.25, s * 0.18, s * 0.18);
    c.fillRect(x + s * 0.1, z + l * 0.22 + s * 0.25, s * 0.18, s * 0.18);
  }

  private arch(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, R: () => number): void {
    const line = shade(t.cliffBand, -0.3);
    for (const dx of [-8, 8]) {
      const p = blobPath(R, x + dx, z, 3.2, 9, 0.3);
      c.fillStyle = t.cliffBand;
      c.fill(p);
      c.strokeStyle = line;
      c.lineWidth = 0.25;
      c.stroke(p);
    }
    c.lineCap = 'round';
    c.strokeStyle = line;
    c.lineWidth = 3.1;
    c.beginPath();
    c.moveTo(x - 8, z);
    c.quadraticCurveTo(x, z - 2, x + 8, z);
    c.stroke();
    c.strokeStyle = t.cliff;
    c.lineWidth = 2.6;
    c.stroke();
    c.lineCap = 'butt';
  }

  /** Ground layer (call with the world transform set). */
  drawGround(c: CanvasRenderingContext2D): void {
    const A = this.area;
    c.drawImage(this.layer, A.x, A.z, A.w, A.h);
  }

  /** Clean rails, round junction plates, and your picked rails in the glow colour. */
  drawTrack(c: CanvasRenderingContext2D, t: Tuning, glow: (Poly | undefined)[], px: number): void {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const line = shade(t.metal, -0.55);
    for (const n of this.track.nodes) {
      c.fillStyle = shade(t.metal, -0.1);
      c.strokeStyle = line;
      c.lineWidth = Math.max(0.16, 1.2 / px);
      c.beginPath();
      c.arc(n.pos.x, n.pos.z, PLATE_R, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    const w = Math.max(0.42, 2.2 / px);
    c.strokeStyle = line;
    c.lineWidth = w + Math.max(0.16, 1.6 / px);
    for (const r of this.rails) c.stroke(r);
    c.strokeStyle = t.rail;
    c.lineWidth = w;
    for (const r of this.rails) c.stroke(r);
    // Your rails: a flat strip in the glow colour.
    c.strokeStyle = t.glow;
    c.lineWidth = w * 0.55;
    for (const p of glow) {
      if (!p) continue;
      c.beginPath();
      p.pts.forEach((q, k) => (k ? c.lineTo(q.x, q.z) : c.moveTo(q.x, q.z)));
      c.stroke();
    }
  }

  /** A flat gold coin. */
  drawCoin(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, _y: number, r: number, _spin: number): void {
    c.fillStyle = shade(t.coin, -0.35);
    c.beginPath();
    c.arc(x, z, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = t.coin;
    c.beginPath();
    c.arc(x, z, r * 0.72, 0, Math.PI * 2);
    c.fill();
  }

  /**
   * A one-wheel robot from above, flat: wheel under a rounded head, face screen at the front,
   * side lights in its colour. `scale` grows it on small screens.
   */
  drawRobot(c: CanvasRenderingContext2D, r: Rider, accent: string, body: string, scale: number, _lean: number): void {
    c.save();
    c.translate(r.pos.x, r.pos.z);
    c.rotate(Math.atan2(r.tan.z, r.tan.x));
    c.scale(scale, scale);
    const line = '#1d2230';
    c.lineWidth = 0.07;
    c.strokeStyle = line;
    // Wheel, peeking out in front and behind.
    c.fillStyle = line;
    c.beginPath();
    c.roundRect(-0.56, -0.13, 1.12, 0.26, 0.12);
    c.fill();
    // Head.
    c.fillStyle = body;
    c.beginPath();
    c.roundRect(-0.41, -0.49, 0.82, 0.98, 0.22);
    c.fill();
    c.stroke();
    // Face screen with two eyes at the front.
    c.fillStyle = line;
    c.beginPath();
    c.roundRect(0.24, -0.34, 0.14, 0.68, 0.05);
    c.fill();
    c.fillStyle = accent;
    c.fillRect(0.28, -0.2, 0.07, 0.12);
    c.fillRect(0.28, 0.08, 0.07, 0.12);
    // Side lights.
    for (const s of [-1, 1]) {
      c.fillStyle = accent;
      c.beginPath();
      c.arc(0, s * 0.5, 0.15, 0, Math.PI * 2);
      c.fill();
      c.stroke();
    }
    c.restore();
  }
}
