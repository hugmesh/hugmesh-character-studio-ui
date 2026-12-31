import { Injectable, inject } from '@angular/core';
import { PartManifest } from '../models/vn-manifest';
import { SlotTransform, VnCharacter, clampSlotTransform } from '../models/vn-character';
import { DEFAULT_LIFE, LOOP_SECONDS } from '../rig/life';
import { Box, boxCenter } from '../rig/rig-fit';
import { FaceBox, FaceMap, writeFace } from '../util/face-map';
import { Viseme } from '../lipsync/viseme';
import { svgToCanvas, svgToPngBlob } from '../util/svg-export.util';
import { MOUTH_SLOT, SvgRigService } from './svg-rig.service';

/** `full` is the whole canvas with its backdrop; the others are cut-outs. */
export type Framing = 'full' | 'face' | 'bust' | 'body';

/** One moment of a talking figure; `half` and `open` go over `shut` at `at`. */
export interface TalkingFrame {
  shut: HTMLCanvasElement;
  half: HTMLCanvasElement | null;
  open: HTMLCanvasElement | null;
  at: Box | null;
}

const BACKDROP = 'backdrop';
/** What a head on its own is made of, bottom layer first. */
const HEAD_SLOTS = ['head', 'ears', 'feature', 'brows', 'eyes', 'mouth', 'hair', 'accessory'];
/** Ten pictures a second is enough for breathing and hopping, and keeps a sticker small. */
export const FRAME_COUNT = 32;
export const FRAME_MS = (LOOP_SECONDS * 1000) / FRAME_COUNT;
/** An eye flatter than this is drawn shut, and a shut eye does not blink. */
const OPEN_EYE = 0.55;

/**
 * Pictures of the character: a PNG of what the preview shows, carrying a note
 * of where the mouth and eyes are (util/face-map.ts), so chat, calls and games
 * can make it talk and blink.
 */
@Injectable({ providedIn: 'root' })
export class CharacterShotService {
  private readonly rig = inject(SvgRigService);

  async shot(
    def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>, framing: Framing, size = 512,
  ): Promise<Blob> {
    const { view, omit } = await this.framed(def, pack, expressionSlots, framing);
    const png = await svgToPngBlob(await this.rig.compose(def, pack, expressionSlots, { view, omit }), size);
    return this.noted(png, def, pack, expressionSlots, view);
  }

  /** The drawing `shot` takes its picture of. */
  async drawing(
    def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>, framing: Framing,
  ): Promise<string> {
    const { view, omit } = await this.framed(def, pack, expressionSlots, framing);
    return this.rig.compose(def, pack, expressionSlots, { view, omit });
  }

  /**
   * One round of its movements as separate pictures, `FRAME_MS` apart: played
   * on repeat they loop without a jump.
   */
  async *frames(
    def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>, framing: Framing, size: number,
  ): AsyncGenerator<HTMLCanvasElement> {
    const { view, omit } = await this.framed(def, pack, expressionSlots, framing);
    if (def.life?.hop && framing !== 'full') {
      // Headroom for the hop.
      const extra = view.w * 0.14;
      Object.assign(view, { x: view.x - extra / 2, y: view.y - extra, w: view.w + extra, h: view.h + extra });
    }
    for (let i = 0; i < FRAME_COUNT; i++) {
      const clock = { at: (i * LOOP_SECONDS) / FRAME_COUNT, frozen: true };
      yield await svgToCanvas(await this.rig.compose(def, pack, expressionSlots, { view, omit, clock }), size, size);
    }
  }

