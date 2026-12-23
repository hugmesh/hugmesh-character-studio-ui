/**
 * What makes a composed character look finished and alive: an outline with soft
 * shading round every part, and movements that are CSS inside the SVG itself, so
 * the character moves wherever the file goes: in the studio, in a chat, or
 * opened on its own. The set is the one Mochi, the HugMesh dragon, has.
 *
 * Pure strings and no imports. {@link SvgRigService} puts the layers in; nothing
 * here depends on which pack drew them.
 */

/** Job props, each with the way it moves. The keys are saved with a character. */
export const PROPS = {
  orb: { label: 'Mesh orb', motion: 'pulse' },
  magnifier: { label: 'Magnifier', motion: 'sweep' },
  key: { label: 'Key', motion: 'turn' },
  book: { label: 'Book', motion: 'flip' },
  hammer: { label: 'Hammer', motion: 'tap' },
  shield: { label: 'Shield', motion: 'pulse' },
  rocket: { label: 'Rocket', motion: 'bounce' },
  plug: { label: 'Plug', motion: 'plug' },
  gamepad: { label: 'Gamepad', motion: 'wiggle' },
  message: { label: 'Message', motion: 'wiggle' },
} as const;
export type PropId = keyof typeof PROPS;
export const PROP_IDS = Object.keys(PROPS) as PropId[];

/** How a character carries itself. Saved with it. */
export interface Life {
  /** An outline and soft shading round every part. */
  finish: boolean;
  /** A happy hop every few seconds. */
  hop: boolean;
  hearts: boolean;
  sparkles: boolean;
  /** What it holds in its paws. */
  holding: PropId | null;
}
export const DEFAULT_LIFE: Readonly<Life> = { finish: true, hop: false, hearts: false, sparkles: false, holding: null };

/** A saved or suggested value made safe: unknown fields and props are dropped. */
export function cleanLife(raw: unknown): Life {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const holding = r['holding'];
  return {
    finish: r['finish'] !== false,
    hop: r['hop'] === true,
    hearts: r['hearts'] === true,
    sparkles: r['sparkles'] === true,
    holding: typeof holding === 'string' && (PROP_IDS as string[]).includes(holding) ? (holding as PropId) : null,
  };
}

/** Every movement repeats within this many seconds, so a recording of one round loops cleanly. */
export const LOOP_SECONDS = 3.2;

/** The clock of an animated picture. */
export interface Clock {
  /** Seconds since the character came alive; a redrawn picture carries on from here. */
  at: number;
  /** Hold still at that moment, for one frame of a recording. */
  frozen?: boolean;
  /** Move even on a device that asks for less motion, because the user switched it on. */
  insist?: boolean;
}

interface Box { x: number; y: number; w: number; h: number }

/** One drawn slot, ready to be stacked. */
export interface Layer {
  slot: string;
  markup: string;
  /** Where its art is, when it could be measured. */
  box: Box | null;
}

/** Slots that sit flat on another part, so an outline of their own would look like a sticker. */
const FLAT = new Set(['backdrop', 'markings', 'brows', 'eyes', 'mouth']);
const BODY = new Set(['body', 'markings', 'clothing']);
const HEAD = new Set(['head', 'ears', 'feature', 'brows', 'eyes', 'mouth', 'hair']);

/**
 * An outline in a darker shade of whatever it surrounds, light from the upper
 * left and shade at the lower right. `k` scales it with the pack's canvas.
 */
