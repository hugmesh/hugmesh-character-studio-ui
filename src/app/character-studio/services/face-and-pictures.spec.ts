import { TestBed } from '@angular/core/testing';
import { FACE_GROUPS } from '../models/face-controls';
import { buildDefaultCharacter, clampSlotTransform } from '../models/vn-character';
import { ExpressionPreset, PartManifest } from '../models/vn-manifest';
import { FaceBox, readFace } from '../util/face-map';
import { randomizeCharacter } from '../util/randomize';
import { CharacterShotService, FRAME_COUNT, Framing } from './character-shot.service';
import { CharacterStateService } from './character-state.service';
import { EXPRESSION_STORAGE_KEY, ExpressionLibraryService, cleanLook } from './expression-library.service';
import { SvgRigService } from './svg-rig.service';

/** Plain shapes at known places, so what a picture should show can be computed. */
const ART: Record<string, string> = {
  backdrop: '<rect width="1000" height="1000" fill="#00ff00"/>',
  body: '<rect x="350" y="600" width="300" height="400" fill="#888888"/>',
  head: '<rect x="300" y="200" width="400" height="400" fill="#ddaa88"/>',
  'eyes-angry': '<rect x="360" y="300" width="80" height="60" fill="#111111"/><rect x="560" y="300" width="80" height="60" fill="#111111"/>',
  'eyes-open': '<rect x="360" y="300" width="80" height="80" fill="#111111"/><rect x="560" y="300" width="80" height="80" fill="#111111"/>',
  'eyes-shut': '<rect x="360" y="330" width="80" height="10" fill="#111111"/><rect x="560" y="330" width="80" height="10" fill="#111111"/>',
  mouth: '<rect x="440" y="480" width="120" height="30" fill="#0000ff"/>',
};
const slot = (id: string, zOrder: number, parts: string[], required = false) => ({
  slot: id, zOrder, required, anchor: { x: 0.5, y: 0.5 },
  parts: parts.map(p => ({ id: p, displayName: p, file: `${p}.svg` })),
});
const PACK: PartManifest = {
  packId: 'p', version: '1', displayName: 'P', canvas: { width: 1000, height: 1000 },
  expressions: [{ id: 'neutral', path: '' }, { id: 'sleepy', path: '' }],
  slots: [slot('backdrop', 0, ['backdrop']), slot('body', 10, ['body'], true), slot('head', 20, ['head'], true),
    slot('eyes', 30, ['eyes-angry', 'eyes-open', 'eyes-shut'], true), slot('mouth', 40, ['mouth'])],
};
PACK.slots[4].parts[0].tintRegions = [{ region: 'line', svgClass: 'region-line', defaultPalette: '#123456' }];
const PRESETS: ExpressionPreset[] = [
  { id: 'neutral', slots: { eyes: 'eyes-open' } }, { id: 'sleepy', slots: { eyes: 'eyes-shut' } }];

describe('a talking figure for another page', () => {
  it('moves through one round, with its open mouths only where the mouth is', async () => {
    const rig = TestBed.inject(SvgRigService);
    spyOn(rig as unknown as { partFile(url: string): Promise<string> }, 'partFile')
      .and.callFake(async url => ART[url.split('/').pop()!.replace('.svg', '')]);
    const def = { ...buildDefaultCharacter(PACK), slots: { body: 'body', head: 'head', eyes: 'eyes-open', mouth: 'mouth' } };
    const blue = (c: HTMLCanvasElement) => {
      const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
      return data.filter((v, i) => i % 4 === 2 && v > 200 && data[i - 1] < 60).length;
    };
    const frames = [];
    for await (const frame of TestBed.inject(CharacterShotService).talking(def, PACK, {}, 'body', 250)) {
      frames.push(frame);
    }
    expect(frames.length).toBe(FRAME_COUNT);
    const [first] = frames;
    expect(first.shut.width).toBe(250);
    expect(first.at!.w * first.at!.h).withContext('a patch, not the figure').toBeLessThan(250 * 250 / 8);
    expect(blue(first.shut)).toBeGreaterThan(0);
    expect(blue(first.half!)).toBeGreaterThan(blue(first.shut));
    expect(blue(first.open!)).toBeGreaterThan(blue(first.half!));
  });
});

