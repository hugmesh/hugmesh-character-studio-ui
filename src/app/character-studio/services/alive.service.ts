import { Injectable, signal } from '@angular/core';
import { Clock } from '../rig/life';

const KEY = 'hug.studio.alive';

/**
 * Whether the preview moves. A choice about this screen, not part of the
 * character: it starts on, or off for someone whose device asks for less motion.
 */
@Injectable({ providedIn: 'root' })
export class AliveService {
  readonly reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  private readonly born = performance.now();
  private readonly _on = signal(this.saved() ?? !this.reduced);
  readonly on = this._on.asReadonly();

  set(on: boolean): void {
    this._on.set(on);
    try {
      localStorage.setItem(KEY, on ? '1' : '0');
    } catch {
      // Storage is off: the choice lasts until the page closes.
    }
  }

  /** The time for a picture drawn now, so that a redraw carries on mid-breath. */
  clock(): Clock | null {
    return this._on() ? { at: (performance.now() - this.born) / 1000, insist: this.reduced } : null;
  }

  private saved(): boolean | null {
    try {
      const v = localStorage.getItem(KEY);
      return v === null ? null : v === '1';
    } catch {
      return null;
    }
  }
}
