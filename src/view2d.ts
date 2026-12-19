// The 2D version's Mars look, seen from above (after Vlad's Robotag Mars concept): orange sand,
// faceted rocks, layered mesas, Mars Base 01 with its tower, dish and dome, rails on sleepers
// with steel junction plates, and the white one-wheel robots. The sun is up-left, so every
// shadow falls down-right, longer for taller things.
//
// Everything is drawn in metres (x right, z down the screen). The ground and scenery are drawn
// once into a big canvas; rails, coins and robots are drawn every frame so they stay sharp.
import type { Track, Poly } from './track';
import type { Rider } from './rider';
import type { Tuning } from './tuning';

/** Shadow offset per metre of height. */
const SUN = { x: 0.55, z: 0.7 };
const SHADOW = 'rgba(70, 22, 8, 0.28)';
const PLATE_R = 2.7;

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

function blob(R: () => number, x: number, z: number, r: number, n: number, jitter: number): Pt[] {
  const out: Pt[] = [];
  const a0 = R() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const a = a0 + (k / n) * Math.PI * 2;
    const rr = r * (1 - jitter / 2 + R() * jitter);
    out.push([x + Math.cos(a) * rr, z + Math.sin(a) * rr]);
  }
  return out;
}

function polyFill(c: CanvasRenderingContext2D, pts: Pt[], dx = 0, dz = 0): void {
  c.beginPath();
  pts.forEach(([x, z], k) => (k ? c.lineTo(x + dx, z + dz) : c.moveTo(x + dx, z + dz)));
  c.closePath();
  c.fill();
}

function scaleAbout(pts: Pt[], cx: number, cz: number, s: number, dx = 0, dz = 0): Pt[] {
  return pts.map(([x, z]) => [cx + (x - cx) * s + dx, cz + (z - cz) * s + dz]);
}

export class Mars2D {
  readonly layer = document.createElement('canvas');
  /** World area the layer covers (m). */
  readonly area: { x: number; z: number; w: number; h: number };
  private ppm = 14;
  private lowY: number;
  private rails: Path2D[] = [];
  private raisedShadows = new Path2D();
  private posts = new Path2D();
  private sleepers = new Path2D();
  private turnCurves: Poly[] = [];
  private samples: Pt[] = [];

  constructor(private track: Track, bounds: { minX: number; maxX: number; minZ: number; maxZ: number }) {
    this.area = { x: bounds.minX - 34, z: bounds.minZ - 80, w: bounds.maxX - bounds.minX + 68, h: bounds.maxZ - bounds.minZ + 160 };
    this.lowY = Math.min(...track.edges.flatMap((e) => e.poly.pts.map((p) => p.y)));
    this.buildTrackPaths();
  }

  private height(y: number): number {
    return Math.max(0, y - this.lowY);
  }

  /** Rails, junction curves, sleepers, posts and raised-rail shadows as reusable paths. */
  private buildTrackPaths(): void {
    const tr = this.track;
    // Every turn a junction offers (both ways round are the same curve).
    for (const n of tr.nodes) {
      n.links.forEach((la, a) => {
        if (!la) return;
        n.links.forEach((lb, b) => {
          if (!lb || b <= a) return;
          const cls = tr.classify(tr.arrivalHeading(n.i, a), n.ports[b]);
          if (cls !== 'left' && cls !== 'right') return;
          this.turnCurves.push(tr.turnCurve(la.edge, (la.dir > 0 ? -1 : 1) as 1 | -1, lb.edge, lb.dir));
        });
      });
    }
    const polys = [...tr.edges.map((e) => e.poly), ...this.turnCurves];
    for (const p of polys) {
      const path = new Path2D();
      p.pts.forEach((q, k) => (k ? path.lineTo(q.x, q.z) : path.moveTo(q.x, q.z)));
      this.rails.push(path);
    }
    // Sleepers every 0.9 m, posts and shadows where the rail is raised.
    for (const e of tr.edges) {
      const P = e.poly;
      let raised = false;
      let wasUp = false;
      const sh = new Path2D();
      for (let s = 0, k = 0; s <= P.length; s += 0.9, k++) {
        const [x, y, z, tx, tz] = this.at(P, s);
        this.samples.push([x, z]);
        const nearNode = tr.nodes.some((n) => Math.hypot(n.pos.x - x, n.pos.z - z) < PLATE_R - 0.2);
        const h = this.height(y);
        if (h > 0.3) {
          raised = true;
          const o = h + 0.2;
          if (wasUp) sh.lineTo(x + SUN.x * o, z + SUN.z * o);
          else sh.moveTo(x + SUN.x * o, z + SUN.z * o);
          wasUp = true;
          if (k % 3 === 0 && !nearNode) this.posts.rect(x + SUN.x * o * 0.5 - 0.15, z + SUN.z * o * 0.5 - 0.15, 0.3, 0.3);
        } else wasUp = false;
        if (nearNode) continue;
        // A 1.25 x 0.32 m sleeper across the rail.
        const nx = -tz;
        const nz = tx;
        const a = 0.625;
        const b = 0.16;
        this.sleepers.moveTo(x + nx * a + tx * b, z + nz * a + tz * b);
        this.sleepers.lineTo(x - nx * a + tx * b, z - nz * a + tz * b);
        this.sleepers.lineTo(x - nx * a - tx * b, z - nz * a - tz * b);
        this.sleepers.lineTo(x + nx * a - tx * b, z + nz * a - tz * b);
        this.sleepers.closePath();
      }
      if (raised) this.raisedShadows.addPath(sh);
    }
  }

