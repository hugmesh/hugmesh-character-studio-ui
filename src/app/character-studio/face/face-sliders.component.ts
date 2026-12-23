import { Component, computed, input, output } from '@angular/core';
import { FACE_GROUPS, FaceControl, FaceGroup, controlValue } from '../models/face-controls';
import { SlotTransform } from '../models/vn-character';

export interface FaceChange {
  slot: string;
  transform: SlotTransform | null;
}

/** Sliders over the face layers. Holds no state: it shows `values` and reports changes. */
@Component({
  selector: 'hug-face-sliders',
  standalone: true,
  template: `
    @for (g of groups(); track g.slot) {
      <div class="group" role="group" [attr.aria-label]="g.title" [attr.data-testid]="idPrefix() + '-' + g.slot">
        @if (titled()) { <h4>{{ g.title }}</h4> }
        @for (c of g.controls; track c.key) {
          <label class="slider">
            <span class="name">{{ c.label }}</span>
            <span class="end">{{ c.low }}</span>
            <input type="range" [min]="c.min" [max]="c.max" [step]="c.step" [value]="value(g.slot, c)"
                   (input)="onSlider(g.slot, c, $event)"
                   [attr.data-testid]="idPrefix() + '-' + g.slot + '-' + c.key"
                   [attr.aria-label]="g.title + ' ' + c.label.toLowerCase() + ', ' + c.low + ' to ' + c.high" />
            <span class="end">{{ c.high }}</span>
          </label>
        }
        @if (values()[g.slot]) {
          <button type="button" class="ghost" [attr.data-testid]="idPrefix() + '-' + g.slot + '-reset'"
                  (click)="changed.emit({ slot: g.slot, transform: null })">Reset {{ g.title.toLowerCase() }}</button>
        }
      </div>
    }
  `,
  styleUrl: './face-sliders.component.scss',
})
export class FaceSlidersComponent {
  /** The slots to show; one with nothing in it has nothing to adjust. */
  readonly slots = input.required<readonly string[]>();
  readonly values = input.required<Record<string, SlotTransform>>();
  readonly idPrefix = input('cs-face');
  /** Off where the sliders already sit under their part's name. */
  readonly titled = input(true);
  readonly changed = output<FaceChange>();

  readonly groups = computed<FaceGroup[]>(() => FACE_GROUPS.filter(g => this.slots().includes(g.slot)));

  value(slot: string, c: FaceControl): number {
    return controlValue(this.values()[slot], c.key);
  }

  onSlider(slot: string, c: FaceControl, ev: Event): void {
    const now = this.values()[slot] ?? { dx: 0, dy: 0, scale: 1, rot: 0 };
    this.changed.emit({ slot, transform: { ...now, [c.key]: Number((ev.target as HTMLInputElement).value) } });
  }
}
