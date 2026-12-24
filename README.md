# hugmesh-character-studio-ui

A browser-based, layered-2D avatar creator for the HugMesh platform. Pick a
species and class, move and shape the eyes, brows and mouth, recolor each
region, make your own expressions and a sheet of stickers, draw extra flair by
hand, and export a finished avatar. Think Picrew or a Gaia Online dress-up
doll, but self-hosted. The composition runs entirely client-side (SVG-DOM), so
previewing a look needs no server round trip.

It ships as a native-federation **remote** (`character-studio`) that the
[`hugmesh-host-shell`](https://github.com/hugmesh/hugmesh-host-shell)
mounts at `/character-studio`. This is the platform's avatar-authoring
surface: the Matrix/Akkoma chat clients and the forum both consume the
characters it produces, via the
[`hugmesh-user-bff-api`](https://github.com/hugmesh/hugmesh-user-bff-api)
`/bff/user/**` avatar route, keyed to the signed-in user's Casdoor subject. The
client also calls character-definition and AI-suggest routes. That BFF does
not serve them yet (see [Known limitations](#known-limitations)).

## Quick start

```bash
npm ci                            # install (Angular 22 + native-federation; npm only, no other lockfiles)
npm start                         # standalone dev server, http://localhost:4209
npm run build:character-studio    # production federation build -> dist/character-studio (+ remoteEntry.json)
```

## How it fits into the platform

This repo is a native-federation **remote only**. It has no host shell and no
backend of its own: it calls `hugmeshRemote(...)` and never `hugmeshHost(...)`
(see `federation.config.js`).

- [`hugmesh-host-shell`](https://github.com/hugmesh/hugmesh-host-shell)
  loads this remote's exposed `./routes` module and mounts it at
  `/character-studio` (federation surface: `./routes` →
  `CHARACTER_STUDIO_ROUTES`, declared in `federation.config.js`).
- Anything that needs a backend goes through the `/bff/user/**` surface
  (`CharacterBffService`, `CharacterAiService`). The shared HttpOnly `bff_`
  session cookie authenticates each call; the browser holds no bearer token.
  [`hugmesh-user-bff-api`](https://github.com/hugmesh/hugmesh-user-bff-api)
  serves only part of that surface. `POST /bff/user/profile/avatar` exists.
  `PUT /bff/user/vn-character`, `GET /bff/user/vn-character/active` and
  `POST /bff/user/vn-character/suggest` do not: no service on `main` maps them.
- `federation-base.js` has the same code as the copy in
  [`hugmesh-games`](https://github.com/hugmesh/hugmesh-games)
  (`frontend/federation-base.js`) and the other HugMesh native-federation
  remotes. Only the header comments differ. The match keeps the
  shared-dependency/skip-list contract from drifting between the host shell
  and any remote.
- This remote has no role gates. It is a self-service tool, the same for
  every signed-in user, so the role×feature test matrices used elsewhere on
  the platform do not apply (see `e2e/features/avatar.feature`).

## Architecture

```mermaid
flowchart TB
    Host["hugmesh-host-shell<br/>loadRemoteModule('character-studio', './routes')"]
    Routes["CHARACTER_STUDIO_ROUTES<br/>character-studio.routes.ts"]
    Studio["CharacterStudioComponent"]
    Assets["AssetManifestService<br/>fetch manifest.json + pack.json"]
    State["CharacterStateService<br/>live VnCharacter signal"]
    Canvas["StudioCanvasComponent"]
    SvgRig["SvgRigService.compose<br/>SVG-DOM, CSS custom-property recolor"]
    Preview["live preview img, data: URL"]
    PartPicker["PartPickerComponent"]
    Palette["PaletteComponent"]
    ExprMaker["ExpressionMakerComponent<br/>ExpressionLibraryService, this browser"]
    Stickers["StickerMakerComponent"]
    Shot["CharacterShotService<br/>framing + face note in the PNG"]
    StickerRoute["POST /bff/user/character/stickers"]
    LocalCopy["LocalCopyService<br/>this browser, per account"]
    LipSync["LipSyncPanelComponent<br/>mic or hand-picked frame -> viseme"]
    RigPanel["RigPanelComponent<br/>per-layer offset, scale, tilt"]
    Draw["DrawComponent<br/>perfect-freehand + sanitizeSvgClient"]
    AiAssist["AiAssistComponent"]
    CharacterAi["CharacterAiService.suggest"]
    BffSuggest["POST /bff/user/vn-character/suggest<br/>not served by user-bff today"]
    LocalHeuristic["local keyword heuristic, fallback"]
    ExportPanel["ExportPanelComponent"]
    CharacterBff["CharacterBffService"]
    Moderation["Avatar gate<br/>validate (5 MB cap, raster sniff) -> moderate -> store"]
    PixiRig["PixiRigService: the same layers as GPU sprites, for live views; the preview does not mount it"]

    Host -->|mounts at /character-studio| Routes
    Routes --> Studio
    Studio --> Assets
    Assets --> State
    State --> Canvas
    Canvas --> SvgRig
    SvgRig --> Preview

    PartPicker --> State
    Palette --> State
    ExprMaker --> State
    State --> LocalCopy
    RigPanel --> State
    LipSync --> Canvas
    Draw --> State

    AiAssist --> CharacterAi
    CharacterAi -->|suggestion endpoint| BffSuggest
    CharacterAi -.unavailable, falls back to.-> LocalHeuristic
    CharacterAi --> State

    ExportPanel --> Shot
    Stickers --> Shot
    Shot --> SvgRig
    Stickers --> StickerRoute
    ExportPanel --> CharacterBff
    CharacterBff -->|POST /bff/user/profile/avatar| Moderation
    Moderation -->|422 if blocked, else avatarUrl| CharacterBff

    PixiRig -.draws each layer with.-> SvgRig
```

The flow: the asset library loads a pack (`AssetManifestService`).
`CharacterStateService` holds the live character and drives a **live SVG-DOM
preview** (`StudioCanvasComponent` + `SvgRigService`). Each region recolors
on its own through CSS custom properties; PixiJS is not involved. The preview
stays in view next to seven tabs:

- **Face**: a picture of every head, eye, brow, mouth, hair and ear part, with
  sliders under each feature for its size, openness, spacing, slant and position;
- **Body & outfit**: the other parts, and the body type blend;
- **Colours**: one swatch per region of the parts on show;
- **Expressions**: the pack's ten presets, a maker for your own, and "Talk",
  where the microphone or a hand-picked frame drives the mouth;
- **Moves**: hops, hearts, sparkles, the outline and shading, and something to
  hold (the mesh orb, or a job's prop that moves the way the job does);
- **Stickers**: one transparent picture per expression, your own included, as
  face, head and shoulders, or whole body, still or moving, with optional
  captions; download
  them (one by one or as a zip) or save them to your account;
- **More**: "describe your character" (a suggestion endpoint, with a local
  keyword heuristic when that is unavailable), the freehand draw tool, and
  offset, size and tilt for every layer.

Under the preview, the export buttons render the character to PNG and upload it
through the BFF's moderated avatar endpoint (a validation and moderation gate
before storage; a blocked image comes back as HTTP 422).

Every character is **alive**: it breathes, blinks, and moves its ears, wings and
tail, whichever pack it comes from and also when parts were drawn by hand.
`rig/life.ts` writes the movement as CSS inside the composed SVG, so nothing
runs per frame, and the picture keeps moving wherever the file goes. "Download
moving SVG" saves that file; "Download moving PNG" and moving stickers record
one 3.2 s loop as an animated PNG (`util/apng.ts`). Someone whose device asks
for less motion gets a still preview until they switch it on.

Every still picture carries a **face note**: a `hug-face` text chunk in the PNG that
says where the mouth and eyes are (`util/face-map.ts`). The Matrix UI and the
games read it to move the mouth of a flat picture while its owner speaks. The
file has twins in those repos; change them together.

`PixiRigService` (`src/app/character-studio/services/pixi-rig.service.ts`)
shows the same character as PixiJS sprites, one per slot. A new expression
(`setExpression`) or mouth frame (`setViseme`) swaps only the textures it
touches, which suits a live view that changes many times a second. The studio's
own preview uses the SVG.

## Asset packs

Four packs ship in `src/assets/vn/packs/`. `src/assets/vn/manifest.json` lists
all four as enabled, and the counts below match the part files on disk:

| Pack | Slots | Part SVGs | Notes |
|---|---|---|---|
| `base-anthro-v1` | 5 | 26 | Original generic-anthro content, not SRD-derived. |
| `srd-taxonomy-v1` | 11 | 180 | "SRD Chibi — All Species": full D&D SRD 5.1 (CC-BY-4.0) catalog coverage in original chibi/kemono art (92 species heads, 10 expression presets, 5-step viseme mouths, 12 class outfit sets, token backdrops) — see [`docs/CATALOG-DND-SRD.md`](docs/CATALOG-DND-SRD.md), [`docs/ART-STYLE-CHIBI.md`](docs/ART-STYLE-CHIBI.md) and [`ATTRIBUTION.txt`](ATTRIBUTION.txt). The art is original; only the naming/category taxonomy is SRD-sourced. |
| `menagerie-v1` | 12 | 202 | An "all creatures" pack: 54 heads including dragons, kobolds, dinosaurs, insects, amphibians, slimes, and robots, plus universal hybrid overlays (goo/metallic/stone/crystal). |
| `anime-v1` | 12 | 64 | A kemonomimi/anime pack (catgirl-style ears/tails, nine-tailed kitsune, etc). |

All four ship the ten expressions the platform files stickers under. A pack may
name a `starter`, the character a new user begins with.

All four share one geometry canon and one chibi style (guide:
[`docs/ART-STYLE-CHIBI.md`](docs/ART-STYLE-CHIBI.md)), with the same numeric
face proportions as the platform's companion 3D avatar project, so a character's
2D token and its 3D model match.

## Build & test

- `npm ci` — install (Angular 22 / native-federation; npm only).
- `npm run build:character-studio` — production federation build.
- `npm run build:talking-figure` — after the build: `talking-figure.js`, one plain script that lets another
  page draw the signed-in user's 2D character, breathing and talking (`src/talking-figure/`). Go live uses it.
- `npm start` — standalone dev server on `:4209`.
- `npm test` — Karma/Jasmine unit tests (`ng test character-studio --watch=false
  --browsers=ChromeHeadlessCI`); 150 specs in 22 spec files, covering the
  services, panels (pack picker, part picker, export, lip-sync, rig, stickers), the
  compositor and the randomizer.
- `npm run validate:assets` / `npm run compose:sweep` — asset-library CI
  gates (see below).
- `e2e/` — a separate Playwright + playwright-bdd (Gherkin) package
  (`cd e2e && npm ci && npm run bdd:gen && npm test`). The pure-UI scenarios
  (part picker, face sliders, palette, draw/undo/clear, export→download,
  expressions, stickers, the copy kept in the browser, canvas render, responsive layout, credits/attribution, combination
  coverage) run fully offline against `ng serve character-studio`, with no
  backend and no mocks. Eighteen `.feature` files ship. Five touch the
  off-stack `character-bff`/`character-ai` ("set as avatar" and its cross-user
  isolation, the edge-AI suggest seam and its fallback). Their `@cluster`
  scenarios are skipped unless `E2E_LIVE=1`.

### Asset-library CI gates

- `npm run validate:assets` schema-validates every pack. It confirms that every
  part SVG a manifest names exists, and that each `tintRegion.svgClass` appears
  in its part SVG (so recolor will bind). It also enforces the asset caps: part
  SVG ≤ 8192 bytes, ≤ 100 parts/slot, ≤ 24 slots/pack, part id ≤ 64 chars,
  displayName ≤ 48 chars, ≤ 6 tintRegions/part, ≤ 16 expressions/pack. A pack with expressions must ship all ten, and its
  `starter` must name real parts.
- `npm run compose:sweep` (run right after `validate:assets`) re-composes, in
  node and for every enabled pack: every part in every slot; a seeded
  300-character random sweep (half hybrid cross-archetype); every expression
  preset × every eyes/brows/mouth part; and first/last/none boundary combos.
  Each composition must be well-formed SVG with sane canvas bounds. This is
  the exhaustive "every combination" check that the browser e2e cannot afford
  (see `tools/compose-sweep.mjs`).
- `tools/render-proof-sheet.mjs` renders flattened, literal-color proof sheets
  for a pack's heads. Use it to eyeball a whole species roster outside the browser.

## Container image

nginx-unprivileged serves the production build as a static bundle:

```bash
docker build -t hugmesh-character-studio-ui .
docker run -p 8080:8080 hugmesh-character-studio-ui
```

The `Dockerfile` builds with `node:24-alpine` and serves from
`nginxinc/nginx-unprivileged:1.27-alpine` on port 8080. `nginx.conf` caches
hashed bundle files for a year but always revalidates `remoteEntry.json`, the
manifest the host shell fetches to resolve this remote's exposed modules. The
image matters only when the optional `character-studio` mesh feature is on in
a HugMesh deployment.

### Versions and publishing

The version lives in `package.json` (and the root entries of
`package-lock.json`, which must match). It is a beta, `0.2.0-beta.1`: built and
tested, not yet proven live. Fixes during the beta raise the last number
(`-beta.2`, `-beta.3`, ...).

The publish workflow (`.github/workflows/release.yml`) pushes to
`ghcr.io/hugmesh/hugmesh-character-studio-ui`:

| Trigger | Image tags | GitHub Release |
|---|---|---|
| push to `main` (or a manual run on `main`) | `main`, `sha-<12 hex>` | none |
| push of tag `v<version>` (or a manual run on that tag) | `<version>`, `beta`, `sha-<12 hex>` | prerelease, never marked latest |

The workflow refuses a tag that does not match `package.json`, a tag on a
commit that is not on `main`, any other branch, and a version that is already
published. It never pushes `latest`. Jobs run on the runner named by the
`RUNS_ON_PUBLISH` Actions variable (a JSON array such as
`["self-hosted","Linux","X64"]`) for pushes and manual runs on `main` or a
`v*` tag, and on hosted `ubuntu-latest` otherwise or when the variable is
unset. The workflow has no pull-request trigger.

To cut a beta: raise the version in `package.json` and `package-lock.json`,
merge to `main`, then push an annotated tag on that commit
(`git tag -a v0.2.0-beta.1 -m v0.2.0-beta.1 && git push origin v0.2.0-beta.1`).

## Documentation

- [`docs/CATALOG-DND-SRD.md`](docs/CATALOG-DND-SRD.md) — the SRD 5.1
  (CC-BY-4.0) design-label catalog: which class, race and monster names are safe
  to ship as parts, the closed Product Identity exclusion list, and how a catalog
  entry becomes a `pack.json` part.
- [`docs/ART-STYLE-CHIBI.md`](docs/ART-STYLE-CHIBI.md) — the house style guide
  for real (non-placeholder) part art: proportions, color and region
  conventions, the SVG part template, and the parity contract with the
  platform's 3D avatar pipeline.
- [`ATTRIBUTION.txt`](ATTRIBUTION.txt) — the verbatim SRD 5.1 attribution
  string every SRD-sourced pack must carry.

## Status

### Implemented

- The native-federation remote, exposing `./routes` at `/character-studio`.
- Asset library loading (`AssetManifestService`) across the four enabled
  packs (see the table above).
- A live SVG-DOM compositor (`SvgRigService`) with independent per-region CSS
  custom-property recolor; a part picker; a palette; a freehand draw tool
  (client-sanitized via DOMPurify); a seedable "surprise me" randomizer; a pack
  picker; and a hybrid-mode toggle in the part picker (bypasses
  `compatibleHeads`).
- Pictures of every part in the picker, and face sliders
  (`face/face-sliders.component.ts`) for the eyes, brows and mouth. A part turns
  and grows about the middle of its own art, and a pair of eyes or brows can
  move apart or tilt as mirror images.
- Expressions (`expressions/`). "Neutral" is the face the user chose; the others
  swap the eyes, brows and mouth without changing the character. All four packs
  ship 10 presets. Users can make up to 24 of their own per pack; they are kept in the
  browser (`ExpressionLibraryService`).
- A sticker maker (`stickers/`), with upload to
  `POST /bff/user/character/stickers`.
- A "Talk" panel: the mouth cycles closed / half / open, driven by the
  microphone (only on an explicit user action) or a hand-picked frame
  (`lipsync/`, `MicOpennessService`). No shipped pack declares its own talking
  frames (no part in a `pack.json` sets the `viseme` / `visemeOf` fields), so a transform opens
  the chosen mouth about its measured bounds.
- A "Fine-tune every layer" panel: per-layer offset, size and tilt (`VnCharacter.slotTransforms`,
  clamped), and a "Fit the face" button that centres each feature on the head.
- A "Body type blend" control in the part picker: a crossfade between two
  parts of the body slot (`VnCharacter.slotBlend`). It blends opacity; it does
  not morph geometry.
- An AI-assist "describe your character" panel. It calls a suggestion endpoint
  (`POST /bff/user/vn-character/suggest`) and falls back to a local keyword
  heuristic when that endpoint is unavailable. No service on `main`
  answers that route, so the local heuristic is the only path today.
- PNG export, and a moderated avatar upload (`POST /bff/user/profile/avatar`,
  button "Set as my mesh avatar"). A blocked image comes back as HTTP 422.
- "Use everywhere": applies the same 512 px PNG to this mesh's profile, to
  Matrix, and to Mastodon/Akkoma (through the `/bff/user/matrix` and
  `/bff/user/mastodon` proxies). Each platform reports on its own. A platform
  the account has no role for shows as skipped, not failed. Wiki, tube and
  Owncast are left out: they have no per-user avatar.
- A "Go live as an avatar" link to the Owncast remote's avatar cam.
- Character persistence, client side (issue #1). The studio opens on the pack
  default, then `CharacterBffService.loadActive` restores the saved
  `vn-character` definition over it, reopening the pack it belongs to. Rendering
  never waits on the user-bff: no save, an unreachable bff, *or one that
  stalls* (the GET is capped by `BFF_LOAD_TIMEOUT_MS`, 10 s) leaves you editing
  the pack default, not stuck on "Loading character assets…". Edits made while
  a slow restore is in flight win over it. Each edit autosaves after a debounce
  (`CharacterBffService.saveDefinition`); a pending save flushes on navigation
  away. An aria-live indicator (`cs-autosave`) reports "Saved.", "Saved in this browser only." when the
  server does not take it (`LocalCopyService` keeps one copy per account and
  restores it on the next visit), or a failure when neither works. The studio saves exactly ONE character, so browsing
  another pack (the only way to *look* at another art set) must not destroy
  it. While the open pack is not the one holding the save, autosave is
  suspended and a header notice says so. Switching back restores the character
  you left. Moving the save to the browsed pack takes an explicit "Keep this
  one instead".
- A Playwright-bdd e2e harness (19 `.feature` files, offline-first, with
  `@cluster`-tagged scenarios for cases that need a live backend), a
  Karma/Jasmine unit suite (176 specs, `npm test`), and two
  asset-integrity CLI gates (`validate:assets`, `compose:sweep`).

### Known limitations
- **The character-definition and AI-suggest routes have no server.** The
  client calls `PUT /bff/user/vn-character`, `GET /bff/user/vn-character/active`
  and `POST /bff/user/vn-character/suggest`. On `main`, the
  character and avatar routes of `hugmesh-user-bff-api` are
  `/bff/user/character/{avatar,parts,stickers}` and `/bff/user/profile/avatar`. Until a service maps those routes, a
  character lives in the browser it was made in, and the studio says "Saved in
  this browser only."
- **A moving sticker has no face note**, because its mouth is somewhere else in
  every frame. In a scene its owner's speech does not move the mouth; save a
  still sticker for that.
- The studio shows a "Credits & attribution" section whenever the active
  pack carries an `attribution` string (`character-studio.component.html`,
  `data-testid` `cs-credits`). That covers all three required attribution
  surfaces: `pack.json`, `ATTRIBUTION.txt`, and the app.
- User-drawn parts (the freehand tool) are client-sanitized and live only in
  the session. The studio does not call the BFF's `/bff/user/character/parts`
  route, so a drawn part is not saved. `svg-sanitize.client.ts` is documented
  as preview-only, not the security boundary.

## Contributing

Issues and pull requests are welcome. Pointers for this repo:

- Run `npm run validate:assets` and `npm run compose:sweep` before you open a
  PR that touches `src/assets/vn/`. They are hard CI gates, and they catch
  most asset-shape mistakes before CI does.
- Follow [`docs/ART-STYLE-CHIBI.md`](docs/ART-STYLE-CHIBI.md) for new part art.
- New SRD-labeled parts (D&D race, class and monster names) must follow the
  scope and exclusion rules in [`docs/CATALOG-DND-SRD.md`](docs/CATALOG-DND-SRD.md)
  and carry the attribution in [`ATTRIBUTION.txt`](ATTRIBUTION.txt).
- `npm test` and the e2e suite (`cd e2e && npm ci && npm run bdd:gen && npm test`)
  should pass before you submit.

The other repositories under the [hugmesh](https://github.com/hugmesh) GitHub
organization hold the rest of the platform, including the host shell and the
backend-for-frontend services this remote talks to.

## License

MIT — see [LICENSE](LICENSE).
