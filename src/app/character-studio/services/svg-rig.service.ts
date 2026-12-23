import { Injectable } from '@angular/core';
import { PartDef, PartManifest, SlotDef, TintRegion, stackOrder } from '../models/vn-manifest';
import { SlotBlend, SlotTransform, VnCharacter, clampSlotTransform, isIdentityTransform } from '../models/vn-character';
import { VISEME_OPEN_SCALE, Viseme } from '../lipsync/viseme';
import { Clock, Layer, Life, cleanLife, stage } from '../rig/life';
import { Box, boxCenter } from '../rig/rig-fit';
import { resolveAssetsBase } from './assets-base';
import { ArtBounds, PartGeometryService } from './part-geometry.service';

/** The slot whose layer lip-syncs. */
export const MOUTH_SLOT = 'mouth';

export interface ComposeOptions {
  /** The lip-sync frame to draw the mouth in; absent/'closed' = the art as authored. */
  viseme?: Viseme;
  /** The chosen mouth's measured bounds on the canvas (PartGeometryService); null = unknown. */
  mouthBox?: Box | null;
  /** The part of the canvas to show; absent = all of it. */
  view?: Box | null;
  /** Slots to leave out, e.g. the backdrop of a sticker. */
  omit?: readonly string[];
  /** Make it move: breathing, blinking, a swishing tail. Absent = a still picture. */
  clock?: Clock | null;
  /** How it carries itself, in place of the character's own {@link VnCharacter.life}. */
  life?: Life;
}

/** One slot's art as chosen: what to draw, and a key that identifies it. */
export interface SlotArt {
  key: string;
  inner: string;
  regions: TintRegion[];
}

/** A finite number or 0 — nothing else ever reaches a transform attribute. */
function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}
function f(v: number): string {
  return String(Math.round(num(v) * 100) / 100);
}

/**
 * The SVG-DOM compositor (v2). Composes a character's chosen part SVGs into ONE
 * `<svg>` document string: each part is inlined as a z-ordered `<g>` layer, and
 * the composite root `<style>` provides BOTH the recolor rules
 * (`.region-fur{fill:var(--region-fur)}`) AND the per-region values
 * (`:root{--region-fur:#…}`). So a part needs only `class="region-fur"` on its
 * shapes — true multi-region recolor, and user-drawn parts can omit `<style>`
 * (which the sanitizer strips). Rendered via `<img src=data:image/svg+xml…>`.
 *
 * Pack part SVGs are PACK-AUTHORED (trusted). USER-DRAWN parts ({@link
 * VnCharacter.userParts}) carry CLIENT-sanitized inline SVG in-session; persisting
 * them re-sanitizes server-side (SANITIZE→MODERATE→STORE, v2 §0/§2).
 */
/**
 * A CSS class name safe to interpolate into a `.<cls>{…}` selector and a
 * `--<cls>` custom-property name: identifier charset only, so a value cannot
 * close the rule/selector or inject a new one (no `}`, `<`, `;`, whitespace).
 */
const SAFE_SVG_CLASS = /^[A-Za-z0-9_-]+$/;

/**
 * A CSS hex colour safe to interpolate as a `--<cls>:<value>` declaration value:
 * `#` + 3..8 hex digits ONLY, so a value cannot terminate the declaration or
 * inject `url(...)` / `expression(...)` / a new rule (no `}`, `<`, `;`, `(`).
 */
const SAFE_HEX = /^#[0-9a-fA-F]{3,8}$/;

/** Clamp a {@link SlotBlend.t} to a safe, finite [0,1] opacity fraction — it may
 * originate from a loaded/persisted character, so it is not trusted to already
 * be a well-formed number. */
function clampBlendT(t: number): number {
  return Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
}

/**
 * Each region's colour by its class: the user's choice, else the part's default.
 * The class becomes a selector and a property name and the colour a declaration
 * value, so anything that could break out of either is dropped.
 */
