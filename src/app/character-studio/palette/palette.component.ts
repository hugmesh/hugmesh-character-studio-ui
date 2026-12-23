import { Component, computed, inject, input } from '@angular/core';
import { CharacterStateService } from '../services/character-state.service';
import { PartManifest } from '../models/vn-manifest';

/**
 * One colour input per tint region present in the active pack (B0 §3.2).
 * Changing a colour calls {@link CharacterStateService.setPalette}, which
 * re-composes the canvas — applied via SvgRigService's independent per-region
 * recolor (CSS custom properties), so each tint region can be recoloured
 * separately (the v1 single-region limitation is gone; see vn-manifest.ts's
 * TintRegion doc).
 */
@Component({
  selector: 'hug-palette',
  standalone: true,
  imports: [],
  templateUrl: './palette.component.html',
  styleUrl: './palette.component.scss',
})
export class PaletteComponent {
  readonly pack = input.required<PartManifest>();

  private readonly state = inject(CharacterStateService);
  readonly character = this.state.character;

  /**
   * The regions of the parts on show, with each one's default colour: a colour
   * no part uses would change nothing.
   */
  private readonly drawn = computed(() => {
    const c = this.character();
    const swapped = this.state.activeExpressionSlots();
    const found = new Map<string, string>();
    for (const slot of this.pack().slots) {
      const id = swapped[slot.slot] ?? c?.slots[slot.slot];
      const blend = c?.slotBlend?.[slot.slot]?.toId;
      const regions = c?.userParts?.[slot.slot]?.tintRegions
        ?? slot.parts.filter(p => p.id === id || p.id === blend).flatMap(p => p.tintRegions ?? []);
      for (const tr of regions) {
        if (!found.has(tr.region)) {
          found.set(tr.region, tr.defaultPalette);
        }
      }
    }
    return found;
  });
  readonly regions = computed<string[]>(() => [...this.drawn().keys()]);

  labelOf(region: string): string {
    return region === 'clothtrim' ? 'cloth trim' : region;
  }

  colorOf(region: string): string {
    return this.character()?.palette[region] ?? this.drawn().get(region) ?? '#000000';
  }

  onColor(region: string, ev: Event): void {
    this.state.setPalette(region, (ev.target as HTMLInputElement).value);
  }
}
