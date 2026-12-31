import { Component, inject, input, signal } from '@angular/core';
import { CharacterStateService } from '../services/character-state.service';
import { CharacterShotService, FRAME_MS } from '../services/character-shot.service';
import { CharacterBffService, PlatformResult } from '../services/character-bff.service';
import { SvgRigService } from '../services/svg-rig.service';
import { PartManifest } from '../models/vn-manifest';
import { encodeApng } from '../util/apng';
import { Frame } from '../util/palette';
import { saveBlob } from '../util/save-blob';
import { safeFileName } from '../util/zip';

const MOVING_PNG_SIZE = 384;

/**
 * Export panel (B0 §4): renders the composed character to PNG and either
 * downloads it or sets it as the user's Matrix avatar. "Set as avatar" runs the
 * server-side A3 moderation gate — a blocked image returns 422 and is surfaced in
 * the `aria-live` region. Disabled until all required slots are filled.
 */
@Component({
  selector: 'hug-export-panel',
  standalone: true,
  imports: [],
  templateUrl: './export-panel.component.html',
  styleUrl: './export-panel.component.scss',
})
export class ExportPanelComponent {
  readonly pack = input.required<PartManifest>();

  protected readonly state = inject(CharacterStateService);
  private readonly shots = inject(CharacterShotService);
  private readonly rig = inject(SvgRigService);
  private readonly bff = inject(CharacterBffService);

  readonly status = signal('');
  readonly busy = signal(false);
  /** The Owncast remote's avatar cam (see hugmesh-owncast-ui `avatar-cam`). */
  static readonly GO_LIVE_HREF = '/owncast/avatar-cam';
  readonly goLiveHref = ExportPanelComponent.GO_LIVE_HREF;
  /** "Go live as an avatar" is offered only once the gateway confirms this session
   *  can open the Owncast remote (hugmesh-generator#619). Off until then, so a member
   *  without Owncast access is never offered a link that only leads to a refusal. */
  readonly canGoLive = signal(false);

  constructor() {
    void this.bff.canOpenOwncast().then((ok) => this.canGoLive.set(ok));
  }

  /** What the preview shows, expression included. */
  private async composePng(): Promise<Blob> {
    const def = this.state.shownCharacter();
    if (!def) {
      throw new Error('no character');
    }
    return this.shots.shot(def, this.pack(), this.state.activeExpressionSlots(), 'full');
  }

  async download(): Promise<void> {
    this.busy.set(true);
    this.status.set('Rendering…');
    try {
      const blob = await this.composePng();
      saveBlob(blob, `${this.fileStem()}.png`);
      this.status.set('Downloaded PNG.');
    } catch {
      this.status.set('Render failed.');
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * The character moving, as one file. The SVG stays sharp at any size and keeps
   * moving wherever it is opened; the PNG is for places that take no SVG.
   */
  async downloadMoving(kind: 'svg' | 'png'): Promise<void> {
    const def = this.state.shownCharacter();
    if (!def || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.status.set('Rendering…');
    try {
      const slots = this.state.activeExpressionSlots();
      let file: Blob;
      if (kind === 'svg') {
        file = new Blob([await this.rig.compose(def, this.pack(), slots, { clock: { at: 0 } })], { type: 'image/svg+xml' });
      } else {
        const frames: Frame[] = [];
        for await (const c of this.shots.frames(def, this.pack(), slots, 'full', MOVING_PNG_SIZE)) {
          frames.push(c.getContext('2d')!.getImageData(0, 0, c.width, c.height));
        }
        file = await encodeApng(frames, FRAME_MS);
      }
      saveBlob(file, `${this.fileStem()}-moving.${kind}`);
      this.status.set(`Downloaded the moving ${kind.toUpperCase()}.`);
    } catch {
      this.status.set('Render failed.');
    } finally {
      this.busy.set(false);
    }
  }

  private fileStem(): string {
    return safeFileName(this.state.character()?.name || 'character');
  }

  /** Per-platform outcomes of the last "use everywhere" run (empty until one). */
  readonly platformResults = signal<PlatformResult[]>([]);

  /**
   * Apply this character as the avatar on EVERY platform the account can set:
   * this mesh's profile, Matrix and Mastodon. Each leg reports independently, so
   * a platform the user has no role for reads as "skipped", never as a failure,
   * and one platform breaking never hides the others.
   */
  async useEverywhere(): Promise<void> {
    this.busy.set(true);
    this.platformResults.set([]);
    this.status.set('Applying across platforms…');
    try {
      const blob = await this.composePng();
      const results = await this.bff.applyEverywhere(blob);
      this.platformResults.set(results);
      const applied = results.filter(r => r.outcome === 'applied').length;
      const failed = results.filter(r => r.outcome === 'failed').length;
      this.status.set(
        failed === 0
          ? `Applied on ${applied} platform${applied === 1 ? '' : 's'}.`
          : `Applied on ${applied}; ${failed} failed — see below.`);
    } catch {
      this.status.set('Render failed.');
    } finally {
      this.busy.set(false);
    }
  }

  async setAsAvatar(): Promise<void> {
    this.busy.set(true);
    this.status.set('Uploading + moderating…');
    try {
      const blob = await this.composePng();
      await this.bff.exportAvatar(blob);
      this.status.set('Set as your mesh avatar.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg === 'blocked-by-content-policy') {
        this.status.set('Blocked by content policy — adjust your character and try again.');
      } else if (msg.includes('401')) {
        this.status.set('Sign in to set your avatar.');
      } else {
        this.status.set('Avatar export failed.');
      }
    } finally {
      this.busy.set(false);
    }
  }
}