function finishFilter(k: number): string {
  const n = (v: number) => (v * k).toFixed(1);
  return (
    `<filter id="finish" x="-12%" y="-12%" width="124%" height="124%" color-interpolation-filters="sRGB">` +
    `<feMorphology in="SourceGraphic" operator="dilate" radius="${n(9)}" result="fat"/>` +
    `<feColorMatrix in="fat" values=".5 .04 .04 0 0 .02 .38 .04 0 0 .06 .06 .56 0 .04 0 0 0 1 0" result="dark"/>` +
    // The spread above has square corners; a hard-edged blur of the shape gives it round ones.
    `<feGaussianBlur in="SourceAlpha" stdDeviation="${n(5.2)}"/>` +
    `<feComponentTransfer result="round"><feFuncA type="linear" slope="14" intercept="-.56"/></feComponentTransfer>` +
    `<feComposite in="dark" operator="in" in2="round" result="line"/>` +
    `<feGaussianBlur in="SourceAlpha" stdDeviation="${n(26)}" result="soft"/>` +
    `<feOffset in="soft" dx="${n(-16)}" dy="${n(-30)}" result="up"/>` +
    `<feOffset in="soft" dx="${n(18)}" dy="${n(34)}" result="down"/>` +
    `<feFlood flood-color="#5b2f8f" flood-opacity=".25"/><feComposite operator="out" in2="up"/>` +
    `<feComposite operator="in" in2="SourceAlpha" result="shade"/>` +
    `<feFlood flood-color="#ffffff" flood-opacity=".42"/><feComposite operator="out" in2="down"/>` +
    `<feComposite operator="in" in2="SourceAlpha" result="light"/>` +
    `<feMerge><feMergeNode in="line"/><feMergeNode in="SourceGraphic"/><feMergeNode in="shade"/><feMergeNode in="light"/></feMerge>` +
    `</filter>`
  );
}

const KEYFRAMES =
  '@keyframes bob{50%{transform:translateY(-10px)}}' +
  '@keyframes breathe{50%{transform:scale(1.012,1.022)}}' +
  '@keyframes nod{0%,100%{transform:rotate(-.9deg)}50%{transform:rotate(.9deg)}}' +
  '@keyframes blink{0%,88%,97%,100%{transform:scaleY(1)}92%{transform:scaleY(.07)}}' +
  '@keyframes swish{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(5deg)}}' +
  '@keyframes flap-l{50%{transform:rotate(9deg)}}@keyframes flap-r{50%{transform:rotate(-9deg)}}' +
  '@keyframes ear-l{0%,70%,100%{transform:rotate(0)}78%{transform:rotate(-9deg)}87%{transform:rotate(3deg)}}' +
  '@keyframes ear-r{0%,70%,100%{transform:rotate(0)}78%{transform:rotate(9deg)}87%{transform:rotate(-3deg)}}' +
  '@keyframes hop{0%,58%,100%{transform:none}66%{transform:scale(1.05,.94)}78%{transform:translateY(var(--hop)) scale(.97,1.02)}90%{transform:scale(1.03,.96)}}' +
  '@keyframes float{0%{transform:translate(0,24px) scale(.6);opacity:0}25%{opacity:1}80%{opacity:.9}100%{transform:translate(16px,-92px) scale(1.1);opacity:0}}' +
  '@keyframes twinkle{0%,100%{transform:scale(.4) rotate(0);opacity:.2}50%{transform:scale(1) rotate(45deg);opacity:1}}' +
  '@keyframes pulse{0%,60%,100%{transform:scale(1)}25%{transform:scale(1.13)}}' +
  '@keyframes glow{0%,60%,100%{transform:scale(1)}20%{transform:scale(1.3)}}' +
  '@keyframes sweep{0%,100%{transform:rotate(-20deg)}50%{transform:rotate(20deg)}}' +
  '@keyframes turn{0%,15%{transform:rotate(0)}45%,60%{transform:rotate(180deg)}90%,100%{transform:rotate(360deg)}}' +
  '@keyframes flip{0%,45%,100%{transform:scaleX(1)}60%,85%{transform:scaleX(-1)}}' +
  '@keyframes tap{0%,30%,60%,100%{transform:rotate(0)}15%,45%{transform:rotate(-24deg)}}' +
  '@keyframes bounce{0%,60%,100%{transform:translateY(0)}30%{transform:translateY(-22px)}}' +
  '@keyframes plug{0%,100%{transform:translateX(14px)}40%,60%{transform:translateX(-10px)}}' +
  '@keyframes wiggle{0%,55%,100%{transform:rotate(0)}65%{transform:rotate(-13deg)}78%{transform:rotate(13deg)}90%{transform:rotate(-6deg)}}';