  /**
   * The same round, `FRAME_MS` apart, for somebody who talks: the whole figure
   * with its mouth shut, and only the patch around the mouth for the two open
   * shapes. (Three full rounds would hold three times the memory.)
   */
  async *talking(
    def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>, framing: Framing, size: number,
  ): AsyncGenerator<TalkingFrame> {
    const { view, omit } = await this.framed(def, pack, expressionSlots, framing);
    const mouthBox = await this.mouthArea(def, pack, expressionSlots);
    const at = mouthBox && patchAround(mouthBox.placed, view, size);
    for (let i = 0; i < FRAME_COUNT; i++) {
      const clock = { at: (i * LOOP_SECONDS) / FRAME_COUNT, frozen: true };
      const draw = async (viseme: Viseme) => svgToCanvas(await this.rig.compose(
        def, pack, expressionSlots, { view, omit, clock, viseme, mouthBox: mouthBox?.art ?? null }), size, size);
      const shut = await draw('closed');
      yield { shut, at, half: at && cut(await draw('half'), at), open: at && cut(await draw('open'), at) };
    }
  }

  private async mouthArea(
    def: VnCharacter, pack: PartManifest, slots: Record<string, string>,
  ): Promise<{ art: Box; placed: Box } | null> {
    const art = (await this.rig.boundsOf(MOUTH_SLOT, def, pack, slots))?.box;
    return art ? { art, placed: placed(art, art, def.slotTransforms?.[MOUTH_SLOT]) } : null;
  }

  private async framed(
    def: VnCharacter, pack: PartManifest, slots: Record<string, string>, framing: Framing,
  ): Promise<{ view: Box; omit: string[] }> {
    switch (framing) {
      case 'full': return { view: whole(pack), omit: [] };
      case 'body': return { view: whole(pack), omit: [BACKDROP] };
      case 'bust': return { view: await this.headView(def, pack, slots, framing), omit: [BACKDROP] };
      case 'face': return {
        view: await this.headView(def, pack, slots, framing),
        omit: pack.slots.map(s => s.slot).filter(s => !HEAD_SLOTS.includes(s)),
      };
    }
  }

  /** A square around the head, or the head and shoulders. */
  private async headView(
    def: VnCharacter, pack: PartManifest, slots: Record<string, string>, framing: 'face' | 'bust',
  ): Promise<Box> {
    const head = await this.placedBox('head', def, pack, slots);
    if (!head) {
      return whole(pack);
    }
    const tops = await Promise.all(['ears', 'hair'].map(s => this.placedBox(s, def, pack, slots)));
    const top = Math.min(head.y, ...tops.map(b => b?.y ?? head.y));
    const bottom = head.y + head.h * (framing === 'face' ? 1 : 1.4);
    const side = Math.max(bottom - top, head.w) * 1.12;
    const middle = { x: boxCenter(head).x, y: (top + bottom) / 2 };
    return { x: middle.x - side / 2, y: middle.y - side / 2, w: side, h: side };
  }

  private async placedBox(
    slot: string, def: VnCharacter, pack: PartManifest, slots: Record<string, string>,
  ): Promise<Box | null> {
    const bounds = await this.rig.boundsOf(slot, def, pack, slots);
    return bounds && placed(bounds.box, bounds.box, def.slotTransforms?.[slot]);
  }

  /** The same PNG with the face note; unchanged when the character has no mouth. */
  private async noted(
    png: Blob, def: VnCharacter, pack: PartManifest, slots: Record<string, string>, view: Box,
  ): Promise<Blob> {
    try {
      const face = await this.faceIn(def, pack, slots, view);
      return await writeFace(png, face);
    } catch {
      // The picture is what was asked for; without the note it only talks less.
      return png;
    }
  }

  private async faceIn(
    def: VnCharacter, pack: PartManifest, slots: Record<string, string>, view: Box,
  ): Promise<FaceMap | null> {
    const mouth = await this.placedBox(MOUTH_SLOT, def, pack, slots);
    if (!mouth) {
      return null;
    }
    const inView = (b: Box): FaceBox =>
      [(b.x - view.x) / view.w, (b.y - view.y) / view.h, b.w / view.w, b.h / view.h];
    const eyes = await this.openEyes(def, pack, slots);
    const art = await this.rig.artOf(MOUTH_SLOT, def, pack, slots);
    const ink = art?.regions.find(r => r.region === 'line') ?? art?.regions[0];
    return {
      mouth: inView(mouth),
      eyes: eyes.map(inView),
      line: (ink && hex6(def.palette[ink.region] ?? ink.defaultPalette)) ?? '#2f2f2f',
      skin: eyes.length ? await this.skinUnder(eyes, def, pack, slots) : null,
    };
  }

