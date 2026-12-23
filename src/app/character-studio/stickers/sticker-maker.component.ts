import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { FaceLook } from '../models/vn-character';
import { PartManifest } from '../models/vn-manifest';
import { CharacterShotService, Framing } from '../services/character-shot.service';
import { CharacterStateService, withLook } from '../services/character-state.service';
import { ExpressionLibraryService } from '../services/expression-library.service';
import { StickerPackService } from '../services/sticker-pack.service';
import { MAX_CAPTION, renderSticker } from '../util/sticker-canvas';
import { safeFileName, zip } from '../util/zip';

/** One sticker on the sheet. `raw` is the plain picture, `blob` the finished one. */
export interface StickerTile {
  id: string;
  title: string;
  /** The named expression the mesh files it under. */
  filedUnder: string;
  caption: string;
  raw: Blob;
  blob: Blob;
  url: string;
  note: string;
  failed: boolean;
  saving: boolean;
}

interface Subject {
  id: string;
  title: string;
  filedUnder: string;
  look: FaceLook;
}

const RENDER_SIZE = 512;

/**
 * Makes a sticker of the character for every expression: the pack's named ones
 * and the user's own. Drawing, captions, the download and the zip all happen in
 * this browser. Saving to the account is the only step that sends anything.
 */
@Component({
  selector: 'hug-sticker-maker',
  standalone: true,
  templateUrl: './sticker-maker.component.html',
  styleUrl: './sticker-maker.component.scss',
})
export class StickerMakerComponent {
  readonly pack = input.required<PartManifest>();

  private readonly library = inject(ExpressionLibraryService);
  private readonly state = inject(CharacterStateService);
  private readonly shots = inject(CharacterShotService);
  private readonly account = inject(StickerPackService);