/** class → [movement, rounds per loop, share of a round to start ahead] */
const MOVES: Record<string, readonly [string, number, number]> = {
  hop: ['hop', 1, 0], bob: ['bob', 1, 0], breathe: ['breathe', 1, 0], nod: ['nod', 1, 0.2], blink: ['blink', 1, 0],
  tail: ['swish', 1, 0.1], 'wing-l': ['flap-l', 2, 0], 'wing-r': ['flap-r', 2, 0],
  'ear-l': ['ear-l', 1, 0], 'ear-r': ['ear-r', 1, 0.06],
  heart: ['float', 1, 0], 'heart-2': ['float', 1, 0.5],
  twinkle: ['twinkle', 1, 0], 'twinkle-2': ['twinkle', 1, 0.33], 'twinkle-3': ['twinkle', 1, 0.66],
  dot: ['glow', 1, 0], 'dot-2': ['glow', 1, 0.66], 'dot-3': ['glow', 1, 0.33],
};

function motionStyle(clock: Clock): string {
  const at = Number.isFinite(clock.at) ? Math.max(0, clock.at) % (LOOP_SECONDS * 1000) : 0;
  const rule = (cls: string, [name, rounds, ahead]: readonly [string, number, number]) => {
    const secs = LOOP_SECONDS / rounds;
    return `.${cls}{animation:${name} ${secs}s ease-in-out ${(-(at + ahead * secs)).toFixed(3)}s infinite` +
      `${clock.frozen ? ' paused' : ''}}`;
  };
  const moves = { ...MOVES };
  for (const id of PROP_IDS) {
    moves[`job-${PROPS[id].motion}`] = [PROPS[id].motion, 1, 0];
  }
  return (
    KEYFRAMES + Object.entries(moves).map(([cls, m]) => rule(cls, m)).join('') +
    // The ears a head is drawn with turn about the corner that meets the skull.
    '.ear-l,.ear-r{transform-box:fill-box}.ear-l{transform-origin:90% 100%}.ear-r{transform-origin:10% 100%}' +
    '.fx{transform-box:fill-box;transform-origin:50% 50%}' +
    // Someone who asked for less motion gets the same picture, holding still.
    (clock.frozen || clock.insist ? '' : '@media (prefers-reduced-motion:reduce){*{animation:none!important}.heart,.heart-2{opacity:.9}}')
  );
}

const HEART = 'M0 12C-34 -10 -26 -36 -10 -36C-3 -36 0 -30 0 -26C0 -30 3 -36 10 -36C26 -36 34 -10 0 12Z';
const SPARK = 'M0 -24C4 -4 4 -4 24 0C4 4 4 4 0 24C-4 4 -4 4 -24 0C-4 -4 -4 -4 0 -24Z';
const at = (x: number, y: number, s: number, inner: string) => `<g transform="translate(${x} ${y}) scale(${s})">${inner}</g>`;

function hearts(): string {
  return at(838, 210, 1.7, `<path class="fx heart" fill="#ff9ec4" d="${HEART}"/>`) +
    at(912, 330, 1.1, `<path class="fx heart-2" fill="#d0b4f5" d="${HEART}"/>`);
}

function sparkles(): string {
  const spots: [number, number, number, string, string][] = [
    [150, 190, 1.4, '#fcf434', ''], [900, 420, 1.2, '#ffffff', '-2'], [120, 700, 1.3, '#b388ff', '-3'],
    [70, 330, 0.8, '#ffc8dd', '-2'], [936, 800, 1, '#fcf434', '-3'], [212, 90, 0.7, '#ffffff', '-3'],
  ];
  return spots.map(([x, y, s, fill, delay]) =>
    at(x, y, s, `<path class="fx twinkle${delay}" fill="${fill}" stroke="#7d48b3" stroke-opacity=".35" stroke-width="2" d="${SPARK}"/>`)).join('');
}

