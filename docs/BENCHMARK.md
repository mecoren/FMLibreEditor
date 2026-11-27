# Benchmark and optimisation plan

What the editors and scouts around Football Manager do, where FMLibreEditor stands against them, and
which gap this repository closes next. Written on 2026-11-26 against the products' public feature
pages and this repository at `be3852c`.

The analysis is deliberately about **capability and interaction**, not about copying another
product's design. FMLibreEditor's own constraints stay: memory only, guarded writes, no code
patching, data-driven build profiles, and an interface that reads like FM.

## The reference products

| Product | Licence / model | Architecture | Interaction model |
|---|---|---|---|
| **FMRTE 27** | Closed source; scouting free, saving edits by subscription or a one-off licence | Separate process beside FM; loads the active save on demand | Desktop workbench: Quick search in plain words, Advanced Search, profiles with editable fields, Team Selection and Clone Center, presets, AI assistant (optional, bring your own key) |
| **FM Live Editor 27 (FMLE)** | Closed source; scouting and editing testable, saving needs a licence | Separate process; bills itself as the fastest and lightest editor, with a very small memory footprint and a fast save load | Desktop workbench tuned for one-off fixes: live-filtered search, red/green pending-and-applied field marks, Edit History, bulk edit, Clone Player, player templates, instant team actions |
| **Genie Scout** | Closed source; the long-standing dedicated scout | Reads the save/game data and builds its own database view | Analyst workbench: deep attribute and hidden-field filters, position/role ratings, shortlists, comparisons, exports; not an editor |
| **fm-editor (barak14)** | GPL-3.0 open source | Rust, separate process, `process_vm_readv`/`process_vm_writev`; build fingerprints from the game module; read-only gate when a layout does not check out; optional Linux/Proton path and a debug MCP server | Open-source editor: lists, filters, profiles, comparison, one-step undo; narrower than FMRTE/FMLE |
| **FM27€0** | Free community editor (SortItOutSI) | Separate process | Small, focused editing tool; its comment threads are a useful list of what free-editor users ask for |
| **FMLibreEditor** | GPL-3.0 open source | Rust core + Tauri/React; reads the game plugin's heap, writes only after five checks, build profiles and health checks, read-only on unknown builds | FM-flavoured workbench: list → profile → edit/apply, Changes history with undo, squad tabs with team actions, Scouting assistant, My club page |

### What each is best at

- **FMRTE** is the broadest editor. Its 27 release adds season stat tiles, percentile radars,
  A–F report cards and league/position rankings; natural-language Quick search that turns a
  sentence into visible filters; a formation-aware Team Selection; transfers with instalments,
  add-ons and sell-on clauses; work permits, promises and competition limits; reusable mass-edit
  presets; three-column sorting with saved layouts; and an optional AI assistant. It runs on
  Windows, macOS, Linux and Steam Deck.
- **FMLE** is the fastest to operate. Its differentiators are operational: a tiny footprint,
  one-second launch, Smart Edit History with pending and applied states, bulk edit, Clone Player,
  player templates, many instant team actions, and editing of human managers, nations,
  competitions, awards and officials that most editors leave alone.
- **Genie Scout** is the analyst's tool. It is not an editor; it wins on how many ways it can
  slice the database, how it rates players for roles, and how it keeps and exports shortlists.
- **fm-editor** proves the open-source architecture FMLibreEditor shares: Rust, profiles,
  guarded reads, an explicit read-only gate. Its build bring-up flow and MCP debug tools are
  worth watching, and its Linux/Proton support is a reach advantage.
- **FM27€0** keeps the bar for a free editor low: quick fixes, no ceremony, and an issue list that
  says what people miss.

## Capability comparison

● first-class  ◐ partial / read-only  ○ absent

