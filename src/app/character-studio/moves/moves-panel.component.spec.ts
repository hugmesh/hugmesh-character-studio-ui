import { TestBed } from '@angular/core/testing';
import { PartManifest } from '../models/vn-manifest';
import { DEFAULT_LIFE, PROP_IDS } from '../rig/life';
import { AliveService } from '../services/alive.service';
import { CharacterStateService } from '../services/character-state.service';
import { MovesPanelComponent } from './moves-panel.component';

describe('MovesPanelComponent', () => {
  const pack: PartManifest = { packId: 'p', version: '1', displayName: 'P', canvas: { width: 10, height: 10 }, slots: [] };

  function create() {
    const state = TestBed.inject(CharacterStateService);
    state.init(pack);
    const fixture = TestBed.createComponent(MovesPanelComponent);
    fixture.detectChanges();
    const click = (id: string) => {
      (fixture.nativeElement.querySelector(`[data-testid="${id}"]`) as HTMLElement).click();
      fixture.detectChanges();
    };
    return { state, click, el: fixture.nativeElement as HTMLElement };
  }
  beforeEach(() => localStorage.removeItem('hug.studio.alive'));
  afterEach(() => localStorage.removeItem('hug.studio.alive'));

  it('offers every prop and says which one is held', () => {
    const { state, click, el } = create();
    expect(el.querySelectorAll('[data-testid^="cs-hold-"]').length).toBe(PROP_IDS.length + 1);
    click('cs-hold-orb');
    expect(state.character()!.life).toEqual({ ...DEFAULT_LIFE, holding: 'orb' });
    expect(el.querySelector('[data-testid="cs-hold-orb"]')!.getAttribute('aria-pressed')).toBe('true');
    click('cs-hold-none');
    expect(state.character()!.life!.holding).toBeNull();
  });

  it('switches the look and each extra by itself', () => {
    const { state, click } = create();
    click('cs-life-hearts');
    click('cs-life-finish');
    expect(state.character()!.life).toEqual({ ...DEFAULT_LIFE, hearts: true, finish: false });
  });

  it('stops the preview without changing the character', () => {
    const { state, click } = create();
    const alive = TestBed.inject(AliveService);
    expect(alive.on()).toBe(!alive.reduced);
    if (!alive.on()) {
      click('cs-alive');
    }
    const before = state.character();
    const first = alive.clock()!;
    expect(first.at).toBeGreaterThanOrEqual(0);
    click('cs-alive');
    expect(alive.clock()).toBeNull();
    click('cs-alive');
    expect(alive.on()).toBeTrue();
    expect(alive.clock()!.at).withContext('it carries on, not from the start').toBeGreaterThanOrEqual(first.at);
    expect(state.character()).toBe(before);
  });
});