describe('the face the user chose', () => {
  let state: CharacterStateService;
  beforeEach(() => {
    state = TestBed.inject(CharacterStateService);
    state.init(PACK, undefined, PRESETS);
  });

  it('starts from the pack\'s neutral face, or from its starter', () => {
    expect(state.character()!.slots['eyes']).toBe('eyes-open');
    const started = buildDefaultCharacter({ ...PACK, starter: { eyes: 'eyes-shut' } });
    expect(started.slots).toEqual({ backdrop: null, body: 'body', head: 'head', eyes: 'eyes-shut', mouth: null });
  });

  it('is what neutral shows (the pack\'s neutral parts used to hide every choice)', () => {
    state.setSlot('eyes', 'eyes-angry');
    expect(state.activeExpression()).toBe('neutral');
    expect(state.activeExpressionSlots()).toEqual({});
  });

  it('comes back on show when a part is chosen under an expression that covers it', () => {
    state.setExpression('sleepy');
    state.setSlot('mouth', null);
    expect(state.activeExpression()).withContext('sleepy leaves the mouth alone').toBe('sleepy');
    state.setSlot('eyes', 'eyes-angry');
    expect(state.activeExpression()).toBe('neutral');
  });

  it('has sliders that stay inside what a character may store', () => {
    for (const g of FACE_GROUPS) {
      for (const c of g.controls) {
        for (const v of [c.min, c.max]) {
          expect(clampSlotTransform({ [c.key]: v })[c.key]).withContext(`${g.slot} ${c.key}`).toBe(v);
        }
      }
    }
  });

  it('is a resting one when randomized', () => {
    const named = { ...PACK, slots: PACK.slots.map(s => ({ ...s, parts: s.parts.map(p => ({ ...p })) })) };
    named.slots[3].parts = ['eyes_angry_01', 'eyes_round_01', 'eyes_sad_01']
      .map(id => ({ id, displayName: id, file: `${id}.svg` }));
    for (let i = 0; i < 10; i++) {
      expect(randomizeCharacter(named, () => i / 10).slots['eyes']).toBe('eyes_round_01');
    }
  });
});

describe('ExpressionLibraryService', () => {
  let state: CharacterStateService;
  beforeEach(() => {
    localStorage.removeItem(EXPRESSION_STORAGE_KEY);
    state = TestBed.inject(CharacterStateService);
    state.init(PACK, undefined, PRESETS);
  });
  afterEach(() => localStorage.removeItem(EXPRESSION_STORAGE_KEY));

  it('saves, shows, edits and deletes an expression without touching the character', () => {
    const library = TestBed.inject(ExpressionLibraryService);
    state.setSlotTransform('eyes', { dx: 5, dy: 0, scale: 1, rot: 0 });
    const before = JSON.stringify(state.character());
    const look = { slots: { eyes: 'eyes-shut' }, transforms: { eyes: { dx: 10, dy: 0, scale: 2, rot: 0 } } };
    expect(library.save('   ', 'sleepy', look)).toBeFalse();
    expect(library.save('Dozing', 'sleepy', look)).toBeTrue();
    const [entry] = library.custom();
    expect(library.shownId()).toBe(entry.id);
    expect(state.activeExpression()).withContext('no named one is on show').toBe('');
    expect(state.activeExpressionSlots()).toEqual({ eyes: 'eyes-shut' });
    expect(state.shownCharacter()!.slotTransforms!['eyes']).toEqual({ dx: 15, dy: 0, scale: 2, rot: 0 });
    expect(JSON.stringify(state.character())).toBe(before);
    library.save('Napping', 'sleepy', look, entry.id);
    expect(library.custom().map(e => e.name)).toEqual(['Napping']);
    expect(JSON.parse(localStorage.getItem(EXPRESSION_STORAGE_KEY)!).length).toBe(1);
    library.remove(entry.id);
    expect(state.activeExpression()).toBe('neutral');
    expect(library.custom()).toEqual([]);
  });

  it('offers each art set only its own, and never a part that is gone', () => {
    const library = TestBed.inject(ExpressionLibraryService);
    library.save('Gone', 'neutral', { slots: { eyes: 'removed', mouth: 'mouth' } });
    expect(state.activeExpressionSlots()).toEqual({ mouth: 'mouth' });
    state.init({ ...PACK, packId: 'other' }, undefined, PRESETS);
    expect(library.custom()).toEqual([]);
  });

  it('cleans what storage may have mangled', () => {
    expect(cleanLook({ slots: { eyes: 5, mouth: 'm', evil: 'x' }, transforms: { eyes: { scale: 99 }, brows: 'no' } }))
      .toEqual({ slots: { mouth: 'm' }, transforms: { eyes: { dx: 0, dy: 0, scale: 2, rot: 0 } } });
    expect(cleanLook(null)).toEqual({ slots: {}, transforms: {} });
  });
});

