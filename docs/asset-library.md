# Asset and animation libraries

`packages/asset-library` — implemented (Milestone 3).

## Concepts and packs

The central design decision separates **what an icon means** from **how it is
drawn**:

```
ICON_CATALOG    22 semantic concepts — "warning", "money", "time", …
ICON_PACKS      each pack draws every concept in its own style
```

A timeline event stores a concept ID (`assetId: "warning"`), never artwork.
The active pack decides what that looks like. Two consequences follow:

- **Switching pack restyles an entire video** without editing a single event.
- **A user can override one icon** — its concept, its pack, or its colour —
  without affecting anything else.

### Packs

| Pack | Look | Colourable |
|---|---|---|
| `outline` | Hand-tuned stroke icons, built in | yes |
| `lucide` | Icons from `lucide-react` (already a dependency) | yes |
| `emoji` | Unicode glyphs — nothing to load, nothing to license | no |

`outline` is the **reference pack** and must cover every concept; a test
enforces that. Any pack may omit a concept, and `resolveIcon` falls back to
`outline`.

Emoji are marked not colourable because they carry their own palette — tinting
them does nothing, so the renderer skips it.

> A fourth `solid` pack was built and removed before shipping. Filled
> silhouettes drawn from simple path data collapsed six distinct concepts
> (money, time, correct, wrong, goal, question) into the same featureless disc.
> A pack whose icons don't distinguish meaning is worse than not offering it.
> Reinstating it needs real artwork with evenodd cut-outs.

### Adding a pack

Add an entry to `ICON_PACKS` in `packs.ts` and extend `IconPackId`. Nothing else
in the renderer changes — `IconGlyph.tsx` is the only component that knows packs
exist.

### Adding a concept

Add to `ICON_CATALOG` with `tags` and `categories`, then add artwork to every
pack (or rely on the `outline` fallback). Tags drive selection, so include
inflections and Arabic equivalents — both are matched.

## Colour

Overlay events reference a palette **role**, not a hex value:

```
1. event.color      explicit — a user's one-off decision
2. event.colorRole  primary | secondary | accent | neutral
3. palette.accent   fallback
```

`resolveColor` in `packages/timeline-schema/src/colors.ts` is the single place
this precedence lives. Recolouring a whole video is one palette edit;
`readableTextColor` keeps text legible inside palette-coloured pills whatever
the user picks.

## Selection

`selectIcon` scores every concept against the analysis and returns the best, or
**nothing**:

| Signal | Weight |
|---|---|
| Exact keyword → tag match | 5 |
| Partial match (≥4 chars) | 2 |
| Primary category match | 4 |
| Secondary category match | 2 |
| Concept already used | −3 |

Below a threshold of 4, it returns `undefined`. That is a normal, frequent
result: an icon that doesn't match the sentence is worse than no icon (§11.8).

Selection is deterministic and returns a `reason` string, which the review UI
shows to explain the choice.

## Animation presets

23 presets in `animations.ts`, each declaring supported event types, a duration
window, and an intensity range. Each is implemented **once** in
`src/remotion/timeline/animations.ts`.

The AI chooses preset, duration and intensity. It never generates animation
code.

`family` groups presets by gesture (`enter`, `emphasis`, `draw`, `value`,
`idle`) so repetition checks catch two different slide directions as the same
move.

## Registries

`registry.ts` implements the validator's `AssetRegistry` and
`AnimationRegistry`. Wiring these into `timeline-service.ts` is what turns "the
AI may only use registered IDs" from an interface into an enforced rule.

`PERMISSIVE_*` registries exist for tests only. Wiring one into production
silently disables the guarantee.

## Versioning

Removing a concept breaks every stored timeline referencing it. Deprecate and
keep resolving the old ID, or add a schema migration that rewrites it.