function coloursOf(regions: TintRegion[] | undefined, palette: Record<string, string>): Map<string, string> {
  const colours = new Map<string, string>();
  for (const tr of regions ?? []) {
    const hex = [palette[tr.region], tr.defaultPalette].find(c => c !== undefined && SAFE_HEX.test(c));
    if (SAFE_SVG_CLASS.test(tr.svgClass) && hex) {
      colours.set(tr.svgClass, hex);
    }
  }
  return colours;
}

function svgDocument(view: Box, vars: Map<string, string>, body: string, css = ''): string {
  const varDecls = [...vars].map(([cls, hex]) => `--${cls}:${hex}`).join(';');
  const ruleDecls = [...vars.keys()].map(cls => `.${cls}{fill:var(--${cls})}`).join('');
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f(view.x)} ${f(view.y)} ${f(view.w)} ${f(view.h)}">` +
    `<style>:root{${varDecls}}${ruleDecls}${css}</style>${body}</svg>`
  );
}

/**
 * Keep a layer's styling to that layer. All parts share a few class names, and
 * in one SVG a `<style>` or a colour reaches every other part: `.region-line` is
 * a wide stroke on brows and a fill on some mouths, `.region-detail` is a pupil
 * here and antlers there. `shared` holds the first colour each class was given;
 * a layer that wants another one carries it itself.
 */
