import { TestBed } from '@angular/core/testing';
import { PartManifest } from '../models/vn-manifest';
import { CharacterShotService } from '../services/character-shot.service';
import { CharacterStateService } from '../services/character-state.service';
import { EXPRESSION_STORAGE_KEY, ExpressionLibraryService } from '../services/expression-library.service';
import { StickerPackService } from '../services/sticker-pack.service';
import { FaceMap, readFace, writeFace } from '../util/face-map';
import { StickerMakerComponent } from './sticker-maker.component';

describe('StickerMakerComponent', () => {
  const pack: PartManifest = {
    packId: 'p', version: '1', displayName: 'P', canvas: { width: 100, height: 100 },
    expressions: [{ id: 'neutral', path: '' }, { id: 'happy', path: '' }],
    slots: [{ slot: 'eyes', zOrder: 1, required: true, anchor: { x: 0.5, y: 0.5 },
      parts: [{ id: 'a', displayName: 'A', file: 'a.svg' }, { id: 'b', displayName: 'B', file: 'b.svg' }] }],
  };
  const face: FaceMap = { mouth: [0.4, 0.6, 0.2, 0.05], eyes: [], line: '#112233', skin: null };

  async function create() {
    localStorage.removeItem(EXPRESSION_STORAGE_KEY);
    const state = TestBed.inject(CharacterStateService);
    state.init(pack, undefined, [{ id: 'neutral', slots: { eyes: 'a' } }, { id: 'happy', displayName: 'Happy', slots: { eyes: 'b' } }]);
    TestBed.inject(ExpressionLibraryService).save('Mischief', 'happy', { slots: { eyes: 'b' } });
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    canvas.getContext('2d')!.fillRect(8, 8, 40, 48);
    const png = await new Promise<Blob>(r => canvas.toBlob(b => r(b!), 'image/png'));
    const shot = spyOn(TestBed.inject(CharacterShotService), 'shot').and.resolveTo(await writeFace(png, face));
    const fixture = TestBed.createComponent(StickerMakerComponent);
    fixture.componentRef.setInput('pack', pack);
    fixture.detectChanges();
    return { fixture, maker: fixture.componentInstance, shot, state };
  }
  afterEach(() => localStorage.removeItem(EXPRESSION_STORAGE_KEY));

  it('makes one per expression, the user\'s own included, and each still knows its mouth', async () => {
    const { maker, shot } = await create();
    await maker.makeAll();
    expect(maker.tiles().map(t => [t.title, t.filedUnder])).toEqual([['neutral', 'neutral'], ['Happy', 'happy'], ['Mischief', 'happy']]);
    expect(shot.calls.allArgs().map(a => a[2])).toEqual([{}, { eyes: 'b' }, { eyes: 'b' }] as Record<string, string>[]);
    for (const tile of maker.tiles()) {
      expect(readFace(await tile.blob.arrayBuffer())).withContext(tile.title).not.toBeNull();
    }
  });

  it('makes moving ones that play in a loop, trimmed as one picture', async () => {
    const { maker } = await create();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const ctx = canvas.getContext('2d')!;
    async function* frames() {
      for (const y of [4, 20]) {
        ctx.clearRect(0, 0, 64, 64);
        ctx.fillRect(16, y, 32, 32);
        yield canvas;
      }
    }
    spyOn(TestBed.inject(CharacterShotService), 'frames').and.callFake(frames);
    maker.outline.set(false);
    maker.moving.set(true);
    await maker.makeAll();
    const [tile] = maker.tiles();
    const decoder = new ImageDecoder({ data: await tile.blob.arrayBuffer(), type: 'image/png' });
    await decoder.tracks.ready;
    await decoder.completed;
    expect(decoder.tracks.selectedTrack!.frameCount).toBe(2);
    const tops: number[] = [];
    for (const frameIndex of [0, 1]) {
      const { image } = await decoder.decode({ frameIndex });
      const c = new OffscreenCanvas(image.displayWidth, image.displayHeight).getContext('2d')!;
      c.drawImage(image, 0, 0);
      const column = c.getImageData(image.displayWidth / 2, 0, 1, image.displayHeight).data;
      tops.push(column.findIndex((v, i) => i % 4 === 3 && v > 128) / 4);
    }
    expect(tops[1] - tops[0]).withContext('the square moved down inside the sticker').toBeGreaterThan(60);
  });

  it('says when the character changed since, but not when only another expression is on show', async () => {
    const { maker, state } = await create();
    await maker.makeAll();
    state.setExpression('happy');
    expect(maker.stale()).toBeFalse();
    state.setSlot('eyes', 'b');
    expect(maker.stale()).toBeTrue();
  });

  it('stops at the first refusal and shows the reason on that sticker', async () => {
    const { maker } = await create();
    await maker.makeAll();
    const upload = spyOn(TestBed.inject(StickerPackService), 'upload').and.resolveTo({ ok: false, message: 'Sign in first.' });
    await maker.saveAll();
    expect(upload).toHaveBeenCalledTimes(1);
    expect(maker.tiles()[0].note).toBe('Sign in first.');
    expect(maker.status()).toContain('Saved 0 of 3');
  });
});
