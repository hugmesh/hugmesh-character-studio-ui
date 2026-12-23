import { Component, computed, inject } from '@angular/core';
import { Life, PROPS, PROP_IDS, PropId, cleanLife } from '../rig/life';
import { AliveService } from '../services/alive.service';
import { CharacterStateService } from '../services/character-state.service';

type Toggle = 'hop' | 'hearts' | 'sparkles' | 'finish';

/** How the character carries itself: whether it moves, what floats around it, what it holds. */
@Component({
  selector: 'hug-moves-panel',
  standalone: true,
  templateUrl: './moves-panel.component.html',
  styleUrl: './moves-panel.component.scss',
})
export class MovesPanelComponent {
  private readonly state = inject(CharacterStateService);
  protected readonly alive = inject(AliveService);

  readonly life = computed<Life>(() => cleanLife(this.state.character()?.life));
  readonly toggles: readonly { id: Toggle; label: string }[] = [
    { id: 'hop', label: 'Happy hops' },
    { id: 'hearts', label: 'Floating hearts' },
    { id: 'sparkles', label: 'Sparkles' },
    { id: 'finish', label: 'Outline and shading' },
  ];
  readonly props = PROP_IDS.map(id => ({ id, label: PROPS[id].label }));

  onAlive(ev: Event): void {
    this.alive.set((ev.target as HTMLInputElement).checked);
  }

  onToggle(id: Toggle, ev: Event): void {
    this.state.setLife({ [id]: (ev.target as HTMLInputElement).checked });
  }

  hold(id: PropId | null): void {
    this.state.setLife({ holding: id });
  }
}
