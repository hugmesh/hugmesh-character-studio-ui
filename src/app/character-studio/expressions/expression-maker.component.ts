import { Component, computed, inject, input, signal } from '@angular/core';
import { FaceChange, FaceSlidersComponent } from '../face/face-sliders.component';
import { PartThumbComponent } from '../face/part-thumb.component';
import { EXPRESSION_SLOTS } from '../models/face-controls';
import { FaceLook, clampSlotTransform, isIdentityTransform } from '../models/vn-character';
import { PartManifest, SlotDef } from '../models/vn-manifest';
import { CharacterStateService } from '../services/character-state.service';
import {
  CustomExpression, ExpressionLibraryService, MAX_CUSTOM_EXPRESSIONS, MAX_EXPRESSION_NAME,
} from '../services/expression-library.service';

/**
 * Show one of the pack's named expressions, or make your own from one: pick
 * other eyes, brows and mouth, then move them. The preview follows every step;
 * the character's own face is never changed.
 */
@Component({
  selector: 'hug-expression-maker',
  standalone: true,
  imports: [FaceSlidersComponent, PartThumbComponent],
  templateUrl: './expression-maker.component.html',
  styleUrl: './expression-maker.component.scss',
})
export class ExpressionMakerComponent {
  readonly pack = input.required<PartManifest>();
  protected readonly state = inject(CharacterStateService);
  protected readonly library = inject(ExpressionLibraryService);

  readonly maxCustom = MAX_CUSTOM_EXPRESSIONS;
  readonly maxName = MAX_EXPRESSION_NAME;
  readonly faceSlots = EXPRESSION_SLOTS;

  /** The look being edited; null while the maker is closed. */
  readonly draft = signal<FaceLook | null>(null);
  readonly base = signal('neutral');
  readonly name = signal('');
  readonly editingId = signal<string | null>(null);
  readonly message = signal('');

  readonly partSlots = computed<SlotDef[]>(() => EXPRESSION_SLOTS
    .map(id => this.pack().slots.find(s => s.slot === id))
    .filter((s): s is SlotDef => s !== undefined));

  labelOf(id: string): string {
    return this.state.expressions().get(id)?.displayName ?? id.charAt(0).toUpperCase() + id.slice(1);
  }

  showNamed(id: string): void {
    this.close();
    this.state.setExpression(id);
  }

  showCustom(id: string): void {
    this.close();
    this.library.show(id);
  }

  startNew(): void {
    const shown = this.state.activeExpression();
    this.editingId.set(null);
    this.name.set('');
    this.message.set('');
    this.startFrom(shown || 'neutral');
  }

  edit(entry: CustomExpression): void {
    this.editingId.set(entry.id);
    this.name.set(entry.name);
    this.base.set(entry.base);
    this.message.set('');
    this.setDraft(this.library.lookOf(entry));
  }

  onBase(ev: Event): void {
    this.startFrom((ev.target as HTMLSelectElement).value);
  }

  private startFrom(id: string): void {
    this.base.set(id);
    this.setDraft({ slots: id === 'neutral' ? {} : { ...this.state.expressions().get(id)?.slots }, transforms: {} });
  }

  /** The part the draft shows in a slot: its own, or else the character's. */
  chosen(slot: string): string | null {
    return this.draft()?.slots[slot] ?? this.state.character()?.slots[slot] ?? null;
  }

  pick(slot: string, partId: string): void {
    const d = this.draft();
    if (d) {
      this.setDraft({ ...d, slots: { ...d.slots, [slot]: partId } });
    }
  }

  onMove({ slot, transform }: FaceChange): void {
    const d = this.draft();
    if (!d) {
      return;
    }
    const transforms = { ...d.transforms };
    const clean = clampSlotTransform(transform);
    if (isIdentityTransform(clean)) {
      delete transforms[slot];
    } else {
      transforms[slot] = clean;
    }
    this.setDraft({ ...d, transforms });
  }

  onName(ev: Event): void {
    this.name.set((ev.target as HTMLInputElement).value);
  }

  save(): void {
    const look = this.draft();
    const name = this.name().trim();
    if (!look) {
      return;
    }
    if (!name) {
      this.message.set('Give it a name first.');
      return;
    }
    if (!this.library.save(name, this.base(), look, this.editingId())) {
      this.message.set(`You can keep up to ${MAX_CUSTOM_EXPRESSIONS}. Delete one to make room.`);
      return;
    }
    this.close();
    this.message.set(this.library.storageFailed()
      ? `“${name}” works until you close this page. This browser refused to store it.`
      : `“${name}” saved in this browser. You can make a sticker of it now.`);
  }

  cancel(): void {
    this.showNamed(this.base());
  }

  remove(entry: CustomExpression): void {
    if (this.editingId() === entry.id) {
      this.cancel();
    }
    this.library.remove(entry.id);
    this.message.set(`“${entry.name}” deleted.`);
  }

  private close(): void {
    this.draft.set(null);
    this.editingId.set(null);
    this.message.set('');
  }

  private setDraft(look: FaceLook): void {
    this.draft.set(look);
    this.library.showDraft(look);
  }
}
