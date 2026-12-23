import { TestBed } from '@angular/core/testing';
import { DEFAULT_LIFE } from '../rig/life';
import { VnCharacter } from '../models/vn-character';
import { PartManifest } from '../models/vn-manifest';
import { PixiRigService } from './pixi-rig.service';
import { SvgRigService } from './svg-rig.service';

const SIZE = 100;
/** Each part is one plain rectangle, so a pixel tells which part is on show. */
const ART: Record<string, string> = {
  'body.svg': '<rect class="region-fur" width="100" height="100"/>',
  'eyes.svg': '<rect fill="#00ff00" x="20" y="20" width="60" height="10"/>',
  'eyes-shut.svg': '<rect fill="#ffff00" x="20" y="20" width="60" height="10"/>',
  'mouth.svg': '<rect fill="#0000ff" x="40" y="60" width="20" height="10"/>',
  'mouth-sad.svg': '<rect fill="#ff00ff" x="40" y="60" width="20" height="10"/>',
};
const part = (id: string) => ({ id, displayName: id, file: `${id}.svg` });
const slot = (name: string, zOrder: number, ...ids: string[]) =>
  ({ slot: name, zOrder, required: true, anchor: { x: 0.5, y: 0.5 }, parts: ids.map(part) });

const pack: PartManifest = {
  packId: 'p', version: '1', displayName: 'P', canvas: { width: SIZE, height: SIZE },
  slots: [
    slot('mouth', 110, 'mouth', 'mouth-sad'),
    slot('eyes', 100, 'eyes', 'eyes-shut'),
    { ...slot('body', 20), parts: [
      { ...part('body'), tintRegions: [{ region: 'fur', svgClass: 'region-fur', defaultPalette: '#101010' }] },
    ] },
  ],
};
const character = (fur = '#ff0000'): VnCharacter => ({
  schemaVersion: 1, packId: 'p', name: 'c', palette: { fur }, defaultExpression: 'neutral',
  slots: { body: 'body', eyes: 'eyes', mouth: 'mouth' }, transform: { scale: 1, offsetX: 0, offsetY: 0 },
  life: { ...DEFAULT_LIFE, finish: false }, // plain colours can be compared exactly
});

describe('PixiRigService', () => {
  let rig: PixiRigService;
  let canvas: HTMLCanvasElement;
  let fetched: jasmine.Spy;

  /** The colour on the canvas at a point, as #rrggbb. */
  function at(x: number, y: number): string {
    const app = (rig as any).app;
    app.render();
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(canvas, 0, 0);
    return '#' + [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('');
  }

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [PixiRigService] });
    fetched = spyOn<any>(TestBed.inject(SvgRigService), 'partFile')
      .and.callFake((url: string) => Promise.resolve(ART[url.split('/').pop()!]));
    rig = TestBed.inject(PixiRigService);
    canvas = document.createElement('canvas');
    await rig.mount(canvas, SIZE, SIZE);
  });

  afterEach(() => rig.destroy());

  it('stacks the chosen parts in z-order and in the character\'s colours', async () => {
    expect(await rig.compose(character(), pack)).toBe(3);
    expect(at(5, 5)).toBe('#ff0000');
    expect(at(50, 25)).toBe('#00ff00');
    expect(at(50, 65)).toBe('#0000ff');
  });

  it('puts an expression on, and takes it off again', async () => {
    await rig.compose(character(), pack);
    await rig.setExpression({ eyes: 'eyes-shut', mouth: 'mouth-sad' });
    expect([at(50, 25), at(50, 65), at(5, 5)]).toEqual(['#ffff00', '#ff00ff', '#ff0000']);
    await rig.setExpression({});
    expect([at(50, 25), at(50, 65)]).toEqual(['#00ff00', '#0000ff']);
  });

  it('opens the mouth on show, whatever the expression, and closes it', async () => {
    await rig.compose(character(), pack, { mouth: 'mouth-sad' });
    await rig.preloadVisemes();
    expect(at(50, 73)).toBe('#ff0000');
    await rig.setViseme('open');
    expect(at(50, 73)).toBe('#ff00ff');
    await rig.setViseme('closed');
    expect(at(50, 73)).toBe('#ff0000');
  });

  it('keeps the newest of two faces when the older one is slower', async () => {
    await rig.compose(character(), pack);
    let release!: () => void;
    const held = new Promise<void>(r => (release = r));
    fetched.and.callFake(async (url: string) => {
      if (url.endsWith('eyes-shut.svg')) {
        await held;
      }
      return ART[url.split('/').pop()!];
    });
    const slow = rig.setExpression({ eyes: 'eyes-shut' });
    await rig.setExpression({});
    release();
    await slow;
    expect(at(50, 25)).toBe('#00ff00');
  });

  it('replaces the character', async () => {
    await rig.compose(character(), pack);
    await rig.compose(character('#808080'), pack);
    expect(at(5, 5)).toBe('#808080');
    expect((rig as any).app.stage.children.length).toBe(1);
  });

  it('does nothing before a character is shown and survives being torn down mid-draw', async () => {
    await rig.setExpression({ eyes: 'eyes-shut' });
    const pending = rig.compose(character(), pack);
    rig.destroy();
    await expectAsync(pending).toBeResolved();
  });
});
