import { Injectable, computed, inject, signal } from '@angular/core';
import { EXPRESSION_SLOTS } from '../models/face-controls';
import { FaceLook, SlotTransform, clampSlotTransform, isIdentityTransform } from '../models/vn-character';
import { PartManifest } from '../models/vn-manifest';
import { CharacterStateService } from './character-state.service';

/** An expression the user made, for one pack (its parts exist nowhere else). */
export interface CustomExpression {
  id: string;
  packId: string;
  name: string;
  /** The named expression it started from; its stickers are filed under it. */
  base: string;
  look: FaceLook;
}

export const EXPRESSION_STORAGE_KEY = 'hug.studio.expressions.v1';
export const MAX_CUSTOM_EXPRESSIONS = 24;
export const MAX_EXPRESSION_NAME = 24;

/** The user's own expressions. They live in this browser only. */
@Injectable({ providedIn: 'root' })
export class ExpressionLibraryService {
  private readonly state = inject(CharacterStateService);
  private readonly all = signal<readonly CustomExpression[]>(load());

  /** Those of the open pack. */
  readonly custom = computed(() => {
    const pack = this.state.pack();
    return pack ? this.all().filter(e => e.packId === pack.packId) : [];
  });
  readonly full = computed(() => this.custom().length >= MAX_CUSTOM_EXPRESSIONS);
  /** True once a write to the browser's storage was refused. */
  readonly storageFailed = signal(false);
  private readonly picked = signal<string | null>(null);
  /** The saved expression on show, or null. */
  readonly shownId = computed(() => (this.state.activeExpression() === '' ? this.picked() : null));

  show(id: string): void {
    const pack = this.state.pack();
    const found = this.custom().find(e => e.id === id);
    if (pack && found) {
      this.picked.set(id);
      this.state.showLook(usable(found.look, pack));
    }
  }

  showDraft(look: FaceLook): void {
    this.picked.set(null);
    this.state.showLook(look);
  }

  /** The look as this pack can draw it. */
  lookOf(entry: CustomExpression): FaceLook {
    const pack = this.state.pack();
    return pack ? usable(entry.look, pack) : entry.look;
  }

  /** Save a look, over `id` if given. False when the name is blank or there is no room. */
  save(name: string, base: string, look: FaceLook, id: string | null = null): boolean {
    const pack = this.state.pack();
    const clean = cleanName(name);
    if (!pack || !clean || (id === null && this.full())) {
      return false;
    }
    const entry: CustomExpression =
      { id: id ?? newId(), packId: pack.packId, name: clean, base, look: cleanLook(look) };
    this.store(id === null ? [...this.all(), entry] : this.all().map(e => (e.id === id ? entry : e)));
    this.show(entry.id);
    return true;
  }

  remove(id: string): void {
    if (this.shownId() === id) {
      this.state.setExpression('neutral');
    }
    this.store(this.all().filter(e => e.id !== id));
  }

  private store(next: readonly CustomExpression[]): void {
    this.all.set(next);
    try {
      window.localStorage.setItem(EXPRESSION_STORAGE_KEY, JSON.stringify(next));
      this.storageFailed.set(false);
    } catch {
      // Private window or full storage: they still work until the page closes.
      this.storageFailed.set(true);
    }
  }
}

/** Without parts the pack does not (or no longer does) have, which would draw nothing. */
function usable(look: FaceLook, pack: PartManifest): FaceLook {
  const has = (slot: string, id: string) =>
    pack.slots.find(s => s.slot === slot)?.parts.some(p => p.id === id) ?? false;
  return { ...look, slots: Object.fromEntries(Object.entries(look.slots).filter(([slot, id]) => has(slot, id))) };
}

/** A look with only face slots, string ids and moves inside their limits. */
export function cleanLook(raw: unknown): FaceLook {
  const from = (raw ?? {}) as { slots?: Record<string, unknown>; transforms?: Record<string, Partial<SlotTransform>> };
  const slots: Record<string, string> = {};
  const transforms: Record<string, SlotTransform> = {};
  for (const slot of EXPRESSION_SLOTS) {
    const id = from.slots?.[slot];
    if (typeof id === 'string') {
      slots[slot] = id;
    }
    const move = clampSlotTransform(from.transforms?.[slot]);
    if (!isIdentityTransform(move)) {
      transforms[slot] = move;
    }
  }
  return { slots, transforms };
}

function cleanName(name: string): string {
  return name.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '').trim().slice(0, MAX_EXPRESSION_NAME);
}

function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
}

function load(): CustomExpression[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(EXPRESSION_STORAGE_KEY) ?? '[]');
    return (Array.isArray(raw) ? raw : [])
      .filter((e): e is Record<string, unknown> => e !== null && typeof e === 'object')
      .map(e => ({
        id: String(e['id'] ?? '').replace(/[^a-z0-9]/gi, '') || newId(),
        packId: String(e['packId'] ?? ''),
        name: cleanName(String(e['name'] ?? '')) || 'Untitled',
        base: String(e['base'] ?? 'neutral').replace(/[^a-z]/g, ''),
        look: cleanLook(e['look']),
      }));
  } catch {
    return [];
  }
}
