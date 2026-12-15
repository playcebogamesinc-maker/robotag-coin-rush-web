// Swipes on phones, arrow keys / WASD on a computer. A swipe is a direction relative to the
// robot: up = straight on, left / right = turn at the next junction, down = turn round.
import type { TurnClass } from './track';

export class Input {
  onSwipe: (dir: TurnClass) => void = () => {};
  onTap: () => void = () => {};
  private start: { x: number; y: number; t: number; id: number } | null = null;
  private fired = false;

  constructor(el: HTMLElement) {
    el.addEventListener('pointerdown', (e) => {
      this.start = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId };
      this.fired = false;
    });
    el.addEventListener('pointermove', (e) => {
      if (!this.start || this.fired || e.pointerId !== this.start.id) return;
      const dx = e.clientX - this.start.x;
      const dy = e.clientY - this.start.y;
      const min = Math.min(window.innerWidth, window.innerHeight) * 0.06;
      if (Math.hypot(dx, dy) < min) return;
      this.fired = true;
      this.fire(dx, dy);
    });
    el.addEventListener('pointerup', (e) => {
      if (!this.start || e.pointerId !== this.start.id) return;
      if (!this.fired) {
        const dx = e.clientX - this.start.x;
        const dy = e.clientY - this.start.y;
        if (Math.hypot(dx, dy) > 18) this.fire(dx, dy);
        else this.onTap();
      }
      this.start = null;
    });
    el.addEventListener('pointercancel', () => (this.start = null));
    window.addEventListener('keydown', (e) => {
      const map: Record<string, TurnClass> = {
        ArrowUp: 'straight', KeyW: 'straight', ArrowLeft: 'left', KeyA: 'left',
        ArrowRight: 'right', KeyD: 'right', ArrowDown: 'back', KeyS: 'back',
      };
      const d = map[e.code];
      if (d) {
        e.preventDefault();
        this.onSwipe(d);
      } else if (e.code === 'Space' || e.code === 'Enter') this.onTap();
    });
  }

  private fire(dx: number, dy: number): void {
    if (Math.abs(dx) > Math.abs(dy)) this.onSwipe(dx > 0 ? 'right' : 'left');
    else this.onSwipe(dy < 0 ? 'straight' : 'back');
  }
}