function isolateLayer(
  layer: string, index: number, colours: Map<string, string>, shared: Map<string, string>,
): string {
  const own: string[] = [];
  for (const [cls, hex] of colours) {
    if ((shared.get(cls) ?? hex) !== hex) {
      own.push(`--${cls}:${hex}`);
    } else {
      shared.set(cls, hex);
    }
  }
  const styled = layer.includes('<style');
  if (!styled && own.length === 0) {
    return layer;
  }
  const body = layer.replace(/<style[^>]*>[^<]*<\/style>/g,
    css => css.replace(/\.(region-[\w-]+)(?=\s*[{,])/g, `.l${index} .$1`));
  return `<g class="l${index}"${own.length ? ` style="${own.join(';')}"` : ''}>${body}</g>`;
}

/** Draw a left/right pair as two halves, moved apart and tilted as mirror images. */
function spreadPair(inner: string, pair: [Box, Box], gap: number, slant: number, w: number, h: number): string {
  return pair.map((box, side) => {
    const out = side === 0 ? -1 : 1;
    const { x, y } = boxCenter(box);
    const left = side === 0 ? -w : w / 2;
    return `<g transform="translate(${f(out * gap)} 0) rotate(${f(-out * slant)} ${f(x)} ${f(y)})">` +
      `<svg x="${f(left)}" y="${f(-h)}" width="${f(w * 1.5)}" height="${f(h * 3)}"` +
      ` viewBox="${f(left)} ${f(-h)} ${f(w * 1.5)} ${f(h * 3)}">${inner}</svg></g>`;
  }).join('');
}

@Injectable({ providedIn: 'root' })
export class SvgRigService {
  // Absolute, anchored on this chunk's own URL — a bare 'assets/vn/' resolves
  // against the SHELL's document when federated and 404s every part. See
  // ./assets-base.
  private readonly assetsBase = resolveAssetsBase();
  private readonly cache = new Map<string, string>();

  constructor(private readonly geometry: PartGeometryService = new PartGeometryService()) {}

  /**
   * Build the composite SVG document string for a character.
   *
   * `expressionSlots` is the active expression's slot→partId overrides (from
   * {@link CharacterStateService.activeExpressionSlots}). For each expression slot
   * (eyes/brows/mouth) it SWAPS in the override part instead of the base partId —
   * PREVIEW ONLY, the {@link VnCharacter} is never mutated. The palette/tint is
   * preserved: the override part carries the same tint regions, recolored by the
   * same `palette[region]`. A USER-DRAWN part in a slot still wins (the user's own
   * art is never replaced by an expression). An empty/absent map renders the base
   * character unchanged, so packs without expressions are unaffected.
   *
   * `def.slotBlend` (see {@link SlotBlend}) additionally crossfades a slot's part
   * toward a second part in the same slot — a continuous axis ACROSS a roster of
   * discrete hand-drawn parts (the body-type spectrum), rendered as two opacity-
   * complementary `<g>` layers rather than a geometric morph (the parts are
   * independent flat-vector art, not a shared topology). Ignored for a slot an
   * active expression is currently swapping.
   */
  async compose(
    def: VnCharacter,
    pack: PartManifest,
    expressionSlots: Record<string, string> = {},
    opts: ComposeOptions = {},
  ): Promise<string> {
    const slots = stackOrder(pack, s => expressionSlots[s] ?? def.slots[s]).filter(s => !opts.omit?.includes(s.slot));
    const layers: Layer[] = [];
    const vars = new Map<string, string>();
    const life = opts.life ?? cleanLife(def.life);
    let drawn = 0;

    for (const slot of slots) {
      // Every layer of this slot passes through the rig/viseme wrapper.
      let synthesizeViseme = false;
      const bounds = await this.boundsFor(slot, def, pack, expressionSlots);
      const box = opts.clock || (life.holding && slot.slot === 'body')
        ? await this.placeOf(slot.slot, def, pack, expressionSlots) : null;
      const push = (markup: string, regions: TintRegion[] | undefined) => {
        const layer = isolateLayer(markup, drawn++, coloursOf(regions, def.palette), vars);
        const art = this.wrapSlot(slot, layer, def, pack, opts, synthesizeViseme, bounds);
        const under = layers.at(-1);
        // Both halves of a blend are one layer: they share an outline and move together.
        if (under?.slot === slot.slot) {
          under.markup += art;
        } else {
          layers.push({ slot: slot.slot, markup: art, box });
        }
      };
      const userPart = def.userParts?.[slot.slot];
      if (userPart) {
        synthesizeViseme = this.wantsViseme(slot, opts);
        push(`<g>${this.svgInner(userPart.svgInline)}</g>`, userPart.tintRegions);
        continue;
      }
      const isExpressionSwap = slot.slot in expressionSlots;
      const partId = expressionSlots[slot.slot] ?? def.slots[slot.slot];
      if (!partId) {
        continue;
      }
      // A pack that draws its own talking frames: use the variant of the CHOSEN
      // mouth (or the expression's mouth) for this viseme, no transform needed.
      const variant = this.wantsViseme(slot, opts)
        ? slot.parts.find(p => p.visemeOf === partId && p.viseme === opts.viseme)
        : undefined;
      synthesizeViseme = this.wantsViseme(slot, opts) && !variant;
      const part = variant ?? slot.parts.find(p => p.id === partId);
      if (!part) {
        continue;
      }
      // A slot blend crossfades toward a second part in the same slot (the
      // body-type spectrum axis) — skipped during an expression swap, which
      // is its own preview-only override of this slot's part.
      const blend: SlotBlend | undefined = isExpressionSwap ? undefined : def.slotBlend?.[slot.slot];
      const toPart = blend && blend.toId !== partId ? slot.parts.find(p => p.id === blend.toId) : undefined;
      if (blend && toPart) {
        const t = clampBlendT(blend.t);
        if (t >= 1) {
          const inner = await this.partFile(`${this.assetsBase}packs/${def.packId}/${toPart.file}`);
          push(`<g>${inner}</g>`, toPart.tintRegions);
          continue;
        }
        if (t > 0) {
          const [fromInner, toInner] = await Promise.all([
            this.partFile(`${this.assetsBase}packs/${def.packId}/${part.file}`),
            this.partFile(`${this.assetsBase}packs/${def.packId}/${toPart.file}`),
          ]);
          push(`<g style="opacity:${(1 - t).toFixed(4)}">${fromInner}</g>`, part.tintRegions);
          push(`<g style="opacity:${t.toFixed(4)}">${toInner}</g>`, toPart.tintRegions);
          continue;
        }
        // t clamped to 0 — falls through to the plain single-part render below.
      }
      const inner = await this.partFile(`${this.assetsBase}packs/${def.packId}/${part.file}`);
      push(`<g>${inner}</g>`, part.tintRegions);
    }

    const view = opts.view ?? { x: 0, y: 0, w: pack.canvas.width, h: pack.canvas.height };
    const body = def.userParts?.['body']?.tintRegions
      ?? pack.slots.find(s => s.slot === 'body')?.parts.find(p => p.id === def.slots['body'])?.tintRegions;
    const [paws] = coloursOf(body?.filter(t => t.region === 'fur' || t.region === 'skin'), def.palette).values();
    const figure = stage(layers, {
      canvas: { width: num(pack.canvas.width), height: num(pack.canvas.height) },
      life, view, clock: opts.clock, paws: paws ?? '#d0b4f5',
    });
    return svgDocument(view, vars, figure.markup, figure.css);
  }

  /** Roughly where a slot's art is once moved: what its movements turn about. */
  private async placeOf(
    slotId: string, def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>,
  ): Promise<Box | null> {
    const box = (await this.boundsOf(slotId, def, pack, expressionSlots))?.box;
    const t = clampSlotTransform(def.slotTransforms?.[slotId]);
    return box ? { ...box, x: box.x + t.dx, y: box.y + t.dy } : null;
  }

  /** One part on its own, cropped to its art and in the character's colours. */
  async thumbnail(pack: PartManifest, part: PartDef, palette: Record<string, string>): Promise<string> {
    const inner = await this.partMarkup(pack, part);
    const box = await this.geometry.bboxOf(`${pack.packId}:${part.id}`, inner, pack.canvas);
    const vars = coloursOf(part.tintRegions, palette);
    let view: Box = { x: 0, y: 0, w: pack.canvas.width, h: pack.canvas.height };
    if (box) {
      const side = Math.max(box.w, box.h) * 1.16;
      const c = boxCenter(box);
      view = { x: c.x - side / 2, y: c.y - side / 2, w: side, h: side };
    }
    return `data:image/svg+xml;utf8,${encodeURIComponent(svgDocument(view, vars, inner))}`;
  }

  /** What a slot draws for this character and expression, or null when empty. */
  async artOf(
    slotId: string, def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string> = {},
  ): Promise<SlotArt | null> {
    const user = def.userParts?.[slotId];
    if (user) {
      return { key: `user:${user.svgInline}`, inner: this.svgInner(user.svgInline), regions: user.tintRegions };
    }
    const partId = expressionSlots[slotId] ?? def.slots[slotId];
    const part = partId ? pack.slots.find(s => s.slot === slotId)?.parts.find(p => p.id === partId) : undefined;
    return part
      ? { key: `${pack.packId}:${part.id}`, inner: await this.partMarkup(pack, part), regions: part.tintRegions ?? [] }
      : null;
  }

  /** Where a slot's art sits before any adjustment. */
  async boundsOf(
    slotId: string, def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string> = {},
  ): Promise<ArtBounds | null> {
    const art = await this.artOf(slotId, def, pack, expressionSlots);
    return art && this.geometry.boundsOf(art.key, art.inner, pack.canvas);
  }

  /** The bounds a slot's adjustment turns about; not measured when it only moves. */
  private async boundsFor(
    slot: SlotDef, def: VnCharacter, pack: PartManifest, expressionSlots: Record<string, string>,
  ): Promise<ArtBounds | null> {
    const raw = def.slotTransforms?.[slot.slot];
    if (!raw) {
      return null;
    }
    const { dx, dy, ...shape } = clampSlotTransform(raw);
    return isIdentityTransform({ dx: 0, dy: 0, ...shape }) ? null
      : this.boundsOf(slot.slot, def, pack, expressionSlots);
  }

  /** Compose to a data: URL ready for an <img src> / canvas rasterization. */
  async composeDataUrl(
    def: VnCharacter,
    pack: PartManifest,
    expressionSlots: Record<string, string> = {},
    opts: ComposeOptions = {},
  ): Promise<string> {
    const svg = await this.compose(def, pack, expressionSlots, opts);
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  }

  /** The mouth slot lip-syncs when a non-closed viseme is asked for. */
  private wantsViseme(slot: SlotDef, opts: ComposeOptions): boolean {
    return slot.slot === MOUTH_SLOT && !!opts.viseme && opts.viseme !== 'closed';
  }

  /**
   * Fold the slot's rig transform and, for the mouth, the synthesized viseme
   * onto one layer. Every number is clamped/finite-checked before it reaches
   * an attribute, so a character cannot smuggle markup through a transform.
   *
   * The viseme opens the CHOSEN mouth about its own measured bounds
   * ({@link ComposeOptions.mouthBox}) — the art stays the user's, the emotion's
   * mouth override stays in effect, only the openness changes — and falls back
   * to a small box at the slot anchor when the bounds are unknown.
   */
  private wrapSlot(
    slot: SlotDef,
    markup: string,
    def: VnCharacter,
    pack: PartManifest,
    opts: ComposeOptions,
    synthesizeViseme: boolean,
    bounds: ArtBounds | null,
  ): string {
    const w = num(pack.canvas.width), h = num(pack.canvas.height);
    let inner = markup;
    if (synthesizeViseme && opts.viseme && opts.viseme !== 'closed') {
      const sy = VISEME_OPEN_SCALE[opts.viseme];
      const box = opts.mouthBox ?? {
        x: num(slot.anchor.x) * w - w * 0.05,
        y: num(slot.anchor.y) * h - h * 0.02,
        w: w * 0.1,
        h: h * 0.04,
      };
      const cx = num(box.x) + num(box.w) / 2;
      const cy = num(box.y) + num(box.h) / 2;
      const drop = num(box.h) * 0.12 * (sy - 1);   // the jaw drops; the upper lip stays
      inner =
        `<g data-viseme="${opts.viseme}" transform="translate(0 ${f(drop)}) translate(${f(cx)} ${f(cy)})` +
        ` scale(1 ${f(sy)}) translate(${f(-cx)} ${f(-cy)})">${inner}</g>`;
    }
    const raw = def.slotTransforms?.[slot.slot];
    if (raw && !isIdentityTransform(raw)) {
      const t: SlotTransform = clampSlotTransform(raw);
      // Turn and grow about the middle of the art itself: every part is drawn
      // on the full canvas, so about the slot anchor a bigger eye would drift.
      const { x: px, y: py } = bounds ? boxCenter(bounds.box)
        : { x: num(slot.anchor.x) * w, y: num(slot.anchor.y) * h };
      if (bounds?.pair && (t.gap || t.slant)) {
        inner = spreadPair(inner, bounds.pair, t.gap ?? 0, t.slant ?? 0, w, h);
      }
      const size = t.tall ? `${f(t.scale)} ${f(t.scale * t.tall)}` : f(t.scale);
      inner =
        `<g data-rig="${slot.slot}" transform="translate(${f(t.dx)} ${f(t.dy)}) translate(${f(px)} ${f(py)})` +
        ` rotate(${f(t.rot)}) scale(${size}) translate(${f(-px)} ${f(-py)})">${inner}</g>`;
    }
    return inner;
  }

  /** A pack part's inner markup — what the geometry service rasterises. */
  async partMarkup(pack: PartManifest, part: PartDef): Promise<string> {
    return this.partFile(`${this.assetsBase}packs/${pack.packId}/${part.file}`);
  }

  /** Fetch a pack part SVG and return its `<svg>` inner markup (cached). */
  private async partFile(url: string): Promise<string> {
    const hit = this.cache.get(url);
    if (hit !== undefined) {
      return hit;
    }
    const text = await (await fetch(url, { cache: 'force-cache' })).text();
    const inner = this.svgInner(text);
    this.cache.set(url, inner);
    return inner;
  }

  /** Extract the inner markup of an `<svg>…</svg>` string. */
  private svgInner(text: string): string {
    const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
    const root = doc.documentElement;
    return root && root.nodeName.toLowerCase() === 'svg' ? root.innerHTML : '';
  }
}
