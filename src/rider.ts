// A robot riding the rails: along an edge, through a junction curve, or parked on a node.
// Car-like: it speeds up and brakes over `accelTime` seconds. Without an exit chosen it brakes
// to stop exactly on the next junction.
import * as THREE from 'three';
import { Exit, Poly, Track, polyAt } from './track';

export type Mode = 'edge' | 'turn' | 'parked';

export class Rider {
  mode: Mode = 'parked';
  edge = 0;
  dir: 1 | -1 = 1;
  t = 0;
  speed = 0;
  topSpeed = 9.8;
  accelTime = 0.5;
  /** Exit chosen at the node ahead (on an edge) or to leave by (parked). */
  next: Exit | null = null;
  /** True once the robot is past the point where the next exit can still change. */
  committed = false;
  node = 0; // Parked: where. Edge: unused.
  arrival = -1; // Parked: the port it came in by (-1: none, e.g. at the start).
  turn: { poly: Poly; u: number; edge: number; dir: 1 | -1 } | null = null;
  reversePending = false;
  /** The exit came after the junction curve's start: ride through the node centre. */
  late = false;

  readonly pos = new THREE.Vector3();
  readonly tan = new THREE.Vector3(0, 0, -1);
  /** Horizontal heading used to judge left / right. */
  readonly heading = new THREE.Vector3(0, 0, -1);
  distance = 0; // Metres driven (for wheel spin).
  /** Counts every time the robot takes an exit (leaves a node or enters a junction curve). */
  commits = 0;

  constructor(private track: Track) {}

  park(node: number, arrival: number): void {
    this.mode = 'parked';
    this.node = node;
    this.arrival = arrival;
    this.speed = 0;
    this.next = null;
    this.committed = false;
    this.turn = null;
    this.pos.copy(this.track.nodes[node].pos);
    const h = arrival >= 0 ? this.track.arrivalHeading(node, arrival) : this.track.nodes[node].ports[0].clone();
    this.heading.copy(h);
    this.tan.copy(h);
  }

  /** The node ahead and the port it will come in by. */
  ahead(): [number, number] {
    if (this.mode === 'parked') return [this.node, this.arrival];
    if (this.mode === 'turn' && this.turn) return this.track.endOf(this.turn.edge, this.turn.dir);
    return this.track.endOf(this.edge, this.dir);
  }

  /** Travel direction into the node ahead (for classifying its exits). */
  headingInto(): THREE.Vector3 {
    const [n, p] = this.ahead();
    if (p < 0) return this.heading.clone();
    return this.track.arrivalHeading(n, p);
  }

  /** Turn round on the spot (car-like: brake, then drive back). */
  reverse(): void {
    if (this.mode === 'turn') {
      this.reversePending = true;
      return;
    }
    if (this.mode === 'parked') return; // Parked robots leave by an exit instead.
    const L = this.track.edges[this.edge].length;
    this.dir = this.dir > 0 ? -1 : 1;
    this.t = L - this.t;
    this.speed = -this.speed;
    this.next = null;
    this.committed = false;
    this.late = false;
  }

  /** `choose` is asked for the exit at the node ahead until the robot commits to one. */
  update(dt: number, choose: (r: Rider) => Exit | null): void {
    const tr = this.track;
    const accel = this.topSpeed / Math.max(this.accelTime, 0.05);

    if (this.mode === 'parked') {
      this.next = choose(this);
      if (!this.next) {
        this.speed = 0;
        return;
      }
      this.commits++;
      this.mode = 'edge';
      this.edge = this.next.edge;
      this.dir = this.next.dir;
      this.t = 0;
      this.next = null;
      this.committed = false;
      this.late = false;
    }

    if (this.mode === 'edge') {
      const L = tr.edges[this.edge].length;
      const rEnd = tr.radiusOn(this.edge);
      if (!this.committed) {
        const had = this.next !== null;
        this.next = choose(this);
        if (this.next && !had && this.t > L - rEnd + 0.02) this.late = true;
        if (this.t >= L - rEnd - 0.01 && this.next) this.committed = true;
      }
      // Brake to stop on the node when no exit is chosen.
      let target = this.topSpeed;
      const toEnd = L - this.t;
      if (!this.next && this.speed > 0) {
        const need = (this.speed * this.speed) / (2 * Math.max(toEnd, 0.001));
        if (need >= accel * 0.9) {
          this.speed = Math.max(0, this.speed - need * dt);
          target = -1;
        }
      }
      if (target >= 0) this.speed = approach(this.speed, target, accel * dt);
      if (!this.next && this.speed > 0 && toEnd < 0.05) this.speed = 0;
      const step = this.speed * dt;
      this.t += step;
      this.distance += step;
      if (this.t < 0) {
        this.t = 0;
        this.speed = 0;
      }
      if (this.next && this.t >= L - rEnd && this.t < L - 0.001 && !this.late) {
        const over = this.t - (L - rEnd);
        this.turn = { poly: tr.turnCurve(this.edge, this.dir, this.next.edge, this.next.dir), u: over, edge: this.next.edge, dir: this.next.dir };
        this.mode = 'turn';
        this.commits++;
        this.next = null;
        this.committed = false;
      } else if (this.t >= L) {
        const [n, p] = tr.endOf(this.edge, this.dir);
        if (this.next) {
          // Chosen too late for the curve: through the node centre without stopping.
          const over = this.t - L;
          this.commits++;
          this.edge = this.next.edge;
          this.dir = this.next.dir;
          this.t = over;
          this.next = null;
          this.committed = false;
          this.late = false;
        } else {
          this.park(n, p);
          return;
        }
      }
    }

    if (this.mode === 'turn' && this.turn) {
      this.speed = approach(this.speed, this.topSpeed, accel * dt);
      const step = this.speed * dt;
      this.turn.u += step;
      this.distance += step;
      if (this.turn.u < 0) {
        this.turn.u = 0;
        this.speed = 0;
      }
      if (this.turn.u >= this.turn.poly.length) {
        const over = this.turn.u - this.turn.poly.length;
        this.mode = 'edge';
        this.edge = this.turn.edge;
        this.dir = this.turn.dir;
        this.t = tr.radiusOn(this.edge) + over;
        this.turn = null;
        this.late = false;
        if (this.reversePending) {
          this.reversePending = false;
          this.reverse();
        }
      }
    }
    this.locate();
  }

  locate(): void {
    const tr = this.track;
    if (this.mode === 'edge') tr.at(this.edge, this.dir, this.t, this.pos, this.tan);
    else if (this.mode === 'turn' && this.turn) polyAt(this.turn.poly, this.turn.u, this.pos, this.tan);
    else return;
    const h = new THREE.Vector3(this.tan.x, 0, this.tan.z);
    if (h.lengthSq() > 1e-6) this.heading.copy(h.normalize());
  }
}

function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}