  private async openEyes(def: VnCharacter, pack: PartManifest, slots: Record<string, string>): Promise<Box[]> {
    const bounds = await this.rig.boundsOf('eyes', def, pack, slots);
    return (bounds?.pair ?? [])
      .filter(b => b.h > b.w * OPEN_EYE)
      .map(b => placed(b, bounds!.box, def.slotTransforms?.['eyes'], b === bounds!.pair![0] ? -1 : 1));
  }

  /** The colour behind the eyes, which is what a shut eyelid looks like. */
  private async skinUnder(
    eyes: Box[], def: VnCharacter, pack: PartManifest, slots: Record<string, string>,
  ): Promise<string | null> {
    const side = 128;
    const svg = await this.rig.compose(def, pack, slots, {
      omit: ['eyes', 'brows', 'hair', 'accessory'], life: { ...DEFAULT_LIFE, finish: false },
    });
    const image = await createImageBitmap(await svgToPngBlob(svg, side));
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = side;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx?.drawImage(image, 0, 0);
    image.close();
    const c = boxCenter(eyes[0]);
    const at = ctx?.getImageData(
      Math.round((c.x / pack.canvas.width) * side), Math.round((c.y / pack.canvas.height) * side), 1, 1).data;
    return at && at[3] > 250
      ? `#${[at[0], at[1], at[2]].map(v => v.toString(16).padStart(2, '0')).join('')}` : null;
  }
}

/** The pixels a talking mouth can reach: open it is almost twice as tall, and the head sways. */
function patchAround(mouth: Box, view: Box, size: number): Box {
  const k = size / view.w;
  const x = Math.max(0, Math.floor((mouth.x - mouth.w * 0.4 - view.x) * k));
  const y = Math.max(0, Math.floor((mouth.y - mouth.h * 1.5 - view.y) * k));
  return {
    x, y,
    w: Math.min(size - x, Math.ceil(mouth.w * 1.8 * k)),
    h: Math.min(size - y, Math.ceil(mouth.h * 4 * k)),
  };
}

function cut(from: HTMLCanvasElement, at: Box): HTMLCanvasElement {
  const patch = document.createElement('canvas');
  patch.width = at.w;
  patch.height = at.h;
  patch.getContext('2d')!.drawImage(from, -at.x, -at.y);
  return patch;
}

function whole(pack: PartManifest): Box {
  return { x: 0, y: 0, w: pack.canvas.width, h: pack.canvas.height };
}

/** Where `box` ends up once its layer (measuring `layer`) is adjusted; `side` for half of a pair. */
export function placed(box: Box, layer: Box, raw: SlotTransform | undefined, side: -1 | 0 | 1 = 0): Box {
  const t = clampSlotTransform(raw);
  const tall = t.scale * (t.tall ?? 1);
  const pivot = boxCenter(layer);
  const c = boxCenter(box);
  const x = (c.x + side * (t.gap ?? 0) - pivot.x) * t.scale;
  const y = (c.y - pivot.y) * tall;
  const angle = (t.rot * Math.PI) / 180;
  const w = box.w * t.scale;
  const h = box.h * tall;
  return {
    x: pivot.x + t.dx + x * Math.cos(angle) - y * Math.sin(angle) - w / 2,
    y: pivot.y + t.dy + x * Math.sin(angle) + y * Math.cos(angle) - h / 2,
    w, h,
  };
}

function hex6(colour: string): string | null {
  if (/^#[0-9a-fA-F]{3}$/.test(colour)) {
    return `#${[...colour.slice(1)].map(c => c + c).join('')}`;
  }
  return /^#[0-9a-fA-F]{6}/.test(colour) ? colour.slice(0, 7) : null;
}