  private at(P: Poly, s: number): [number, number, number, number, number] {
    let k = 1;
    while (k < P.cum.length - 1 && P.cum[k] < s) k++;
    const a = P.pts[k - 1];
    const b = P.pts[k];
    const span = P.cum[k] - P.cum[k - 1];
    const f = span > 1e-9 ? Math.min(1, Math.max(0, (s - P.cum[k - 1]) / span)) : 0;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const l = Math.hypot(dx, dz) || 1;
    return [a.x + dx * f, a.y + (b.y - a.y) * f, a.z + dz * f, dx / l, dz / l];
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
    const R = rng(19);

    // Sand: base colour, darker patches, wind ripples, pebbles.
    c.fillStyle = t.ground;
    c.fillRect(A.x, A.z, A.w, A.h);
    c.globalAlpha = 0.35;
    c.fillStyle = t.ground2;
    for (let i = 0; i < 260; i++) {
      c.beginPath();
      c.ellipse(A.x + R() * A.w, A.z + R() * A.h, 2 + R() * 7, 1.5 + R() * 4, R() * 3, 0, Math.PI * 2);
      c.fill();
    }
    c.globalAlpha = 0.18;
    c.strokeStyle = shade(t.ground, 0.25);
    c.lineWidth = 0.18;
    for (let i = 0; i < 220; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const l = 2 + R() * 4;
      c.beginPath();
      c.moveTo(x, z);
      c.quadraticCurveTo(x + l / 2, z - 0.6, x + l, z);
      c.stroke();
    }
    c.globalAlpha = 1;
    for (let i = 0; i < 900; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const r = 0.08 + R() * 0.16;
      c.fillStyle = R() < 0.5 ? shade(t.ground, -0.22) : shade(t.ground, 0.18);
      c.fillRect(x, z, r, r);
    }

    // Base yard: packed darker ground north of the track.
    const base = { x: 6, z: this.track.edges.reduce((m, e) => Math.min(m, ...e.poly.pts.map((p) => p.z)), 0) - 30 };
    c.fillStyle = shade(t.ground, -0.08);
    c.beginPath();
    c.ellipse(base.x, base.z + 4, 30, 15, 0, 0, Math.PI * 2);
    c.fill();

    // Things are placed tallest-last so shadows fall on lower things.
    type Item = { h: number; draw: () => void };
    const items: Item[] = [];
    const free = (x: number, z: number, r: number) => this.clearance(x, z) > r + 1.4 && Math.hypot(x - base.x, z - base.z) > 24 + r;

    // Rocks: faceted chunks, small near the rails.
    for (let i = 0; i < 520; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const cl = this.clearance(x, z);
      const r = Math.min(cl > 8 ? 0.4 + R() * 1.6 : 0.25 + R() * 0.6, cl - 1.4);
      if (r < 0.2 || !free(x, z, r)) continue;
      const pts = blob(R, x, z, r, 6 + Math.floor(R() * 3), 0.5);
      const dark = R() < 0.35;
      const h = r * 0.8;
      items.push({ h, draw: () => this.rock(c, t, pts, x, z, h, dark) });
    }
    // Mesas: layered rock tables, big ones round the edge, small ones between the rails.
    for (let i = 0; i < 140; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      const cl = this.clearance(x, z);
      const inner = x > A.x + 30 && x < A.x + A.w - 30 && z > A.z + 76 && z < A.z + A.h - 76;
      const r = inner ? Math.min(2 + R() * 2.5, cl - 3) : Math.min(5 + R() * 9, cl - 4);
      if (r < 1.6 || !free(x, z, r)) continue;
      const h = inner ? 1.5 + R() * 2 : 4 + R() * 9;
      const pts = blob(R, x, z, r, 9 + Math.floor(R() * 4), 0.45);
      items.push({ h, draw: () => this.mesa(c, t, pts, x, z, h, R) });
    }
    // Cacti and crates.
    for (let i = 0; i < 40; i++) {
      const x = A.x + R() * A.w;
      const z = A.z + R() * A.h;
      if (!free(x, z, 1)) continue;
      items.push({ h: 1.5, draw: () => this.cactus(c, x, z, 0.5 + R() * 0.4, R() * 6) });
    }
    for (let i = 0; i < 18; i++) {
      const x = base.x + (R() - 0.5) * 60;
      const z = base.z + 12 + (R() - 0.5) * 18;
      if (this.clearance(x, z) < 3) continue;
      const s = 0.8 + R() * 0.6;
      items.push({ h: s, draw: () => this.crate(c, x, z, s, R() * 0.8) });
    }

    items.sort((a, b) => a.h - b.h);
    for (const it of items) it.draw();

    // Mars Base 01 and friends.
    this.baseBuilding(c, t, base.x, base.z);
    this.dome(c, t, base.x + 22, base.z - 2, 7);
    this.dish(c, t, base.x - 17, base.z - 6, 4.2);
    this.tower(c, t, base.x - 7, base.z - 10);
    // Banners along the yard.
    for (const bx of [-26, -14, 18, 30]) this.banner(c, t, base.x + bx, base.z + 13);
    // A natural arch south of the track and a tunnel door in the east.
    const south = this.track.edges.reduce((m, e) => Math.max(m, ...e.poly.pts.map((p) => p.z)), 0);
    this.arch(c, t, -12, south + 24, R);
    this.banner(c, t, 16, south + 12);
    this.banner(c, t, -30, south + 12);
  }

