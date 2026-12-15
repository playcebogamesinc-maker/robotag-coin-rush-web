// The railway: nodes (junctions) joined by edges (rails), exported from the engine game's
// scene by tools/export_track.py. Robots ride along edges and through junction curves.
import * as THREE from 'three';
import data from './data/track.json';

export interface Poly {
  pts: THREE.Vector3[];
  cum: number[];
  length: number;
}

export function makePoly(pts: THREE.Vector3[]): Poly {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, cum, length: cum[cum.length - 1] };
}

/** Position and unit tangent at distance s along a polyline. */
export function polyAt(p: Poly, s: number, pos: THREE.Vector3, tan: THREE.Vector3): void {
  s = Math.min(Math.max(s, 0), p.length);
  let lo = 0;
  let hi = p.cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (p.cum[mid] <= s) lo = mid;
    else hi = mid;
  }
  const span = p.cum[hi] - p.cum[lo];
  const f = span > 1e-9 ? (s - p.cum[lo]) / span : 0;
  pos.lerpVectors(p.pts[lo], p.pts[hi], f);
  tan.subVectors(p.pts[hi], p.pts[lo]);
  if (tan.lengthSq() < 1e-12) tan.set(0, 0, -1);
  tan.normalize();
}

export interface Link {
  edge: number;
  dir: 1 | -1;
}

export interface TrackNode {
  i: number;
  name: string;
  pos: THREE.Vector3;
  ports: THREE.Vector3[]; // Outward horizontal direction of each port.
  links: (Link | null)[]; // Leaving through port k: this edge, this way.
}

export interface Edge {
  i: number;
  from: [number, number];
  to: [number, number];
  poly: Poly;
  length: number;
  coins: number[]; // Coin indices on this edge.
}

export interface Exit {
  edge: number;
  dir: 1 | -1;
  port: number;
  out: THREE.Vector3;
}

export type TurnClass = 'straight' | 'left' | 'right' | 'back';

export class Track {
  nodes: TrackNode[] = [];
  edges: Edge[] = [];
  coins: { pos: THREE.Vector3; edge: number; t: number }[] = [];
  spawns: number[] = data.spawns;
  botHome: number = data.botHome ?? 0;
  junctionRadius = data.junctionRadius;

  constructor() {
    for (const [i, n] of data.nodes.entries()) {
      this.nodes.push({
        i,
        name: n.name,
        pos: new THREE.Vector3(...(n.pos as [number, number, number])),
        ports: n.ports.map((d) => new THREE.Vector3(d[0], 0, d[2]).normalize()),
        links: n.ports.map(() => null),
      });
    }
    for (const [i, e] of data.edges.entries()) {
      const poly = makePoly(e.pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      const edge: Edge = { i, from: e.from as [number, number], to: e.to as [number, number], poly, length: poly.length, coins: [] };
      this.edges.push(edge);
      this.nodes[edge.from[0]].links[edge.from[1]] = { edge: i, dir: 1 };
      this.nodes[edge.to[0]].links[edge.to[1]] = { edge: i, dir: -1 };
    }
    const pos = new THREE.Vector3();
    const tan = new THREE.Vector3();
    for (const c of data.coins) {
      const p = new THREE.Vector3(c[0], c[1], c[2]);
      let best = { d: Infinity, edge: 0, t: 0 };
      for (const e of this.edges) {
        for (let k = 0; k < e.poly.pts.length; k++) {
          const q = e.poly.pts[k];
          const d = (q.x - p.x) ** 2 + (q.z - p.z) ** 2 + ((q.y - p.y + 1.03) * 0.5) ** 2;
          if (d < best.d) best = { d, edge: e.i, t: e.poly.cum[k] };
        }
      }
      polyAt(this.edges[best.edge].poly, best.t, pos, tan);
      this.edges[best.edge].coins.push(this.coins.length);
      this.coins.push({ pos: p, edge: best.edge, t: best.t });
    }
  }

  /** The node and port a robot reaches riding edge e in direction dir. */
  endOf(e: number, dir: 1 | -1): [number, number] {
    return dir > 0 ? this.edges[e].to : this.edges[e].from;
  }
  startOf(e: number, dir: 1 | -1): [number, number] {
    return dir > 0 ? this.edges[e].from : this.edges[e].to;
  }

  /** The junction curve length kept clear at each end of an edge. */
  radiusOn(e: number): number {
    return Math.min(this.junctionRadius, this.edges[e].length * 0.3);
  }

  /** Point and travel direction at t metres along edge e ridden in direction dir. */
  at(e: number, dir: 1 | -1, t: number, pos: THREE.Vector3, tan: THREE.Vector3): void {
    const edge = this.edges[e];
    polyAt(edge.poly, dir > 0 ? t : edge.length - t, pos, tan);
    if (dir < 0) tan.negate();
  }

  /** Ways out of a node for a robot that came in through port `arrival` (-1: any port). */
  exits(node: number, arrival: number): Exit[] {
    const n = this.nodes[node];
    const out: Exit[] = [];
    n.links.forEach((l, port) => {
      if (l && port !== arrival) out.push({ edge: l.edge, dir: l.dir, port, out: n.ports[port] });
    });
    return out;
  }

  /** How an exit turns for a robot heading `heading` (horizontal, unit). */
  classify(heading: THREE.Vector3, out: THREE.Vector3): TurnClass {
    const fwd = heading.x * out.x + heading.z * out.z;
    const side = -heading.z * out.x + heading.x * out.z; // > 0: to the right.
    if (fwd > 0.7) return 'straight';
    if (fwd < -0.7) return 'back';
    return side > 0 ? 'right' : 'left';
  }

  /** The junction curve from edge `a` (ridden into the node) to exit `b`, through the node centre. */
  turnCurve(aEdge: number, aDir: 1 | -1, bEdge: number, bDir: 1 | -1): Poly {
    const ra = this.radiusOn(aEdge);
    const rb = this.radiusOn(bEdge);
    const p0 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    this.at(aEdge, aDir, this.edges[aEdge].length - ra, p0, tmp);
    this.at(bEdge, bDir, rb, p2, tmp);
    const [n] = this.endOf(aEdge, aDir);
    const c = this.nodes[n].pos;
    const pts: THREE.Vector3[] = [];
    const steps = 16;
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const v = 1 - u;
      pts.push(new THREE.Vector3(
        v * v * p0.x + 2 * v * u * c.x + u * u * p2.x,
        v * v * p0.y + 2 * v * u * c.y + u * u * p2.y,
        v * v * p0.z + 2 * v * u * c.z + u * u * p2.z,
      ));
    }
    return makePoly(pts);
  }

  /** Horizontal travel direction of a robot that came into `node` through `port`. */
  arrivalHeading(node: number, port: number): THREE.Vector3 {
    return this.nodes[node].ports[port].clone().negate();
  }

  /** The port a robot parked on `node` "came in by" so that it faces port 0's way. */
  startPort(node: number): number {
    const n = this.nodes[node];
    let best = 0;
    let bestDot = Infinity;
    n.ports.forEach((p, k) => {
      const d = p.dot(n.ports[0]);
      if (d < bestDot) {
        bestDot = d;
        best = k;
      }
    });
    return best;
  }
}
