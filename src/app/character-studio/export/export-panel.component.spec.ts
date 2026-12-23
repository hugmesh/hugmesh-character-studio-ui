import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ExportPanelComponent } from './export-panel.component';
import { CharacterStateService } from '../services/character-state.service';
import { SvgRigService } from '../services/svg-rig.service';
import { CharacterBffService, AvatarResult } from '../services/character-bff.service';
import { PartManifest, ExpressionPreset } from '../models/vn-manifest';

/**
 * EXPORT slice — WYSIWYG fidelity + moderated-avatar status mapping.
 *
 * FIDELITY REGRESSION (would-have-caught the shipped HIGH bug): the live preview
 * composes WITH the active expression overrides (studio-canvas binds
 * `[expressionSlots]="state.activeExpressionSlots()"`), but the pre-fix export
 * composed WITHOUT them — so a non-default / previewed expression was visible on
 * screen yet dropped from the downloaded PNG and the uploaded avatar (what you saw
 * was not what you exported). These specs pin that both export paths now compose
 * with the SAME expression slots the preview uses.
 *
 * STATUS MAPPING: the export panel translates each avatar-write outcome from the
 * (off-stack) user-bff into a distinct aria-live message; asserted deterministically
 * here at the client boundary (the e2e @cluster scenarios cover the live round-trip).
 */
describe('ExportPanelComponent — export fidelity + status mapping', () => {
  let fixture: ComponentFixture<ExportPanelComponent>;
  let component: ExportPanelComponent;
  let state: CharacterStateService;
  let rig: SvgRigService;
  let bff: CharacterBffService;

  // A "happy" expression that swaps the eyes: with it on show, an export that
  // forgets the expression differs from the preview.
  const pack: PartManifest = {
    packId: 'test-pack',
    version: '1',
    displayName: 'Test',
    canvas: { width: 100, height: 100 },
    expressionSlots: ['eyes'],
    expressions: [{ id: 'happy', path: 'expressions/happy.json' }],
    slots: [
      {
        slot: 'body',
        zOrder: 0,
        required: true,
        anchor: { x: 0, y: 0 },
        parts: [{ id: 'body_0', displayName: 'Body', file: 'body.svg' }],
      },
      {
        slot: 'eyes',
        zOrder: 10,
        required: true,
        anchor: { x: 0, y: 0 },
        parts: [
          { id: 'eyes_base', displayName: 'Base eyes', file: 'eyes_base.svg' },
          { id: 'eyes_happy', displayName: 'Happy eyes', file: 'eyes_happy.svg' },
        ],
      },
    ],
  };
  const happy: ExpressionPreset = { id: 'happy', slots: { eyes: 'eyes_happy' } };
  // A tiny valid SVG so the (unmocked) rasterizer can produce a blob when a test
  // needs composePng to succeed all the way to the BFF call.
  const STUB_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"></svg>';

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [ExportPanelComponent] }).compileComponents();
    state = TestBed.inject(CharacterStateService);
    rig = TestBed.inject(SvgRigService);
    bff = TestBed.inject(CharacterBffService);
    state.init(pack, undefined, [happy]);
    state.setExpression('happy');
    fixture = TestBed.createComponent(ExportPanelComponent);
    fixture.componentRef.setInput('pack', pack);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('exports the moves of the user\'s own expression too', async () => {
    state.showLook({ slots: {}, transforms: { eyes: { dx: 7, dy: 0, scale: 1, rot: 0 } } });
    const composeSpy = spyOn(rig, 'compose').and.rejectWith(new Error('stop-before-raster'));
    await component.download();
    expect(composeSpy.calls.mostRecent().args[0].slotTransforms).toEqual({ eyes: { dx: 7, dy: 0, scale: 1, rot: 0 } });
    expect(state.character()!.slotTransforms).toBeUndefined();
  });

  it('download() composes with the active expression slots (WYSIWYG — would-have-caught)', async () => {
    // Reject after recording so we assert the compose CALL without depending on
    // the rasterizer; the pre-fix code called compose(def, pack) with NO third
    // arg, dropping the on-screen expression layers from the export.
    const composeSpy = spyOn(rig, 'compose').and.rejectWith(new Error('stop-before-raster'));
    await component.download();
    expect(composeSpy).toHaveBeenCalledOnceWith(state.character()!, pack, { eyes: 'eyes_happy' }, jasmine.objectContaining({ omit: [] }));
  });

  it('setAsAvatar() composes with the active expression slots (WYSIWYG — would-have-caught)', async () => {
    const composeSpy = spyOn(rig, 'compose').and.rejectWith(new Error('stop-before-raster'));
    await component.setAsAvatar();
    expect(composeSpy).toHaveBeenCalledOnceWith(state.character()!, pack, { eyes: 'eyes_happy' }, jasmine.objectContaining({ omit: [] }));
  });

  it('maps a successful avatar write to the success status', async () => {
    spyOn(rig, 'compose').and.resolveTo(STUB_SVG);
    const bffSpy = spyOn(bff, 'exportAvatar').and.resolveTo({ avatarUrl: 'mxc://home/new' } as AvatarResult);
    await component.setAsAvatar();
    expect(bffSpy).toHaveBeenCalledTimes(1);
    expect(component.status()).toBe('Set as your mesh avatar.');
  });

  it('maps a 422 content-policy block to the blocked message', async () => {
    spyOn(rig, 'compose').and.resolveTo(STUB_SVG);
    spyOn(bff, 'exportAvatar').and.rejectWith(new Error('blocked-by-content-policy'));
    await component.setAsAvatar();
    expect(component.status()).toBe('Blocked by content policy — adjust your character and try again.');
  });

  it('maps a 401 to the sign-in message', async () => {
    spyOn(rig, 'compose').and.resolveTo(STUB_SVG);
    spyOn(bff, 'exportAvatar').and.rejectWith(new Error('exportAvatar 401'));
    await component.setAsAvatar();
    expect(component.status()).toBe('Sign in to set your avatar.');
  });

  it('maps an unexpected failure to the generic failure message', async () => {
    spyOn(rig, 'compose').and.resolveTo(STUB_SVG);
    spyOn(bff, 'exportAvatar').and.rejectWith(new Error('exportAvatar 500'));
    await component.setAsAvatar();
    expect(component.status()).toBe('Avatar export failed.');
  });
});