  private rock(c: CanvasRenderingContext2D, t: Tuning, pts: Pt[], x: number, z: number, h: number, dark: boolean): void {
    const base = dark ? t.rockDark : t.rock;
    c.fillStyle = SHADOW;
    polyFill(c, pts, SUN.x * h, SUN.z * h);
    c.fillStyle = shade(base, -0.18);
    polyFill(c, pts);
    c.fillStyle = base;
    polyFill(c, scaleAbout(pts, x, z, 0.78, -0.08 * h, -0.1 * h));
    c.fillStyle = shade(base, 0.16);
    polyFill(c, scaleAbout(pts, x, z, 0.42, -0.18 * h, -0.22 * h));
  }

  private mesa(c: CanvasRenderingContext2D, t: Tuning, pts: Pt[], x: number, z: number, h: number, R: () => number): void {
    c.fillStyle = SHADOW;
    for (let k = 0; k <= 6; k++) polyFill(c, pts, (SUN.x * h * k) / 6, (SUN.z * h * k) / 6);
    const layers = Math.max(2, Math.round(h / 1.6));
    for (let k = 0; k < layers; k++) {
      const s = 1 - (k / layers) * 0.28;
      const lift = (k / layers) * h * 0.12;
      const layer = scaleAbout(pts, x, z, s, -lift * 0.6, -lift);
      c.fillStyle = shade(k % 2 ? t.cliffBand : t.cliff, -0.25 + (k / layers) * 0.25);
      polyFill(c, layer, 0.12, 0.18);
      c.fillStyle = k % 2 ? t.cliffBand : t.cliff;
      polyFill(c, layer);
    }
    // Flat lit top with a few cracks.
    const top = scaleAbout(pts, x, z, 0.7, -h * 0.07, -h * 0.12);
    c.fillStyle = shade(t.cliff, 0.14);
    polyFill(c, top);
    c.strokeStyle = shade(t.cliff, -0.2);
    c.lineWidth = 0.12;
    for (let i = 0; i < 3; i++) {
      const [ax, az] = top[Math.floor(R() * top.length)];
      c.beginPath();
      c.moveTo(ax, az);
      c.lineTo(ax + (x - ax) * (0.3 + R() * 0.3), az + (z - az) * (0.3 + R() * 0.3));
      c.stroke();
    }
  }

