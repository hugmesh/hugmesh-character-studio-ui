/**
 * Stands in for `@angular/core` in talking-figure.js (tools/build-talking-figure.mjs),
 * so the studio's drawing services run on a page without Angular's runtime. Only
 * what those services use.
 */
const made = new Map<unknown, unknown>();

export const Injectable = () => <T>(target: T): T => target;

export function inject<T>(what: new () => T): T {
  if (!made.has(what)) {
    made.set(what, new what());
  }
  return made.get(what) as T;
}

export function signal<T>(first: T): (() => T) & { set(value: T): void } {
  let held = first;
  return Object.assign(() => held, { set: (value: T) => { held = value; } });
}
