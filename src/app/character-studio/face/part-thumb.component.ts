import { Component, DestroyRef, ElementRef, computed, effect, inject, input, signal } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { PartDef, PartManifest } from '../models/vn-manifest';
import { CharacterStateService } from '../services/character-state.service';
import { SvgRigService } from '../services/svg-rig.service';

/**
 * A small picture of one part in the character's colours. Drawn only once it
 * scrolls into sight: one slot can hold 90 parts, each its own file.
 */
@Component({
  selector: 'hug-part-thumb',
  standalone: true,
  template: `@if (src(); as s) { <img [src]="s" alt="" width="64" height="64" /> }`,
  styles: `
    :host { display: block; inline-size: 4rem; block-size: 4rem; border-radius: 6px; background: #aaa6bf; }
    img { display: block; inline-size: 100%; block-size: 100%; }
  `,
})
export class PartThumbComponent {
  readonly pack = input.required<PartManifest>();
  readonly part = input.required<PartDef>();

  private readonly rig = inject(SvgRigService);
  private readonly state = inject(CharacterStateService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly seen = signal(false);
  private readonly url = signal('');
  /** A data: URL of the pack's own art, shown in an <img>, where nothing in it can run. */
  readonly src = computed(() => (this.url() ? this.sanitizer.bypassSecurityTrustUrl(this.url()) : null));

  /** Only the colours this part uses, so changing another one redraws nothing. */
  private readonly colours = computed(() => {
    const palette = this.state.character()?.palette ?? {};
    return JSON.stringify((this.part().tintRegions ?? [])
      .filter(r => palette[r.region]).map(r => [r.region, palette[r.region]]));
  });

  constructor() {
    const watcher = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) {
        this.seen.set(true);
        watcher.disconnect();
      }
    }, { rootMargin: '100px' });
    watcher.observe(inject<ElementRef<HTMLElement>>(ElementRef).nativeElement);
    inject(DestroyRef).onDestroy(() => watcher.disconnect());

    let latest = 0;
    effect(() => {
      if (!this.seen()) {
        return;
      }
      const run = ++latest;
      const palette = Object.fromEntries(JSON.parse(this.colours()) as [string, string][]);
      this.rig.thumbnail(this.pack(), this.part(), palette).then(
        url => run === latest && this.url.set(url),
        () => undefined, // the button still has its name
      );
    });
  }
}
