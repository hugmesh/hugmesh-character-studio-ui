import { Injectable, inject } from '@angular/core';
// PixiJS builds its shader code with `new Function`; this makes it work under a CSP without unsafe-eval.
import 'pixi.js/unsafe-eval';
import { Application, Container, Sprite, Texture } from 'pixi.js';
import { PartManifest, stackOrder } from '../models/vn-manifest';
import { VnCharacter } from '../models/vn-character';
import { VISEMES, Viseme } from '../lipsync/viseme';
import { cleanLife } from '../rig/life';
import { svgToCanvas } from '../util/svg-export.util';
import { MOUTH_SLOT, SvgRigService } from './svg-rig.service';

/** What the rig is showing. */
interface Scene {
  def: VnCharacter;
  pack: PartManifest;
  expression: Record<string, string>;
}

/**
 * The PixiJS (WebGL) rig: one sprite per slot, stacked in z-order. It is for
 * live views, where a face changes many times a second: a new expression or
 * mouth frame swaps the textures of the slots it touches and leaves the rest.
 *
 * {@link SvgRigService} draws every layer, so colours, adjustments, the user's
 * own art and the mouth frames look the same in both. The studio's preview uses
 * the SVG rig; nothing mounts this one yet.
 *
 * Provide it on the component that owns the canvas, NOT root, so a remounted
 * canvas gets a fresh Application.
 */
@Injectable()
export class PixiRigService {
  private readonly svg = inject(SvgRigService);
  private app: Application | null = null;
  private rig: Container | null = null;
  private scene: Scene | null = null;
  private viseme: Viseme = 'closed';
  private readonly sprites = new Map<string, Sprite>();
  /** Drawn layers by their SVG, for the character on show. */
  private textures = new Map<string, Promise<Texture>>();
  /** The newest request per slot: a slow drawing must not replace a later one. */
  private readonly latest = new Map<string, number>();
  private requests = 0;

  /** Create the PixiJS Application bound to the given canvas (idempotent). */
  async mount(canvas: HTMLCanvasElement, width = 512, height = 512): Promise<void> {
    if (this.app) {
      return;
    }
    const app = new Application();
    await app.init({ canvas, width, height, backgroundAlpha: 0, antialias: true });
    this.app = app;
  }

  /**
   * Show a character, replacing any previous one, and return the number of
   * layers drawn. The mouth frame carries over; the expression does not.
   */
  async compose(def: VnCharacter, pack: PartManifest, expression: Record<string, string> = {}): Promise<number> {
    const app = this.app;
    if (!app) {
      throw new Error('PixiRigService.compose called before mount');
    }
    const oldRig = this.rig;
    const oldTextures = this.textures;
    this.textures = new Map();
    this.sprites.clear();
    this.scene = { def, pack, expression };
    const rig = new Container();
    this.rig = rig;
    for (const slot of stackOrder(pack, s => expression[s] ?? def.slots[s])) {
      const sprite = new Sprite(Texture.EMPTY);
      sprite.label = slot.slot;
      this.sprites.set(slot.slot, sprite);
      rig.addChild(sprite);
    }
    // The old character stays until the new one is ready, so the canvas never blinks.
    try {
      await this.redraw([...this.sprites.keys()]);
    } finally {
      oldRig?.destroy({ children: true });
      release(oldTextures);
    }
    if (this.app === app && this.rig === rig) {
      app.stage.addChild(rig);
    }
    return rig.destroyed ? 0 : rig.children.filter(c => (c as Sprite).texture !== Texture.EMPTY).length;
  }

  /**
   * Put on an expression: slot → partId, as in a pack's preset or one the user
   * made. An empty map returns to the character's own face.
   */
  async setExpression(slots: Record<string, string>): Promise<void> {
    const scene = this.scene;
    if (!scene) {
      return;
    }
    const before = scene.expression;
    scene.expression = slots;
    await this.redraw([...this.sprites.keys()].filter(s => before[s] !== slots[s]));
  }

  /** Show a lip-sync frame of the mouth on show. */
  async setViseme(viseme: Viseme): Promise<void> {
    if (viseme === this.viseme) {
      return;
    }
    this.viseme = viseme;
    await this.redraw([MOUTH_SLOT]);
  }

  /** Draw every mouth frame ahead of time, so the first word does not stutter. */
  async preloadVisemes(): Promise<void> {
    if (this.scene && this.sprites.has(MOUTH_SLOT)) {
      await Promise.all(VISEMES.map(v => this.textureOf(MOUTH_SLOT, v)));
    }
  }

  /** Tear down the Application + GPU resources (call on component destroy). */
  destroy(): void {
    this.rig = null;
    this.scene = null;
    this.sprites.clear();
    release(this.textures);
    this.textures = new Map();
    if (this.app) {
      this.app.destroy(false, { children: true });
      this.app = null;
    }
  }

  /** Redraw these slots and show them together, unless something newer was asked for. */
  private async redraw(slots: string[]): Promise<void> {
    const request = ++this.requests;
    const wanted = slots.filter(s => this.sprites.has(s));
    wanted.forEach(s => this.latest.set(s, request));
    const rig = this.rig;
    const drawn = await Promise.all(wanted.map(s => this.textureOf(s, this.viseme)));
    if (this.rig !== rig) {
      return;
    }
    wanted.forEach((s, i) => {
      if (this.latest.get(s) === request) {
        this.sprites.get(s)!.texture = drawn[i];
      }
    });
  }

  private async textureOf(slot: string, viseme: Viseme): Promise<Texture> {
    const { def, pack, expression } = this.scene!;
    const textures = this.textures;
    const size = this.app!.renderer;
    if (!def.userParts?.[slot] && !(expression[slot] ?? def.slots[slot])) {
      return Texture.EMPTY;
    }
    const isMouth = slot === MOUTH_SLOT;
    const mouthBox = isMouth ? (await this.svg.boundsOf(slot, def, pack, expression))?.box ?? null : null;
    const svg = await this.svg.compose(def, pack, expression, {
      omit: pack.slots.map(s => s.slot).filter(s => s !== slot),
      // These float round the whole figure, so every layer would draw them again.
      life: { ...cleanLife(def.life), hearts: false, sparkles: false },
      ...(isMouth ? { viseme, mouthBox } : {}),
    });
    let texture = textures.get(svg);
    if (!texture) {
      texture = svgToCanvas(svg, size.width, size.height).then(c => Texture.from(c));
      textures.set(svg, texture);
    }
    return texture;
  }
}

function release(textures: Map<string, Promise<Texture>>): void {
  for (const t of textures.values()) {
    void t.then(x => x.destroy(true), () => undefined);
  }
}
