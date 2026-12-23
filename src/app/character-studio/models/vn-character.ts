import { Life } from '../rig/life';
import { PartManifest, TintRegion } from './vn-manifest';

/**
 * A user-drawn part overriding a slot (B0 drawable, v2 §2). `svgInline` is the
 * (client-sanitized) SVG markup — NOT a pack file. On persist it is re-sanitized
 * server-side and stored; in-session it renders directly.
 */
export interface UserPart {
  svgInline: string;
  tintRegions: TintRegion[];
}

/**
 * A continuous blend for one slot: crossfades the slot's chosen part
 * ({@link VnCharacter.slots}) toward a second part in the SAME slot, instead of
 * only ever picking one or the other. `t=0` renders the chosen part alone,
 * `t=1` renders {@link toId} alone; in between, both layer with complementary
 * opacity (see `SvgRigService.compose`). This is a continuous axis ACROSS a
 * roster of discrete hand-drawn parts (e.g. the body-type roster), not a
 * geometric morph — the parts are independent flat-vector art sharing a
 * common canvas/anchor, not a shared topology, so opacity crossfade is the
 * honest interpolation, not a shape blend.
 */
/**
 * A per-slot RIG adjustment in pack-canvas pixels/degrees: nudge, scale and
 * rotate one layer about the middle of its own art. SPARSE on the character — an
 * identity transform is removed, never stored. Applied by the compositor at
 * compose time, so every edit shows live and exports exactly as previewed.
 */
export interface SlotTransform {
  dx: number;
  dy: number;
  scale: number;
  rot: number;
  /** Vertical stretch on top of `scale` (1 = as drawn). Absent = 1. */
  tall?: number;
  /** For a left/right pair (eyes, brows, ears): pixels each half moves outward. Absent = 0. */
  gap?: number;
  /** For a pair: mirrored tilt in degrees; positive lowers the inner ends. Absent = 0. */
  slant?: number;
}
export const IDENTITY_TRANSFORM: Readonly<SlotTransform> = { dx: 0, dy: 0, scale: 1, rot: 0 };
/** Clamp bounds: a quarter of a 1024 canvas, half-to-double size, ±45°. */
export const SLOT_TRANSFORM_LIMITS = { offset: 256, scaleMin: 0.5, scaleMax: 2, rot: 45, gap: 80 } as const;
export function isIdentityTransform(t: SlotTransform | null | undefined): boolean {
  return !t || (t.dx === 0 && t.dy === 0 && t.scale === 1 && t.rot === 0
    && (t.tall ?? 1) === 1 && !t.gap && !t.slant);
}
export function clampSlotTransform(t: Partial<SlotTransform> | null | undefined): SlotTransform {
  const num = (v: unknown, lo: number, hi: number, fallback: number) => {
    const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
    return Math.min(hi, Math.max(lo, n));
  };
  const L = SLOT_TRANSFORM_LIMITS;
  const tall = num(t?.tall, L.scaleMin, L.scaleMax, 1);
  const gap = num(t?.gap, -L.gap, L.gap, 0);
  const slant = num(t?.slant, -L.rot, L.rot, 0);
  return {
    dx: num(t?.dx, -L.offset, L.offset, 0),
    dy: num(t?.dy, -L.offset, L.offset, 0),
    scale: num(t?.scale, L.scaleMin, L.scaleMax, 1),
    rot: num(t?.rot, -L.rot, L.rot, 0),
    // Only when set, so a character that never used them stores nothing new.
    ...(tall !== 1 ? { tall } : {}),
    ...(gap ? { gap } : {}),
    ...(slant ? { slant } : {}),
  };
}

/** `extra` applied on top of `base`: an expression moving an already adjusted face. */
export function addTransforms(base: SlotTransform | undefined, extra: SlotTransform): SlotTransform {
  const a = clampSlotTransform(base);
  const b = clampSlotTransform(extra);
  return clampSlotTransform({
    dx: a.dx + b.dx,
    dy: a.dy + b.dy,
    scale: a.scale * b.scale,
    rot: a.rot + b.rot,
    tall: (a.tall ?? 1) * (b.tall ?? 1),
    gap: (a.gap ?? 0) + (b.gap ?? 0),
    slant: (a.slant ?? 0) + (b.slant ?? 0),
  });
}

export interface SlotBlend {
  /** The other endpoint partId, in the same slot as the base choice. */
  toId: string;
  /** 0 = base part only, 1 = toId only, in between = both layered. */
  t: number;
}

/**
 * The canonical, replayable description of a character (v2). Persisted as
 * `vn_character.definition` (user-bff) later; here it drives the SVG-DOM rig.
 */
export interface VnCharacter {
  schemaVersion: number;
  packId: string;
  name: string;
  /** slot → chosen partId (or null for an empty slot). */
  slots: Record<string, string | null>;
  /** tint region → hex colour. */
  palette: Record<string, string>;
  transform: { scale: number; offsetX: number; offsetY: number };
  defaultExpression: string;
  /** slot → user-drawn override (takes precedence over the pack part). */
  userParts?: Record<string, UserPart>;
  /** slot → continuous blend toward a second part in that slot (see {@link SlotBlend}). */
  slotBlend?: Record<string, SlotBlend>;
  /** Per-slot rig adjustments (see {@link SlotTransform}); absent = none. */
  slotTransforms?: Record<string, SlotTransform>;
  /** Its look and moves (outline, hops, hearts, what it holds); absent = the usual. */
  life?: Life;
}

/**
 * What an expression changes: other face parts, and moves on top of the
 * character's own adjustments. The character itself is never touched.
 */
export interface FaceLook {
  /** face slot → partId shown instead of the character's own. */
  slots: Record<string, string>;
  transforms?: Record<string, SlotTransform>;
}

/**
 * The character a pack starts with: its `starter` if it names one, else the
 * first part of every slot. `neutral` is the pack's neutral face, for a pack
 * without a starter: parts are listed alphabetically, so the first eyes may
 * well be the angry ones. Each tint region is seeded with its part's colour.
 */
export function buildDefaultCharacter(pack: PartManifest, neutral: Record<string, string> = {}): VnCharacter {
  const slots: Record<string, string | null> = {};
  const palette: Record<string, string> = {};
  for (const s of pack.slots) {
    const wanted = (pack.starter ?? neutral)[s.slot];
    const part = s.parts.find(p => p.id === wanted)
      ?? (pack.starter && !s.required ? undefined : s.parts[0]);
    slots[s.slot] = part ? part.id : null;
    for (const tr of part?.tintRegions ?? []) {
      if (!(tr.region in palette)) {
        palette[tr.region] = tr.defaultPalette;
      }
    }
  }
  return {
    schemaVersion: 1,
    packId: pack.packId,
    name: 'Untitled',
    slots,
    palette,
    transform: { scale: 1, offsetX: 0, offsetY: 0 },
    defaultExpression: 'neutral',
  };
}