| Capability | FMRTE | FMLE | Genie Scout | fm-editor | FMLibreEditor |
|---|---|---|---|---|---|
| Live attribute / CA / PA / contract editing | ● | ● | ○ | ● | ● |
| Staff, club, stadium and finance editing | ● | ● | ○ | ● | ● |
| Team actions (heal, inspire, refresh, bans, cohesion, tactics) | ● | ● | ○ | ○ | ● |
| Transfers, swaps, releases, free agents, staff moves | ● | ● | ○ | ◐ | ● |
| Future-dated transfers arranged by the game | ● | ● | ○ | ○ | ● (Windows, Apple silicon) |
| Undo and per-career change history | ● | ● | ○ | ◐ | ● |
| Guarded writes / read-only fallback on unknown builds | ◐ | ◐ | n/a | ● | ● (health checks, per-field locks) |
| Deep search and filters | ● | ● | ● | ◐ | ● |
| Saved filters and layouts | ● | ◐ | ● | ○ | ● (saved filters, column sort) |
| Scouting recommendations and squad-depth analysis | ◐ | ○ | ● | ○ | ● |
| Player comparison | ● | ○ | ● | ● | ● (up to four) |
| Shortlists / favorites with notes | ● | ◐ | ● | ○ | ◐ (favorites only) |
| Development history of a player | ◐ (stats and rankings) | ○ | ◐ (current ratings) | ○ | ● (Development tab) |
| **Development across the whole career** | ○ | ○ | ○ | ○ | **○ → ● (this change)** |
| Staff development over time | ○ | ○ | ○ | ○ | ● (Development tab, and the Staff board across the whole game) |
| Natural-language search / AI assistance | ● | ○ | ○ | ○ | ○ |
| Human-manager, nation, competition and award editing | ● | ● | ○ | ◐ | ◐ (national reputation; squad rules and prize money) |
| Work permits, promises, appearance | ● | ● | ◐ | ○ | ◐ (no-work-permit relation only; appearance not read) |
| Edit packages / cross-save presets | ● | ● (Clone, templates) | ○ | ○ | ◐ (templates fill inputs; no cross-save package) |
| Linux / Steam Deck | ● | ○ | ○ | ● | ○ |
| Export | ● | ◐ | ● | ○ | ● (players, staff, clubs, changes) |
| Localisation | 10 languages | ◐ | ◐ | ◐ | 11 languages |
| Open source | ○ | ○ | ○ | ● | ● |

## Gaps worth closing

Ranked by user value against the references, fit with this repository's architecture, and risk.

| # | Direction | Priority | Effort | Risk | Expected benefit |
|---|---|---|---|---|---|
| 1 | Whole-career development leaderboard | P0 | S | Low | Finds risers and fallers from records already kept; reads no extra memory and writes nothing |
| 2 | Staff development record and tab | P1 | M | Medium | Coaches can see who is improving; needs a timeline namespace and format version |
| 3 | Shortlist notes and tags | P1 | S | Low | Turns a boolean favorite into a working scouting list; per-save storage already exists |
| 4 | Edit packages across saves | P1 | L | High | Shares edits and player shapes between careers; touches the write path and needs import preview |
| 5 | Percentile and league-rank analytics | P2 | M | Medium | Explains a player against his league and position; needs a defined, documented metric |
| 6 | Nation, competition and award editing | P2 | L | Medium | Closes the biggest remaining editing gap against FMRTE/FMLE; each field needs its own checks |
| 7 | Linux / Steam Deck build | P3 | M | Medium | Reaches another desktop storefront; packaging and support rather than core work |

1. **P0 — Whole-career development analysis is missing.** The editor already records every
   player's CA, PA, value and attributes about once a week of game time (`timeline.rs`), and shows
   one player's curve in his Development tab. But there is no way to ask *who grew most this
   season* across the save. The references' search pages rank players by what they are now, not by
   how they got there; for a scout, the climb is how you find the youngster before his price does.
   The roadmap names this gap explicitly. It needs no new memory research and no writes, so it is
   the lowest-risk high-value item. **Implemented in this change.**
2. **P1 — Staff development record.** The same weekly record now carries staff CA, PA and
   attributes, and a staff profile has the same Development tab players have. It needed a second
   timeline namespace (staff and player UIDs are separate id spaces) and a file of its own; the
   record format was already versioned per line. **Implemented in this change**, and the Growth
   tab's **Staff** view now ranks the members of staff over a period as the **Development** view
   does the players. High value for coaches and scouts.
3. **P1 — Shortlists have no notes or tags.** Favorites are a single boolean. An editor/scout
   usually wants "loan target", "sell", "wonderkid, watch" and a free-text note per player, kept
   with the save. The storage already exists (`frozen.json`-style per-save data); the work is a
   small, durable model plus list filters. Medium value, low risk.