  private cactus(c: CanvasRenderingContext2D, x: number, z: number, s: number, a: number): void {
    c.fillStyle = SHADOW;
    c.beginPath();
    c.ellipse(x + SUN.x * 1.2, z + SUN.z * 1.2, 0.4 * s, 1.3 * s, Math.atan2(SUN.z, SUN.x) + Math.PI / 2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#3f4c30';
    c.beginPath();
    c.arc(x, z, 0.42 * s, 0, Math.PI * 2);
    c.fill();
    for (const k of [0, 1]) {
      const aa = a + k * Math.PI;
      c.beginPath();
      c.arc(x + Math.cos(aa) * 0.6 * s, z + Math.sin(aa) * 0.6 * s, 0.24 * s, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = '#5c6d45';
    c.beginPath();
    c.arc(x - 0.08, z - 0.1, 0.24 * s, 0, Math.PI * 2);
    c.fill();
  }

  private crate(c: CanvasRenderingContext2D, x: number, z: number, s: number, a: number): void {
    c.save();
    c.translate(x, z);
    c.rotate(a);
    c.fillStyle = SHADOW;
    c.fillRect(-s / 2 + SUN.x * s, -s / 2 + SUN.z * s, s, s);
    c.fillStyle = '#6a6c74';
    c.fillRect(-s / 2, -s / 2, s, s);
    c.strokeStyle = '#4a4c54';
    c.lineWidth = 0.08;
    c.strokeRect(-s / 2 + 0.06, -s / 2 + 0.06, s - 0.12, s - 0.12);
    c.beginPath();
    c.moveTo(-s / 2 + 0.06, -s / 2 + 0.06);
    c.lineTo(s / 2 - 0.06, s / 2 - 0.06);
    c.stroke();
    c.restore();
  }

  private baseBuilding(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number): void {
    const w = 20;
    const d = 12;
    const h = 11;
    c.fillStyle = SHADOW;
    for (let k = 0; k <= 8; k++) c.fillRect(x - w / 2 + (SUN.x * h * k) / 8, z - d / 2 + (SUN.z * h * k) / 8, w, d);
    // Front wall (seen a little from the south) and roof.
    c.fillStyle = shade(t.metal, -0.25);
    c.fillRect(x - w / 2, z - d / 2 + 1.6, w, d);
    c.fillStyle = t.metal;
    c.fillRect(x - w / 2, z - d / 2, w, d);
    c.strokeStyle = shade(t.metal, -0.15);
    c.lineWidth = 0.12;
    for (let k = 1; k < 5; k++) {
      c.beginPath();
      c.moveTo(x - w / 2 + (w * k) / 5, z - d / 2);
      c.lineTo(x - w / 2 + (w * k) / 5, z + d / 2);
      c.stroke();
    }
    c.fillStyle = shade(t.metal, 0.12);
    c.fillRect(x - w / 2 + 0.5, z - d / 2 + 0.5, w - 1, 1.2);
    // Roof sign.
    c.fillStyle = shade(t.metal, -0.35);
    c.fillRect(x - 6, z - 2.2, 12, 4.4);
    c.fillStyle = '#e9e6e2';
    c.font = 'bold 1.9px Rajdhani, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('MARS BASE 01', x, z + 0.1);
    // Lamp strip on the front and two big banners.
    c.fillStyle = t.lamp;
    c.fillRect(x - w / 2 + 1, z + d / 2 + 1.2, w - 2, 0.3);
    this.flag(c, t, x - 7.5, z + d / 2 + 1.6, 2.4, 4);
    this.flag(c, t, x + 7.5, z + d / 2 + 1.6, 2.4, 4);
  }

  private tower(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number): void {
    const h = 24;
    c.strokeStyle = SHADOW;
    c.lineWidth = 1.6;
    c.beginPath();
    c.moveTo(x, z);
    c.lineTo(x + SUN.x * h, z + SUN.z * h);
    c.stroke();
    c.fillStyle = shade(t.metal, -0.3);
    c.fillRect(x - 1.4, z - 1.4, 2.8, 2.8);
    c.fillStyle = t.metal;
    c.fillRect(x - 1, z - 1.2, 2, 2);
    c.fillStyle = t.lamp;
    for (const [dx, dz] of [[-0.6, -0.8], [0.6, -0.8], [-0.6, 0.4], [0.6, 0.4]]) c.fillRect(x + dx - 0.15, z + dz - 0.15, 0.3, 0.3);
    c.fillStyle = '#ffdca0';
    c.beginPath();
    c.arc(x, z - 0.3, 0.35, 0, Math.PI * 2);
    c.fill();
  }

  private dish(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, r: number): void {
    c.fillStyle = SHADOW;
    c.beginPath();
    c.ellipse(x + SUN.x * 5, z + SUN.z * 5, r, r * 0.7, 0.4, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = shade(t.metal, -0.3);
    c.fillRect(x - 1.2, z - 1.2, 2.4, 2.4);
    c.fillStyle = '#d9d6d2';
    c.beginPath();
    c.ellipse(x - 0.6, z - 1, r, r * 0.8, -0.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#b9b5b1';
    c.beginPath();
    c.ellipse(x - 0.3, z - 0.8, r * 0.7, r * 0.55, -0.5, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = '#6a6c74';
    c.lineWidth = 0.15;
    c.beginPath();
    c.moveTo(x - 0.3, z - 0.8);
    c.lineTo(x - 2.4, z - 3.4);
    c.stroke();
    c.fillStyle = '#ff5a3a';
    c.beginPath();
    c.arc(x - 2.4, z - 3.4, 0.3, 0, Math.PI * 2);
    c.fill();
  }

  private dome(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, r: number): void {
    c.fillStyle = SHADOW;
    c.beginPath();
    c.arc(x + SUN.x * r * 0.8, z + SUN.z * r * 0.8, r, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = shade(t.metal, -0.2);
    c.beginPath();
    c.arc(x, z, r + 0.5, 0, Math.PI * 2);
    c.fill();
    const g = c.createRadialGradient(x - r * 0.35, z - r * 0.4, r * 0.1, x, z, r);
    g.addColorStop(0, '#f1e4dc');
    g.addColorStop(1, '#9c8a86');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, z, r, 0, Math.PI * 2);
    c.fill();
    // Geodesic lines.
    c.strokeStyle = 'rgba(90, 80, 82, 0.55)';
    c.lineWidth = 0.1;
    for (let ring = 1; ring <= 3; ring++) {
      const rr = (r * ring) / 3.2;
      const n = ring * 6;
      c.beginPath();
      for (let k = 0; k <= n; k++) {
        const a = (k / n) * Math.PI * 2 + ring * 0.3;
        const px = x + Math.cos(a) * rr;
        const pz = z + Math.sin(a) * rr;
        if (k) c.lineTo(px, pz);
        else c.moveTo(px, pz);
        c.moveTo(px, pz);
        c.lineTo(x + Math.cos(a) * (rr - r / 3.2), z + Math.sin(a) * (rr - r / 3.2));
        c.moveTo(px, pz);
      }
      c.stroke();
      c.beginPath();
      c.arc(x, z, rr, 0, Math.PI * 2);
      c.stroke();
    }
  }

  private banner(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number): void {
    c.strokeStyle = SHADOW;
    c.lineWidth = 0.3;
    c.beginPath();
    c.moveTo(x, z);
    c.lineTo(x + SUN.x * 4.5, z + SUN.z * 4.5);
    c.stroke();
    c.fillStyle = '#4a4c54';
    c.fillRect(x - 0.25, z - 0.25, 0.5, 0.5);
    this.flag(c, t, x, z + 0.3, 1.5, 2.6);
  }

  /** A red banner with the Robotag robot head on it. */
  private flag(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, w: number, l: number): void {
    c.fillStyle = shade(t.banner, -0.3);
    c.fillRect(x - w / 2 + 0.12, z + 0.12, w, l);
    c.fillStyle = t.banner;
    c.beginPath();
    c.moveTo(x - w / 2, z);
    c.lineTo(x + w / 2, z);
    c.lineTo(x + w / 2, z + l);
    c.lineTo(x, z + l - w * 0.3);
    c.lineTo(x - w / 2, z + l);
    c.closePath();
    c.fill();
    c.fillStyle = '#f4e9e4';
    const s = w * 0.42;
    c.beginPath();
    c.roundRect(x - s / 2, z + l * 0.25, s, s * 0.8, s * 0.2);
    c.fill();
    c.fillStyle = t.banner;
    c.fillRect(x - s * 0.28, z + l * 0.25 + s * 0.25, s * 0.18, s * 0.18);
    c.fillRect(x + s * 0.1, z + l * 0.25 + s * 0.25, s * 0.18, s * 0.18);
  }

  private arch(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, R: () => number): void {
    // Two pillars and the span between them; its shadow has a hole where the arch opens.
    const h = 13;
    const pillars: Pt[][] = [blob(R, x - 8, z, 3.4, 9, 0.35), blob(R, x + 8, z, 3.4, 9, 0.35)];
    c.fillStyle = SHADOW;
    for (const p of pillars) for (let k = 0; k <= 6; k++) polyFill(c, p, (SUN.x * h * k) / 6, (SUN.z * h * k) / 6);
    c.lineWidth = 3.2;
    c.strokeStyle = SHADOW;
    c.beginPath();
    c.moveTo(x - 8 + SUN.x * h, z + SUN.z * h);
    c.lineTo(x + 8 + SUN.x * h, z + SUN.z * h);
    c.stroke();
    pillars.forEach((p, k) => this.mesa(c, t, p, k ? x + 8 : x - 8, z, h * 0.6, R));
    c.lineCap = 'round';
    c.lineWidth = 3;
    c.strokeStyle = shade(t.cliff, -0.15);
    c.beginPath();
    c.moveTo(x - 8, z + 0.4);
    c.quadraticCurveTo(x, z - 1.6, x + 8, z + 0.4);
    c.stroke();
    c.lineWidth = 2.2;
    c.strokeStyle = shade(t.cliff, 0.12);
    c.beginPath();
    c.moveTo(x - 8, z - 0.2);
    c.quadraticCurveTo(x, z - 2.2, x + 8, z - 0.2);
    c.stroke();
    c.lineCap = 'butt';
  }

  /** Ground layer (call with the world transform set). */
  drawGround(c: CanvasRenderingContext2D): void {
    const A = this.area;
    c.drawImage(this.layer, A.x, A.z, A.w, A.h);
  }

  /** Rails on sleepers, steel junction plates, and your picked rails glowing. */
  drawTrack(c: CanvasRenderingContext2D, t: Tuning, glow: (Poly | undefined)[], px: number): void {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = SHADOW;
    c.lineWidth = 0.5;
    c.stroke(this.raisedShadows);
    c.fillStyle = shade(t.sleeper, -0.35);
    c.fill(this.posts);
    // Junction plates.
    for (const n of this.track.nodes) {
      const h = this.height(n.pos.y);
      if (h > 0.3) {
        c.fillStyle = SHADOW;
        c.beginPath();
        c.arc(n.pos.x + SUN.x * h, n.pos.z + SUN.z * h, PLATE_R, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = shade(t.metal, -0.45);
      c.beginPath();
      c.arc(n.pos.x + 0.12, n.pos.z + 0.18, PLATE_R, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = shade(t.metal, -0.15);
      c.beginPath();
      c.arc(n.pos.x, n.pos.z, PLATE_R, 0, Math.PI * 2);
      c.fill();
      c.strokeStyle = shade(t.metal, -0.35);
      c.lineWidth = 0.1;
      c.beginPath();
      c.arc(n.pos.x, n.pos.z, PLATE_R - 0.35, 0, Math.PI * 2);
      c.stroke();
      c.fillStyle = shade(t.metal, 0.2);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.2;
        c.fillRect(n.pos.x + Math.cos(a) * (PLATE_R - 0.18) - 0.06, n.pos.z + Math.sin(a) * (PLATE_R - 0.18) - 0.06, 0.12, 0.12);
      }
    }
    // Sleepers, then the rail (dark edge, metal, highlight).
    c.fillStyle = shade(t.sleeper, -0.3);
    c.save();
    c.translate(0.06, 0.09);
    c.fill(this.sleepers);
    c.restore();
    c.fillStyle = t.sleeper;
    c.fill(this.sleepers);
    const w = Math.max(0.34, 1.6 / px);
    c.strokeStyle = shade(t.rail, -0.6);
    c.lineWidth = w + 0.12;
    for (const r of this.rails) c.stroke(r);
    c.strokeStyle = t.rail;
    c.lineWidth = w;
    for (const r of this.rails) c.stroke(r);
    c.strokeStyle = shade(t.rail, 0.5);
    c.lineWidth = w * 0.3;
    c.save();
    c.translate(-w * 0.18, -w * 0.18);
    for (const r of this.rails) c.stroke(r);
    c.restore();
    // Glow strip on your rails.
    c.strokeStyle = t.glow;
    c.lineWidth = w * 0.45;
    c.shadowColor = t.glow;
    c.shadowBlur = 10;
    for (const p of glow) {
      if (!p) continue;
      c.beginPath();
      p.pts.forEach((q, k) => (k ? c.lineTo(q.x, q.z) : c.moveTo(q.x, q.z)));
      c.stroke();
    }
    c.shadowBlur = 0;
  }

  /** A gold coin, spinning a little. */
  drawCoin(c: CanvasRenderingContext2D, t: Tuning, x: number, z: number, y: number, r: number, spin: number): void {
    const h = this.height(y) + 0.9;
    const sx = 0.35 + 0.65 * Math.abs(Math.cos(spin));
    c.fillStyle = SHADOW;
    c.beginPath();
    c.ellipse(x + SUN.x * h, z + SUN.z * h, r * sx, r, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = shade(t.coin, -0.4);
    c.beginPath();
    c.ellipse(x, z, r * sx, r, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = t.coin;
    c.beginPath();
    c.ellipse(x, z, r * sx * 0.78, r * 0.78, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = shade(t.coin, 0.6);
    c.beginPath();
    c.ellipse(x - r * 0.2 * sx, z - r * 0.25, r * sx * 0.25, r * 0.22, 0, 0, Math.PI * 2);
    c.fill();
  }

  /**
   * A one-wheel robot from above: wheel under a big rounded head, face screen at the front,
   * glowing side lights in its colour. `scale` grows it on small screens.
   */
  drawRobot(c: CanvasRenderingContext2D, r: Rider, accent: string, body: string, scale: number, lean: number): void {
    const h = this.height(r.pos.y) + 1.4;
    c.save();
    c.translate(r.pos.x, r.pos.z);
    // Shadow (not rotated with the robot).
    c.fillStyle = SHADOW;
    c.beginPath();
    c.ellipse(SUN.x * h * 0.6 * scale, SUN.z * h * 0.6 * scale, 0.55 * scale, 0.5 * scale, 0, 0, Math.PI * 2);
    c.fill();
    c.rotate(Math.atan2(r.tan.z, r.tan.x));
    c.scale(scale, scale);
    c.translate(lean, 0);
    // Wheel, peeking out in front and behind.
    c.fillStyle = '#1c1c22';
    c.beginPath();
    c.roundRect(-0.55, -0.13, 1.1, 0.26, 0.12);
    c.fill();
    // Head.
    c.fillStyle = shade(body, -0.3);
    c.beginPath();
    c.roundRect(-0.39, -0.47, 0.82, 0.98, 0.2);
    c.fill();
    c.fillStyle = body;
    c.beginPath();
    c.roundRect(-0.41, -0.49, 0.78, 0.94, 0.2);
    c.fill();
    c.fillStyle = shade(body, 0.35);
    c.beginPath();
    c.roundRect(-0.3, -0.38, 0.4, 0.5, 0.12);
    c.fill();
    // Face screen with two eyes at the front.
    c.fillStyle = '#1d2230';
    c.beginPath();
    c.roundRect(0.26, -0.34, 0.14, 0.68, 0.05);
    c.fill();
    c.fillStyle = accent;
    c.fillRect(0.3, -0.2, 0.07, 0.12);
    c.fillRect(0.3, 0.08, 0.07, 0.12);
    // Side lights.
    c.shadowColor = accent;
    c.shadowBlur = 12;
    for (const s of [-1, 1]) {
      c.fillStyle = '#8b8f9a';
      c.beginPath();
      c.arc(0, s * 0.5, 0.15, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = accent;
      c.beginPath();
      c.arc(0, s * 0.5, 0.1, 0, Math.PI * 2);
      c.fill();
    }
    c.shadowBlur = 0;
    c.restore();
  }
}
