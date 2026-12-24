/**
 * The signed-in user's 2D character as a moving, talking picture, for other pages
 * of the mesh (Go live draws it into a stream). Built into ONE plain script,
 * `/character-studio/talking-figure.js`, because one remote cannot use another
 * remote's Angular code:
 *
 *   const { loadTalkingFigure } = await import('/character-studio/talking-figure.js');
 *   const figure = await loadTalkingFigure({ size: 640 });
 *   figure?.draw(ctx, performance.now(), openness, x, y, side);
 *
 * It is drawn by the studio's own code, so it looks and moves as it does there.
 */
import { VnCharacter } from '../app/character-studio/models/vn-character';
import { ExpressionPreset } from '../app/character-studio/models/vn-manifest';
import { VisemeCadence } from '../app/character-studio/lipsync/viseme';
import { AssetManifestService } from '../app/character-studio/services/asset-manifest.service';
import { CharacterShotService, FRAME_COUNT, FRAME_MS, Framing, TalkingFrame }
  from '../app/character-studio/services/character-shot.service';
import { LocalCopyService } from '../app/character-studio/services/local-copy.service';
import { inject } from './no-angular';

export interface TalkingFigure {
  readonly name: string;
  readonly expressions: readonly { id: string; label: string }[];
  /** Change its face; '' is its own. The old one stays until the new one is ready. */
  wear(expression: string): Promise<void>;
  /** Draw it as it is at `now` (ms), its mouth `openness` (0..1) open. */
  draw(ctx: CanvasRenderingContext2D, now: number, openness: number, x: number, y: number, side: number): void;
}

/** Null when this person has not made a 2D character yet. */
export async function loadTalkingFigure(
  options: { size?: number; framing?: Exclude<Framing, 'full'> } = {},
): Promise<TalkingFigure | null> {
  const def = await myCharacter();
  if (!def) {
    return null;
  }
  const manifests = inject(AssetManifestService);
  const pack = await manifests.loadPack(def.packId);
  const presets: ExpressionPreset[] = await manifests.loadExpressions(pack);
  const shots = inject(CharacterShotService);
  const size = options.size ?? 640;
  const cadence = new VisemeCadence();
  let frames: TalkingFrame[] = [];
  let latest = 0;

  const wear = async (id: string): Promise<void> => {
    const run = ++latest;
    const slots = presets.find(p => p.id === id)?.slots ?? {};
    const next: TalkingFrame[] = [];
    for await (const frame of shots.talking(def, pack, slots, options.framing ?? 'bust', size)) {
      if (run !== latest) {
        return;   // another face was chosen meanwhile
      }
      next.push(frame);
    }
    frames = next;
  };
  await wear('');

  return {
    name: def.name,
    expressions: presets.map(p => ({ id: p.id, label: p.displayName ?? p.id })),
    wear,
    draw(ctx, now, openness, x, y, side) {
      const frame = frames[Math.floor(now / FRAME_MS) % FRAME_COUNT];
      ctx.drawImage(frame.shut, x, y, side, side);
      const viseme = cadence.step(openness, now);
      const patch = viseme === 'closed' ? null : frame[viseme];
      if (patch && frame.at) {
        const k = side / size;
        ctx.drawImage(patch, x + frame.at.x * k, y + frame.at.y * k, frame.at.w * k, frame.at.h * k);
      }
    },
  };
}

/** As the studio does it: the server's copy, else the one kept in this browser. */
async function myCharacter(): Promise<VnCharacter | null> {
  try {
    const res = await fetch('/bff/user/vn-character/active',
      { credentials: 'include', signal: AbortSignal.timeout(10_000) });
    if (res.ok) {
      return (await res.json()) as VnCharacter;
    }
  } catch {
    // Offline or slow: the copy in this browser will do.
  }
  return new LocalCopyService().load();
}
