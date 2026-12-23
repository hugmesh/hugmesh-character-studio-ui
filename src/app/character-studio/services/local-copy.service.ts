import { Injectable } from '@angular/core';
import { VnCharacter } from '../models/vn-character';

export const LOCAL_COPY_KEY = 'hug.studio.character.v1';

/**
 * The character kept in this browser while the server does not have it (signed
 * out, unreachable, or no service answering the save route), so a reload does
 * not lose it. Kept per account: on a shared computer the next person must not
 * find, or save as their own, somebody else's character.
 */
@Injectable({ providedIn: 'root' })
export class LocalCopyService {
  /** False when the browser refused to store it. */
  save(def: VnCharacter): boolean {
    try {
      window.localStorage.setItem(key(), JSON.stringify(def));
      return true;
    } catch {
      return false;
    }
  }

  load(): VnCharacter | null {
    try {
      const raw = JSON.parse(window.localStorage.getItem(key()) ?? 'null') as VnCharacter | null;
      const isMap = (v: unknown) => v !== null && typeof v === 'object' && !Array.isArray(v);
      return raw && typeof raw.packId === 'string' && isMap(raw.slots) && isMap(raw.palette) ? raw : null;
    } catch {
      return null;
    }
  }

  clear(): void {
    try {
      window.localStorage.removeItem(key());
    } catch {
      // Storage is off: there is nothing to clear.
    }
  }
}

/** `hug.session` is the login UI's non-secret note of who is signed in. */
function key(): string {
  let who = 'guest';
  try {
    const session = JSON.parse(window.localStorage.getItem('hug.session') ?? 'null') as { id?: unknown } | null;
    who = session?.id ? String(session.id) : who;
  } catch {
    // Unreadable means not signed in as far as this copy is concerned.
  }
  return `${LOCAL_COPY_KEY}:${who}`;
}
