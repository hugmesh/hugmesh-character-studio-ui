import { DEFAULT_LIFE, LOOP_SECONDS, Layer, Life, PROP_IDS, cleanLife, stage } from './life';

const box = { x: 300, y: 500, w: 420, h: 400 };
const LAYERS: Layer[] = [
  { slot: 'backdrop', markup: '<rect id="backdrop"/>', box: null },
  { slot: 'tail', markup: '<path id="tail"/>', box: { x: 640, y: 560, w: 200, h: 200 } },
  { slot: 'wings', markup: '<path id="wings"/>', box: { x: 100, y: 400, w: 800, h: 300 } },
  { slot: 'body', markup: '<path id="body"/>', box },
  { slot: 'head', markup: '<path id="head"/>', box: { x: 300, y: 100, w: 420, h: 400 } },
  { slot: 'eyes', markup: '<path id="eyes"/>', box: { x: 400, y: 280, w: 220, h: 80 } },
];
const draw = (life: Partial<Life> = {}, clock: Parameters<typeof stage>[1]['clock'] = { at: 0 }, layers = LAYERS) =>
  stage(layers, {
    canvas: { width: 1024, height: 1024 }, view: { x: 0, y: 0, w: 1024, h: 1024 },
    life: { ...DEFAULT_LIFE, ...life }, clock, paws: '#abcdef',
  });
/** The classes of every group around the element with this id. */
function around(markup: string, id: string): string[] {
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, 'image/svg+xml');
  expect(doc.querySelector('parsererror')).toBeNull();
  const out: string[] = [];
  for (let el = doc.getElementById(id)?.parentElement; el; el = el.parentElement) {
    out.push(...el.classList);
  }
  return out;
}

describe('life', () => {
  it('moves each part the way that part moves', () => {
    const { markup } = draw({ hop: true });
    expect(around(markup, 'eyes')).toEqual(['blink', 'nod', 'bob', 'hop']);
    expect(around(markup, 'body')).toEqual(['breathe', 'bob', 'hop']);
    expect(around(markup, 'tail')).toEqual(['tail', 'bob', 'hop']);
    expect(around(markup, 'wings')).toContain('wing-l');
    expect(around(markup, 'backdrop')).withContext('the scenery stands still').toEqual([]);
  });

  it('hops no higher than there is room above the head', () => {
    const hop = (y: number) => {
      const layers = LAYERS.map(l => (l.slot === 'head' ? { ...l, box: { ...l.box!, y } } : l));
      return Number(/--hop:-([\d.]+)px/.exec(draw({ hop: true }, { at: 0 }, layers).markup)![1]);
    };
    expect(hop(200)).toBe(52);
    expect(hop(50)).toBeLessThan(30);
    expect(hop(0)).toBe(16);
  });

  it('is a still picture without a clock', () => {
    const { css, markup } = draw({ hop: true, holding: 'orb' }, null);
    expect(css).toBe('');
    expect(markup).not.toContain('class="blink"');
  });

  it('every movement fits a whole number of times into one loop', () => {
    const { css } = draw();
    const lengths = [...css.matchAll(/animation:[\w-]+ ([\d.]+)s/g)].map(m => Number(m[1]));
    expect(lengths.length).toBeGreaterThan(15);
    for (const s of lengths) {
      expect((LOOP_SECONDS / s) % 1).toBeCloseTo(0, 6);
    }
  });

  it('carries on from the given moment, and holds there for a recording', () => {
    expect(draw({}, { at: 1.25 }).css).toContain('.bob{animation:bob 3.2s ease-in-out -1.250s infinite}');
    expect(draw({}, { at: 1.25, frozen: true }).css).toContain('-1.250s infinite paused}');
  });

  it('stays still on a device that asks for less motion, unless the user insists', () => {
    expect(draw().css).toContain('prefers-reduced-motion');
    expect(draw({}, { at: 0, insist: true }).css).not.toContain('prefers-reduced-motion');
  });

  it('puts every prop in the paws, in the colour of the body', () => {
    for (const holding of PROP_IDS) {
      const { markup } = draw({ holding });
      expect(markup).withContext(holding).toContain('fill="#abcdef"');
      around(markup, 'body');
    }
  });

  it('draws no paws for a head on its own', () => {
    expect(draw({ holding: 'orb' }, null, LAYERS.filter(l => l.slot === 'head')).markup).not.toContain('#abcdef');
  });

  it('a marking on the face nods with the head, and one on the body breathes with it', () => {
    const mark: Layer = { slot: 'markings', markup: '<path id="mark"/>', box };
    expect(around(draw({}, { at: 0 }, [...LAYERS, mark]).markup, 'mark')).toContain('nod');
    expect(around(draw({}, { at: 0 }, [...LAYERS.slice(0, 4), mark, ...LAYERS.slice(4)]).markup, 'mark')).toContain('breathe');
  });

  it('keeps hearts inside a close-up', () => {
    const close = stage(LAYERS, {
      canvas: { width: 1024, height: 1024 }, view: { x: 256, y: 64, w: 512, h: 512 },
      life: { ...DEFAULT_LIFE, hearts: true }, clock: null, paws: '#fff',
    });
    expect(close.markup).toContain('translate(256.0 64.0) scale(0.5000)');
  });

  it('cleans what a saved character says', () => {
    expect(cleanLife(undefined)).toEqual(DEFAULT_LIFE);
    expect(cleanLife({ finish: false, hop: 'yes', holding: '<script>', extra: 1 }))
      .toEqual({ ...DEFAULT_LIFE, finish: false });
    expect(cleanLife({ holding: 'book', hearts: true })).toEqual({ ...DEFAULT_LIFE, holding: 'book', hearts: true });
    expect(cleanLife({ holding: 'toString' }).holding).toBeNull();
  });
});