  readonly framings: readonly { id: Framing; label: string }[] = [
    { id: 'face', label: 'Face' },
    { id: 'bust', label: 'Head and shoulders' },
    { id: 'body', label: 'Whole body' },
  ];
  readonly maxCaption = MAX_CAPTION;
  readonly framing = signal<Framing>('bust');
  readonly outline = signal(true);
  readonly tiles = signal<readonly StickerTile[]>([]);
  readonly busy = signal(false);
  readonly status = signal('');
  /** The character as it was when the sheet was made. */
  private readonly madeFrom = signal<string | null>(null);
  readonly stale = computed(() => {
    const made = this.madeFrom();
    return made !== null && made !== this.fingerprint();
  });

  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.releaseUrls();
    });
  }

  onFraming(id: Framing): void {
    this.framing.set(id);
  }

  async makeAll(): Promise<void> {
    const def = this.state.character();
    if (this.busy() || !def) {
      return;
    }
    this.busy.set(true);
    const pack = this.pack();
    const captions = new Map(this.tiles().map(t => [t.id, t.caption]));
    this.releaseUrls();
    this.tiles.set([]);
    const subjects = this.subjects();
    const framing = this.framing();
    const fingerprint = this.fingerprint();
    let failed = 0;
    for (const [index, subject] of subjects.entries()) {
      this.status.set(`Making sticker ${index + 1} of ${subjects.length}…`);
      try {
        const raw = await this.shots.shot(
          withLook(def, subject.look), pack, subject.look.slots, framing, RENDER_SIZE);
        const caption = captions.get(subject.id) ?? '';
        const blob = await this.finish(raw, caption);
        if (this.destroyed) {
          return;
        }
        this.tiles.update(list => [...list, {
          id: subject.id, title: subject.title, filedUnder: subject.filedUnder, caption, raw, blob,
          url: URL.createObjectURL(blob), note: '', failed: false, saving: false,
        }]);
      } catch (e) {
        failed++;
        this.status.set(`${subject.title}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    this.madeFrom.set(fingerprint);
    this.busy.set(false);
    const made = subjects.length - failed;
    this.status.set(failed
      ? `Made ${made} stickers. ${failed} could not be made; try again.`
      : `Made ${made} stickers. Add captions, then download or save them.`);
  }

  async onOutline(ev: Event): Promise<void> {
    this.outline.set((ev.target as HTMLInputElement).checked);
    for (const tile of this.tiles()) {
      await this.redraw(tile.id);
    }
  }

  async onCaption(id: string, ev: Event): Promise<void> {
    const caption = (ev.target as HTMLInputElement).value;
    this.patch(id, { caption });
    await this.redraw(id);
  }

  download(tile: StickerTile): void {
    saveBlob(tile.blob, `${this.fileStem()}-${safeFileName(tile.title)}.png`);
  }

  async downloadAll(): Promise<void> {
    const taken = new Set<string>();
    const entries = await Promise.all(this.tiles().map(async t => ({
      name: `${safeFileName(t.title, taken)}.png`,
      data: new Uint8Array(await t.blob.arrayBuffer()),
    })));
    saveBlob(zip(entries), `${this.fileStem()}-stickers.zip`);
    this.status.set(`Downloaded ${entries.length} stickers.`);
  }

  async save(tile: StickerTile): Promise<boolean> {
    if (tile.saving) {
      return false;
    }
    this.patch(tile.id, { saving: true, note: '', failed: false });
    const result = await this.account.upload(tile.filedUnder, tile.blob);
    this.patch(tile.id, { saving: false, note: result.message, failed: !result.ok });
    return result.ok;
  }

  async saveAll(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    let saved = 0;
    const tiles = this.tiles();
    for (const tile of tiles) {
      this.status.set(`Saving ${saved + 1} of ${tiles.length}…`);
      if (!(await this.save(tile))) {
        break; // the same refusal would repeat for every sticker
      }
      saved++;
    }
    this.busy.set(false);
    this.status.set(saved === tiles.length
      ? `Saved ${saved} stickers. They appear in chat once they have been reviewed.`
      : `Saved ${saved} of ${tiles.length}. The next one was refused; the reason is under it.`);
  }

  private subjects(): Subject[] {
    const presets = this.state.expressions();
    return [
      ...this.state.expressionIds().map(id => ({
        id, title: presets.get(id)?.displayName ?? id, filedUnder: id,
        look: { slots: id === 'neutral' ? {} : presets.get(id)?.slots ?? {} },
      })),
      ...this.library.custom().map(e => ({
        id: `custom:${e.id}`, title: e.name, filedUnder: e.base, look: this.library.lookOf(e),
      })),
    ];
  }

  private finish(raw: Blob, caption: string): Promise<Blob> {
    return renderSticker(raw, { size: RENDER_SIZE, outline: this.outline(), caption });
  }

  private async redraw(id: string): Promise<void> {
    const before = this.tiles().find(t => t.id === id);
    if (!before) {
      return;
    }
    const outline = this.outline();
    const blob = await this.finish(before.raw, before.caption);
    const now = this.tiles().find(t => t.id === id);
    // A newer keystroke or a new sheet overtook this drawing.
    if (!now || now.raw !== before.raw || now.caption !== before.caption || outline !== this.outline()) {
      return;
    }
    URL.revokeObjectURL(now.url);
    this.patch(id, { blob, url: URL.createObjectURL(blob), note: '', failed: false });
  }

  private patch(id: string, change: Partial<StickerTile>): void {
    this.tiles.update(list => list.map(t => (t.id === id ? { ...t, ...change } : t)));
  }

  private fingerprint(): string {
    return JSON.stringify([
      { ...this.state.character(), defaultExpression: '' }, this.framing(), this.library.custom(),
    ]);
  }

  private fileStem(): string {
    return safeFileName(this.state.character()?.name || 'character');
  }

  private releaseUrls(): void {
    for (const tile of this.tiles()) {
      URL.revokeObjectURL(tile.url);
    }
  }
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  // The click only starts the download; releasing at once can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
