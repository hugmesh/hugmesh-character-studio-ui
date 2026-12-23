import { SlotTransform } from './vn-character';

/** One slider over a face layer. `low`/`high` name its two ends. */
export interface FaceControl {
  key: 'dx' | 'dy' | 'scale' | 'rot' | 'tall' | 'gap' | 'slant';
  label: string;
  low: string;
  high: string;
  min: number;
  max: number;
  step: number;
}

export interface FaceGroup {
  slot: string;
  title: string;
  controls: readonly FaceControl[];
}

const size = (min = 0.6, max = 1.6): FaceControl =>
  ({ key: 'scale', label: 'Size', low: 'Small', high: 'Big', min, max, step: 0.01 });
const height = (reach: number): FaceControl =>
  ({ key: 'dy', label: 'Position', low: 'Higher', high: 'Lower', min: -reach, max: reach, step: 1 });
const spacing = (min: number, max: number): FaceControl =>
  ({ key: 'gap', label: 'Spacing', low: 'Close', high: 'Wide', min, max, step: 1 });
const slant = (low: string, high: string): FaceControl =>
  ({ key: 'slant', label: 'Slant', low, high, min: -25, max: 25, step: 0.5 });

/**
 * The face settings, in the order people look for them. They write the same
 * per-layer adjustments the "Fine-tune" panel does; ranges are in pixels of the
 * 1024 px canvas all packs share, and stay where a face still looks like one.
 */
export const FACE_GROUPS: readonly FaceGroup[] = [
  {
    slot: 'eyes', title: 'Eyes', controls: [
      size(),
      { key: 'tall', label: 'Openness', low: 'Narrow', high: 'Tall', min: 0.5, max: 1.5, step: 0.01 },
      spacing(-24, 40), slant('Droopy', 'Sharp'), height(60),
    ],
  },
  { slot: 'brows', title: 'Brows', controls: [size(), spacing(-24, 40), slant('Worried', 'Stern'), height(60)] },
  {
    slot: 'mouth', title: 'Mouth', controls: [
      size(),
      { key: 'tall', label: 'Openness', low: 'Flat', high: 'Full', min: 0.5, max: 2, step: 0.01 },
      { key: 'rot', label: 'Tilt', low: 'Left', high: 'Right', min: -20, max: 20, step: 0.5 },
      height(50),
    ],
  },
  { slot: 'feature', title: 'Face feature', controls: [size(), height(60)] },
  { slot: 'ears', title: 'Ears', controls: [size(), spacing(-40, 60), slant('Down', 'Up'), height(80)] },
  { slot: 'hair', title: 'Hair', controls: [size(0.8, 1.3), height(60)] },
];

/** The slots an expression may change. */
export const EXPRESSION_SLOTS = ['eyes', 'brows', 'mouth'] as const;

export function controlValue(t: SlotTransform | null | undefined, key: FaceControl['key']): number {
  return t?.[key] ?? (key === 'scale' || key === 'tall' ? 1 : 0);
}