/** Line drawings on a 24-unit square. */
const ICONS: Record<Exclude<PropId, 'orb'>, string> = {
  magnifier: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.8 12.2L20 3M16 7L19 10M13.5 9.5L15.5 11.5"/>',
  book: '<path d="M12 6.5V20M12 6.5Q9 4 3 4.5V17.5Q9 17 12 20Q15 17 21 17.5V4.5Q15 4 12 6.5"/>',
  hammer: '<path d="M13 9L4.5 17.5Q3 19 4.5 20.5Q6 22 7.5 20.5L16 12M11 6L16 3L22 9L19 13L16 12L12 8Z"/>',
  shield: '<path d="M12 2.5L20 5.5V11Q20 18 12 21.5Q4 18 4 11V5.5ZM8.5 11.5L11 14L15.5 9.5"/>',
  rocket: '<path d="M12 2.5Q17 6.5 17 12V16H7V12Q7 6.5 12 2.5ZM7 12L4 15V19L7 16M17 12L20 15V19L17 16M10 19V21M14 19V21"/><circle cx="12" cy="10" r="1.8"/>',
  plug: '<path d="M9 2.5V7M15 2.5V7M6 7H18V11Q18 16 12 16Q6 16 6 11ZM12 16V21.5"/>',
  gamepad: '<path d="M7 7H17Q21 7 21.5 13Q22 18.5 19.5 18.5Q18 18.5 16 15H8Q6 18.5 4.5 18.5Q2 18.5 2.5 13Q3 7 7 7ZM8 9.5V12.5M6.5 11H9.5M15.5 10H15.6M17.5 12H17.6"/>',
  message: '<path d="M4 4H20Q21.5 4 21.5 5.5V15.5Q21.5 17 20 17H9L4 21V17Q2.5 17 2.5 15.5V5.5Q2.5 4 4 4ZM8 10.5H8.1M12 10.5H12.1M16 10.5H16.1"/>',
};

function propArt(id: PropId): string {
  if (id === 'orb') {
    return `<circle r="86" fill="#171026" stroke="#fcf434" stroke-width="9"/>` +
      `<path d="M-32 -22L32 -22L0 32Z" fill="none" stroke="#d0b4f5" stroke-width="5" opacity=".55"/>` +
      `<circle class="fx dot" cx="-32" cy="-22" r="25" fill="#7c4dff"/>` +
      `<circle class="fx dot-2" cx="32" cy="-22" r="25" fill="#b388ff"/>` +
      `<circle class="fx dot-3" cy="32" r="25" fill="#fcf434"/>` +
      `<path d="M-50 -50Q-28 -72 0 -72" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".35"/>`;
  }
  return `<circle r="86" fill="#1c1530" stroke="#ffd700" stroke-width="9"/>` +
    `<g class="fx job-${PROPS[id].motion}"><g transform="scale(4.6) translate(-12 -12)" fill="none" stroke="#ffd700"` +
    ` stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${ICONS[id]}</g></g>`;
}

/** Both arms round what is being held. */
function held(id: PropId, body: Box | null, paws: string, filter: string): string {
  // On the chest, below the chin, whatever the shape of the body.
  const cy = body ? Math.min(body.y + body.h * 0.52, 700) : 670;
  const reach = Math.max(128, Math.min(170, (body?.w ?? 300) * 0.42));
  const arm = (s: 1 | -1) =>
    `<g transform="translate(512 ${cy.toFixed(1)}) scale(${s} 1)">` +
    `<path fill="${paws}" d="M${reach + 14} -104Q${reach + 38} -92 ${reach + 32} -48Q${reach + 14} 22 98 60Q66 70 58 40Q54 14 82 4Q${reach - 28} -22 ${reach - 22} -76Q${reach - 12} -112 ${reach + 14} -104Z"/></g>`;
  return `<g transform="translate(512 ${cy.toFixed(1)})">${propArt(id)}</g><g${filter}>${arm(-1)}${arm(1)}</g>`;
}

/** The two sides of a layer, each free to turn: wings and separate ears. */
function sides(cls: string, markup: string, pivot: [number, number], w: number, h: number): string {
  return ([-1, 1] as const).map(s => {
    const left = s < 0 ? -w : w / 2;
    const [dx, y] = pivot;
    return `<g class="${cls}-${s < 0 ? 'l' : 'r'}" style="transform-box:view-box;transform-origin:${(w / 2 + s * dx).toFixed(1)}px ${y.toFixed(1)}px">` +
      `<svg x="${left}" y="${-h}" width="${w * 1.5}" height="${h * 3}" viewBox="${left} ${-h} ${w * 1.5} ${h * 3}">${markup}</svg></g>`;
  }).join('');
}

const turnsAbout = (x: number, y: number) => ` style="transform-origin:${x.toFixed(1)}px ${y.toFixed(1)}px"`;