4. **P1 — No edit packages or cross-save cloning.** FMRTE's Clone Center and FMLE's Clone Player
   move a player's shape into another save; this app's templates only fill the current edit form. A
   read-back package format (the Changes history already has a per-career file) would let people
   share edits, but it needs field-by-field import validation and a preview before writing. High
   value, high effort, and it touches the write path, so it should be its own branch.
5. **P2 — No percentile/league-rank analytics.** FMRTE 27's season tiles and A–F report cards
   compare a player with his league and position. The editor has all the inputs (attributes, CA,
   PA, age, club, competition) and the Rust-side aggregation to do it; the missing piece is a
   defined, explainable metric rather than a copied black box. Medium value; do it after the
   development leaderboard, and reuse its cohort logic.
6. **P2 — Nations, competitions and awards are read-only or partly editable.** FMLE and FMRTE edit
   nation rules, competition reputation and standings, awards and officials. This repository
   already reads competitions, stages, tables and national teams, so the natural next steps are
   competition reputation and standings, each with the existing guarded-write model.
7. **P3 — No Linux / Steam Deck build.** fm-editor shows the demand and the technical route
   (Proton `process_vm_readv`). It is a packaging and support problem more than a core problem; it
   should not block feature work.

### What not to copy

- **AI assistants and natural-language search** need a network or a local model, contradict the
  app's offline, no-telemetry promise, and would add a large dependency for a feature the
  structured filters already cover. Leave them out unless the product decision changes.
- **In-game overlays** are technically and politically risky (injection into the game's own UI).
  The separate-window model is a safety feature, not a limitation to erase.
- **A second database of the save.** The editor's principle is that the game's memory is the only
  truth; analysis must be derived on demand in Rust, not cached as a competing copy.

### Sources

- FMRTE 27 — [fmrte.com](https://www.fmrte.com/): feature list, platforms, release notes and pricing.
- FM Live Editor 27 — [FM Scout's feature page](https://www.fmscout.com/a-fm-live-editor-27.html):
  editing scope, team actions, mass edit, interaction model.
- fm-editor — [github.com/barak14/fm-editor](https://github.com/barak14/fm-editor): README, supported
  builds, architecture, Linux/Proton notes.
- Genie Scout — FM Scout's public scouting-tool pages: search, role ratings, shortlists and exports.
- FM27€0 — the free community editor discussed on SortItOutSI: a reference for what free-editor users
  ask for, not for a feature list.

## This change: whole-career development leaderboard

**Goal.** Answer "who gained or lost the most current ability over a period?" for every player in
the loaded career, with age, position, club and free-agent filters, Rust-side sorting and paging,
and a direct route into the player's profile.

**Why it fits.** It uses the records the app already keeps, reads no game memory beyond the lists
it already has, writes nothing, and keeps the heavy work (joins, filters, sort, paging) in Rust.

**Scope.**

- `crates/fmlibre-core/src/timeline.rs`: `Timeline::earlier_all` returns the reference record and
  CA for every player the records hold, optionally limited to the last N days. Unit-tested against
  the same synthetic records as the profile progress tests.
- `app/src-tauri/src/lib.rs`: a `development_movers` command joins those marks with the current
  player list, applies age / position / club / free-agent / direction / minimum-change filters,
  sorts by any exposed column with a deterministic name tie-break, and returns one page plus the
  total. It reports whether the career is being recorded.
- `app/src/DevelopmentBoard.tsx` (new): filters, sortable table, paging, row menu and profile
  page. `app/src/GrowthView.tsx` (new) puts the existing CA-growth watch and the board behind two
  subtabs of the Growth tab, so no new top-level tab is added.
- `app/src/types.ts`, `app/src/editing.ts`: the typed command contract.
- `app/src/dev/mock.ts`: a deterministic mock built from the existing fixture players, so
  `npm run dev` exercises the board without the game.
- `app/src/i18n/*.ts`: new keys appended to each language's `growth` block; existing keys are
  untouched and not reordered.

**Out of scope.** No writes, no new memory offsets, no new dependencies, no changes to the player
list's search or mass edit. Staff development, notes and edit packages are separate items above.

**Acceptance.** `cargo fmt --all --check`, `cargo clippy --workspace --all-targets -- -D warnings`,
`cargo test --workspace` and `npm run build` pass; the board renders from `npm run dev` with sample
data; keyboard focus, row menu and dark/high-contrast behaviour follow the existing list patterns.