describe('CharacterShotService', () => {
  let shots: CharacterShotService;
  beforeEach(() => {
    const rig = TestBed.inject(SvgRigService);
    spyOn<any>(rig, 'partFile').and.callFake((url: string) =>
      Promise.resolve(ART[url.split('/').pop()!.replace('.svg', '')]));
    shots = TestBed.inject(CharacterShotService);
  });

  async function look(framing: Framing, over = {}, expression = {}) {
    const def = { ...buildDefaultCharacter({ ...PACK, starter: { backdrop: 'backdrop', eyes: 'eyes-open', mouth: 'mouth' } }), ...over };
    const png = await shots.shot(def, PACK, expression, framing, 500);
    const image = await createImageBitmap(png);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 500;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    const at = (x: number, y: number) =>
      '#' + Array.from(ctx.getImageData(Math.floor(x * 500), Math.floor(y * 500), 1, 1).data, v => v.toString(16).padStart(2, '0')).join('');
    return { at, face: readFace(await png.arrayBuffer())?.face };
  }
  const middle = ([x, y, w, h]: FaceBox): [number, number] => [x + w / 2, y + h / 2];

  it('says where the mouth and eyes are, whatever part of the character it shows', async () => {
    for (const framing of ['full', 'body', 'bust', 'face'] as const) {
      const { at, face } = await look(framing);
      expect(at(...middle(face!.mouth))).withContext(framing).toBe('#0000ffff');
      expect(face!.eyes.length).toBe(2);
      for (const eye of face!.eyes) {
        expect(at(...middle(eye))).withContext(framing).toBe('#111111ff');
      }
      expect(face!.line).toBe('#123456');
      expect(face!.skin).toBe('#ddaa88');
      expect(at(0.01, 0.01)).withContext(`${framing} backdrop`).toBe(framing === 'full' ? '#00ff00ff' : '#00000000');
    }
  });

  it('follows the face when it is moved, turned, grown and spread', async () => {
    const { at, face } = await look('body', { slotTransforms: {
      mouth: { dx: 30, dy: 40, scale: 1.5, rot: 10, tall: 1.4 },
      eyes: { dx: -10, dy: -20, scale: 1.2, rot: 15, gap: 20 },
    } });
    expect(at(...middle(face!.mouth))).toBe('#0000ffff');
    expect(face!.mouth[2]).toBeCloseTo(0.18, 1);
    for (const eye of face!.eyes) {
      expect(at(...middle(eye))).toBe('#111111ff');
    }
  });

  it('does not offer shut eyes for blinking, and has no note without a mouth', async () => {
    const shut = await look('body', {}, { eyes: 'eyes-shut' });
    expect(shut.face!.eyes).toEqual([]);
    expect(shut.face!.skin).toBeNull();
    const mute = await look('body', { slots: { body: 'body', head: 'head', eyes: 'eyes-open', mouth: null } });
    expect(mute.face).toBeUndefined();
  });

  it('shows the head alone in a face picture', async () => {
    const { at } = await look('face');
    expect(at(0.5, 0.5)).toBe('#ddaa88ff');
    expect(at(0.5, 0.99)).withContext('no body below').toBe('#00000000');
    expect((await look('bust')).at(0.5, 0.93)).withContext('shoulders').toBe('#888888ff');
  });
});