export interface StageOptions {
  canvas: { width: number; height: number };
  life: Life;
  /** The part of the canvas on show, which hearts and sparkles stay inside. */
  view: Box;
  /** Absent = a still picture. */
  clock?: Clock | null;
  /** The body's own colour, for the arms round what it holds. */
  paws: string;
}

/** Stack the layers (already in z-order) into one figure. Returns the styles it needs and the body. */
export function stage(layers: readonly Layer[], o: StageOptions): { css: string; markup: string } {
  const w = o.canvas.width, h = o.canvas.height, k = w / 1024;
  const moving = !!o.clock;
  const filter = o.life.finish ? ' filter="url(#finish)"' : '';
  const draw = (l: Layer) => (filter && !FLAT.has(l.slot) ? `<g${filter}>${l.markup}</g>` : l.markup);
  const body = layers.find(l => l.slot === 'body')?.box ?? null;

  const one = (l: Layer): string => {
    const art = draw(l);
    if (!moving || !l.box) {
      return art;
    }
    const mid = { x: l.box.x + l.box.w / 2, y: l.box.y + l.box.h / 2 };
    switch (l.slot) {
      case 'eyes':
        return `<g class="blink"${turnsAbout(mid.x, mid.y)}>${art}</g>`;
      case 'tail': {
        // It hangs from the hips: the point of its box nearest to them.
        const hip = body ? body.y + body.h * 0.68 : h * 0.68;
        const x = Math.max(l.box.x, Math.min(w / 2, l.box.x + l.box.w));
        return `<g class="tail"${turnsAbout(x, Math.max(l.box.y, Math.min(hip, l.box.y + l.box.h)))}>${art}</g>`;
      }
      case 'wings':
        return sides('wing', art, [w * 0.06, l.box.y + l.box.h * 0.6], w, h);
      case 'ears':
        return sides('ear', art, [w * 0.11, l.box.y + l.box.h * 0.95], w, h);
      default:
        return art;
    }
  };

  const behind = layers.filter(l => l.slot === 'backdrop').map(one).join('');
  const rest = layers.filter(l => l.slot !== 'backdrop');
  // The slots that move together are neighbours in every pack; the rest keep their place around them.
  const headAt = rest.findIndex(l => HEAD.has(l.slot));
  // A marking belongs to whatever it is drawn on.
  const onHead = (l: Layer, i: number) => HEAD.has(l.slot) || (l.slot === 'markings' && headAt >= 0 && i > headAt);
  const onBody = (l: Layer, i: number) => BODY.has(l.slot) && !onHead(l, i);
  const bodyAt = rest.findIndex(onBody);
  const group = (pick: (l: Layer, i: number) => boolean) => rest.filter(pick).map(one).join('');
  const out: string[] = [];
  const holding = o.life.holding ? held(o.life.holding, body, o.paws, filter) : '';
  rest.forEach((l, i) => {
    if (i === bodyAt) {
      const feet = body ? body.y + body.h : h * 0.86;
      out.push(`<g class="breathe"${turnsAbout(w / 2, feet)}>${group(onBody)}${holding}</g>`);
    }
    if (i === headAt) {
      out.push(`<g class="nod"${turnsAbout(w / 2, h * 0.5)}>${group(onHead)}</g>`);
    }
    if (!onBody(l, i) && !onHead(l, i)) {
      out.push(one(l));
    }
  });
  // It hops as high as the picture has room for: long ears must not leave it.
  const top = Math.min(...rest.map(l => l.box?.y ?? h));
  const hop = Math.max(16, Math.min(52, (top - w * 0.02) * 0.9));
  const feet = ` style="--hop:${(-hop).toFixed(1)}px;transform-origin:${(w / 2).toFixed(1)}px ${(h * 0.9).toFixed(1)}px"`;
  const fx = (o.life.sparkles ? sparkles() : '') + (o.life.hearts ? hearts() : '');
  return {
    css: moving ? motionStyle(o.clock!) : '',
    markup: (o.life.finish ? `<defs>${finishFilter(k)}</defs>` : '') + behind +
      `<g${o.life.hop ? ` class="hop"${feet}` : ''}><g class="bob">${out.join('')}</g></g>` +
      (fx && `<g transform="translate(${o.view.x.toFixed(1)} ${o.view.y.toFixed(1)}) scale(${(o.view.w / 1024).toFixed(4)})">${fx}</g>`),
  };
}
