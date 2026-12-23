import { PartManifest, stackOrder } from './vn-manifest';

describe('stackOrder', () => {
  const part = (id: string, zOrder?: number) => ({ id, displayName: id, file: `${id}.svg`, ...(zOrder ? { zOrder } : {}) });
  const slot = (name: string, zOrder: number, ...parts: ReturnType<typeof part>[]) =>
    ({ slot: name, zOrder, required: false, anchor: { x: 0, y: 0 }, parts });
  const pack: PartManifest = {
    packId: 'p', version: '1', displayName: 'P', canvas: { width: 10, height: 10 },
    slots: [slot('head', 60, part('head')), slot('markings', 30, part('stripes'), part('mask', 62)), slot('body', 20, part('body'))],
  };
  const order = (markings: string) =>
    stackOrder(pack, s => (s === 'markings' ? markings : null)).map(s => s.slot);

  it('stacks by slot, unless the chosen part belongs somewhere else', () => {
    expect(order('stripes')).toEqual(['body', 'markings', 'head']);
    expect(order('mask')).withContext('a mask is drawn on the face').toEqual(['body', 'head', 'markings']);
  });
});
