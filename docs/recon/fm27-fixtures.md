# FM27: cup rounds, their matches, scores and dates

Read on the Windows Steam build 26797085 (a save of 21 September 2034, the Champions League league phase in play)
with `fmlibre-probe` (`dump`, `pools`, `holders`, `refs`, `stages`, `types`, `vtable`) and read-only scripts. What the
standings page's knockout rounds are built on (`crates/fmlibre-core/src/fixtures.rs`).

## The short of it

A cup stage holds no list of its ties: its `+0xC0` is not the list of a club's records that `stages.rs` reads for a
league's table, its `+0x90` is a `CUP_SETTINGS`, and `+0x98`/`+0xA0`/`+0xB0..+0x140` hold qualification structures and
bit flags rather than fixture pointers. The matches themselves say what they belong to, so the rounds are read from
them instead: `sicomps::FIXTURE` for a match not played yet, `sicomps::FIXTURE_RESULT` for one played, which adds the
score, and a `db::FIXTURE_NAME` that names the competition, the phase and the round.

## A match

`sicomps::FIXTURE` objects are 0x58 bytes, `sicomps::FIXTURE_RESULT` objects 0x80: the first 0x58 bytes are laid out
alike, the result adds its score after them.

| Offset | Holds |
| --- | --- |
| `+0x00` | u64 vtable, `sicomps::FIXTURE` or `sicomps::FIXTURE_RESULT` |
| `+0x08` | pointer to the home `db::TEAM` |
| `+0x10` | pointer to the away `db::TEAM` |
| `+0x18` | pointer to the referee (`db::OFFICIAL`) |
| `+0x20` | pointer to the `db::FIXTURE_NAME` of the competition, phase and round |
| `+0x28` | pointer to the `db::STADIUM` |
| `+0x48` | u32 FM date: the end of the competition's phase (the same for a phase's matches, e.g. 2035-05-27 for the Premier League) |
| `+0x4C` | u32 FM date: **the day the match is played** |
| `+0x60` | u32 result id: numbered by the competition's family (3,000 for the Premier League, 412 for Serie A) and not unique: copies of a result share it |
| `+0x64` | u8, in a result: **the home team's goals** (0xFF afterwards is padding, not a field) |
| `+0x69` | u8, in a result: **the away team's goals** |

The matchday is `+0x4C`, the high half of the pair at `+0x48`; the low half is not the match's. FM's date is
`year = (v >> 16) & 0xFFFF`, `day_of_year = v & 0x1FF`.

### Evidence: the score added up to the leagues' own tables

The Premier League's and Serie A's 2034 matches of the result objects, grouped by the Premier League's and Serie A's
own league stages (`+0xC0` records: `u16 gf, u16 ga, u16 pts, u8 played, u8 pad, u8 won, u8 drawn, u8 lost` per club),
matched for every club but one:

```
PL:     20 table clubs, 49 matches, 0 differences
Serie A: 20 table clubs, 55 matches, 2 differences
    Udinese  table (8, 5, 5)  results (9, 6, 6)   <- the 1-1 with Sampdoria of the save's own day, not yet in the table
    Sampdoria table (5, 6, 5) results (6, 7, 6)
```

The Premier League's 49 matches' 98 goals and its clubs' goals for, goals against and played counts agreed byte for
byte.

### A match is kept more than once

58,289 results make 56,995 distinct `(home team, away team, date)` triples: 1,097 are written twice, up to four
times, and the score of a copy agrees with the others in every group. The editor keeps one of each triple and takes
the copy that has the score.

## A match's name

The match's `+0x20` points at a `db::FIXTURE_NAME` object (0x50 bytes):

| Offset | Holds |
| --- | --- |
| `+0x18` | pointer to the `db::COMP` of the competition |
| `+0x20` | pointer to a `db::STAGE_NAME`, or unset: the name of the phase (a league phase, a qualifying route, a group stage) |
| `+0x28` | pointer to a `db::STAGE_NAME`, or unset: the name of the round, as the game's own screens word it |

`db::COMP` keeps its UID at `+0x0C` (the `[competition]` layout). A `db::STAGE_NAME` keeps its text at `+0x18` as an
FM string (u32 length, then UTF-8); the pointer to the text is four-byte aligned, not eight, so it is read as an FM
string rather than checked as a user pointer — that check alone made every round name read as unset.

Which of the two names carries a round depends on the competition's shape: a knockout round is usually in `+0x28`
("第二轮", "八分之一决赛"), a league phase only in `+0x20` ("联赛阶段"), and a group stage carries both ("小组赛阶段"
at `+0x20` and "第1小组" at `+0x28`). A league's matches set neither. 22,104 fixtures named 306 distinct
`db::FIXTURE_NAME` objects over 140 competitions, with 291 distinct pairs of phase and round names.

## Enumerating the matches

Neither class's objects are pooled: 22,104 fixtures and 58,289 results were enumerated by their RTTI class names
over the game's data memory (`rtti::objects`), and the objects validate — two user pointers for the teams, a name
pointer, a plausible date.

The result objects have no descriptor that can be found statically:

- they are not among the 236 pools `pools` lists;
- the plugin's writable data has no `(0x80, 512)` descriptor with a chunk vector (24 hits of the pattern in code);
- the results sit in 115 runs of contiguous 0x80 objects, 113 of them exactly 512 objects (0x10000 bytes), but the runs
  have no header: no count, no next pointer, no fixed alignment (`mod 0x1000` varies), so they cannot be chained;
- `refs` on the runs and on the candidate index array (0x1864791a000, about 3,081 result pointers, mixed competitions)
  finds no container that holds them.

So the only stable way to the results is the pass over the game's memory, which reads 5,650 MiB in 34–48 s. The pass
already happens on the build's first read of a competition's stages; the fixtures and results are looked for in that
same pass.

## Rounds, and which season

A round is a competition's pair of names. The game keeps two seasons of results, so the same round name is there for
two seasons: the editor keeps the matches after the last gap of more than 180 days between them, which is the latest
season the round has matches in. A round's matches are days apart (a postponed one within months), and the season
before's are about a year earlier.

A round whose teams play each other more than twice is a league phase or a group, which the page shows as a table
(the game's `sicomps::LEAGUE_STAGE` objects); such a round is not shown as ties where the competition has a table.

## Still unknown

1. No leg field for a two-legged tie was found: the rounds' `+0x48` four-character codes are stage codes ("fina",
   "semi", "play", "cup "), not legs. Two legs show as two matches, by date.
2. 347 fixtures (of 22,104) have no competition name and are skipped.
3. The result's `+0x60` id is not unique across copies and does not order a competition's matches.
4. A `db::FIXTURE_NAME` may be shared by two seasons' matches: the round's dates, not its name, tell the seasons apart.
