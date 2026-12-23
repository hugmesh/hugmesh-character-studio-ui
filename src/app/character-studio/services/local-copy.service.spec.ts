import { buildDefaultCharacter } from '../models/vn-character';
import { PartManifest } from '../models/vn-manifest';
import { LOCAL_COPY_KEY, LocalCopyService } from './local-copy.service';

describe('LocalCopyService', () => {
  const svc = new LocalCopyService();
  const pack: PartManifest = { packId: 'p', version: '1', displayName: 'P', canvas: { width: 1, height: 1 }, slots: [] };
  const signIn = (id: string | null) => id
    ? localStorage.setItem('hug.session', JSON.stringify({ id })) : localStorage.removeItem('hug.session');

  afterEach(() => {
    for (const id of ['ada', 'bo', null]) {
      signIn(id);
      svc.clear();
    }
    signIn(null);
  });

  it('gives each account its own copy', () => {
    signIn('ada');
    svc.save({ ...buildDefaultCharacter(pack), name: 'Ada' });
    signIn('bo');
    expect(svc.load()).toBeNull();
    signIn(null);
    expect(svc.load()).toBeNull();
    signIn('ada');
    expect(svc.load()!.name).toBe('Ada');
  });

  it('ignores a copy that is not a character', () => {
    for (const raw of ['{', '[]', 'null', '{"packId":"p"}', '{"packId":"p","slots":[],"palette":{}}']) {
      localStorage.setItem(`${LOCAL_COPY_KEY}:guest`, raw);
      expect(svc.load()).withContext(raw).toBeNull();
    }
  });
});