/**
 * "Go live as an avatar" only for a session that can open Owncast
 * (hugmesh-generator#619). The link is a full-page navigation to the Owncast remote;
 * without access it only ever led to a refusal.
 */
describe('ExportPanelComponent — Go live link follows Owncast access', () => {
  const pack: PartManifest = {
    packId: 'p', version: '1', displayName: 'P', canvas: { width: 10, height: 10 },
    slots: [{ slot: 'body', zOrder: 0, required: true, anchor: { x: 0, y: 0 },
              parts: [{ id: 'b', displayName: 'B', file: 'b.svg' }] }],
  };

  async function render(access: boolean): Promise<ComponentFixture<ExportPanelComponent>> {
    await TestBed.configureTestingModule({ imports: [ExportPanelComponent] }).compileComponents();
    spyOn(TestBed.inject(CharacterBffService), 'canOpenOwncast').and.resolveTo(access);
    TestBed.inject(CharacterStateService).init(pack, undefined, []);
    const f = TestBed.createComponent(ExportPanelComponent);
    f.componentRef.setInput('pack', pack);
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  it('shows the link, pointing at the avatar cam, when the gateway allows Owncast', async () => {
    const link = (await render(true)).nativeElement.querySelector('[data-testid="cs-go-live"]');
    expect(link).not.toBeNull();
    expect(link.getAttribute('href')).toBe('/owncast/avatar-cam');
  });

  it('leaves the link out when the session cannot open Owncast', async () => {
    const f = await render(false);
    expect(f.nativeElement.querySelector('[data-testid="cs-go-live"]')).toBeNull();
    expect(f.nativeElement.querySelector('[data-testid="cs-export-download"]')).not.toBeNull();
  });
});
