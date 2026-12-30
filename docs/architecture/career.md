# Ascension career services (STORE, WORLD, CAREER)

The services behind the career, for HQ and the other V3.0 modules. None of them builds a career screen. The blocks are
in `game/valorant-fps.html`; the tests are `tests/ascension-career.test.js`, `-review-career`, `-review-saves` and
`-rivals`, with `-hq` for headquarters.

## Using them

- Screens call `V30.career.*` and re-read after every `career.changed`. Objects returned by the read models are fresh
  copies or must be treated as read-only.
- `V30.career.active()` is the live career object. Its identity is stable, but every change replaces its nested
  objects, so never keep a reference to `career.world`, `career.ext.x` and so on across a change.
- Change the career only through the actions below, or through `mutate(fn, reason)`.
- Player and team names can come from an imported save code or from the user: escape them with `V30.esc` in HTML.
- `validate` refuses a career with `<` in any string outside `ext`, so no career field can carry markup into a
  screen. Module data under `ext` is not covered: each module validates and escapes its own.

## Events

| Event | Payload | When |
|---|---|---|
| `career.loaded` | `{ career, slot, recovered: null\|'previous'\|'staging', quarantined }` | a slot was loaded or a career created |
| `career.changed` | `{ career (null after unload), reason, saved, saveReason }` | after every change |
| `career.result` | `{ career, fixtureId, result }` | a fixture's consequences were applied |
| `store.changed` | `{ slot (0 = all), why: 'remove'\|'import'\|'wipe' }` | a slot changed outside the career |

The `matchResult` payload's `out.career` holds `{ ok, saved, saveReason, result }` for a career match.

## V30.career

Actions return `{ ok, reason?, saved?, saveReason? }`. `saved: false` means the change is live but not stored
(`saveReason` `quota`, `storage-off`, `benchmark`, `conflict`, `replaced`): tell the player. `conflict`: another tab
saved this career since, and its copy has been loaded instead. `replaced`: another tab put a different career in the
slot; nothing is written over it.

| Call | Notes and refusal reasons |
|---|---|
| `create(opts)` -> `{ ok, career, saved, reason }` | `opts`: `slot` 1-3, `overwrite`, `name`, `role`, `agent`, `region` (`north`, `sun`, `coast`, `verd`), `path` (`player`, `coach`), `difficulty` (`rookie`, `pro`, `elite`), `format` (`short`, `competitive`), `seed`, `org {name, tag, color, accent, emblem}` (coach path). Reasons: `bad-slot`, `occupied`, `live`, `invalid` |
| `load(slot)` -> `{ ok, recovered, quarantined, reason }` | reasons `empty`, `corrupt`, `newer`, `bad-slot`, `live`. The last used slot loads at boot |
| `unload()` | leaving a live fixture first |
| `active()`, `slot()`, `summary()` | `summary()`: slot, name, role, agent, region, regionName, path, difficulty, format, status, season, week, phase, team, starter, contract, money, coachTrust, trialLeft, transferWish, wages, tally, totals |
| `offers()`, `accept(offerId)`, `decline(offerId)` | offer: `{ id, teamId, team, kind, role, salary, bonus, seasons, guarantee, goal, fit, pros[], cons[] }`. Signing as a substitute starts coach trust at 40 or less (the recall line is 48). `accept` is refused while the due fixture has a round played: `started` when a closed page left it that way, `live` when the stored checkpoint does |
| `nextFixture()` | `null`, or `{ id, season, week, stage, stageName, region, map, format, formatLabel, winTarget, home, myTeam, opponent, lineup[], opposition[], playing, trial, blocked: null\|'decide', resume: null\|{round, us, them, decided}, notes[], rivalNote, report }`. `lineup[]` and `opposition[]` are `{ id, name, habits[] }`; `rivalNote` is the line about what the opponents saw of you (also in `notes`), `report` a line from the scouting report once it is bought |
| `playFixture()` | works from the main menu and from a pause menu mid-other-match (that match is left first). `{ ok, fixtureId, spectator, resumedFrom }`, or `{ ok, applied: true, result }` when a finished but unsaved result is applied. Reasons: `no-career`, `live`, `loading`, `benchmark`, `no-fixture`, `decide`, `lineup`, `launch` |
| `simulateFixture()` | bench, manager or spectator fixtures only. Reasons: `no-fixture`, `decide`, `live`, `you-are-playing`, `started` (a resumable fixture has a round on the board) |
| `advance()` | time without a match of yours: missed playoffs, offseason, free agency. Reasons: `fixture-due`, `decide`, `retired`, `live`. It also stops when requested transfer offers arrive |
| `liveFixture()` | `null`, `{ fixtureId, inMatch: true, round, us, them, resumedFrom }`, or `{ fixtureId, inMatch: false, resumable: true, round, us, them, decided }` |
| `lastResult()` | `{ fixtureId, season, week, stage, stageName, map, opponent, us, them, won, playing, simulated, forfeit, rounds, line, rating, parts {combat, support, objective, leadership}, calls, callWins, moments?, mvp, relations[{id, n, d, trust, why[]}], chem, chemAfter, coach {trust, d, change}, money {bonus, salary}, standing, trial, reads }`. `reads` (optional): each time their side planned around what it had seen, `{ r (round), k: 'stack'\|'avoid'\|'hold'\|'push', s (site), to (where the round went), won }` |
| `rivalRead(teamId, mapId?)` | what that team has on your side: `{ teamId, tag, name, met, w, l, headline, seen[], expect[], short }` (`null` with no career or no such team; a team you have not met has `met: 0` and no headline). From `rivalMemory` and `V30.aimind.outlook` only, so nothing they did not observe |
| `buyReport()`, `matchReport()`, `REPORT_COST` | the paid report on the next opponent (400 MK; `career.report` = its fixture id): `matchReport()` is `null` until bought, else `{ fixtureId, team[] (lines: how fast they adapt, season and map record, top fragger), players[{ id, name, role, agent, words[], does[], adaptation }] }`. Reasons `no-fixture`, `decide`, `started` (a part-played match), `already-bought`, `money` |
| `moments()` | rounds a called play won, newest first (at most 40): `{ fx, s, w, st, opp, tag, r, play, us, them }` |
| `requestTransfer()` (`not-now`), `retire()`, `setAgent(id)`, `setFormat(f)` | |
| `train(skill)` | player path under contract, `TRAIN_COST` (1500 MK), once a week: the skill and `TRAIN_TRUST` (2) coach trust. Reasons `unknown-skill`, `no-coach`, `once-a-week`, `coach-full`, `money` |
| `setLineup(fiveIds)`, `sign(id)`, `release(id)`, `scout(id)` | manager path. `setLineup` and `release` are refused (`live`) during a career match. Reasons: `not-a-manager`, `need-five-of-your-players`, `bench-full`, `not-a-free-agent`, `roster-full`, `money`, `not-your-player`, `need-five-players`, `nothing-to-learn` |
| `scoutReport(id)`, `freeAgents()` | `{ id, name, role, age, level 0-3, rating (stars), potential (from level 2), habits (from level 1), fee, wage, teamId }`; the estimate error shrinks with level. `fee` and `wage` are the asking price, worked out from the stars at level 0, so they tell no more than those (for your own player `wage` is what you pay) |
| `team(id?)`, `rosterFor(id?)`, `standings(region?)`, `fixtures({week, team, region})` | read models; no argument means your team or region. A roster entry has `habits[]` (the words `V30.aimind.describe` gives that player) and `agent`: for a starter of your team or of the next fixture's opponent (during a career match, of the two teams playing it), the one the match fields them on (the same pick `playFixture` makes); for anyone else (a substitute, or any other team's player) the first on their record |
| `news(n)`, `rivals()`, `rivalMemory(teamId)`, `relations()`, `history()`, `seasons()`, `milestones()`, `trophies()`, `hallOfFame()` | |
| `money(n)`, `CURRENCY`, `FORMATS`, `TRAIN_COST`, `SCOUT_COST`, `signingFee(player)` | |
| `mutate(fn, reason)` | `fn(draft)` edits a copy; return `{ refused: 'why' }` to cancel. Validated, swapped in, saved |
| `commit(reason)` | save after a direct change to `active()` |
| `validate(career)` -> `string[]` | |
| `registerData(key, { create(career), validate(data) })`, `data(key)` | module data kept at `career.ext[key]` (at most 24 keys, 200 KB each). `validate` returns `false` or a non-empty list to have the data recreated |

`rivalMemory(teamId)`: `{ name, tag, met, w, l, rw, rl, sites {A,B,C} (your plants), seen {A,B,C} (what their
defenders observed), fast, slow, heat, last }`. Only what their side saw goes in.

Career statuses: `unsigned` (trial offers), `trial` (two auditions), `deciding` (contract offers block the next
fixture), `active`, `offseason`, `retired`.

## Rules the results follow

- Offers asked for in the season's last week survive the season's end, beside the season's own.
- One fixture, one result: keyed by the fixture id (`career.applied`), from `matchResult`, a forfeit or a simulation.
- A call is landed (`callWins`, the leadership part of the rating, the teammates' "your calls landed") when the round
  is won and the playbook play reached its go or used its utility and was not called off (`V30.playbook.assess`). A
  squad order has no go, so a round won with one counts as before. A call that did not land earns nothing, in rating or
  trust (more than two with none landed cost a little trust), and an order nobody could carry out is not a call. A won
  round where the play went (no fall back) is also kept as a moment (`career.moments`, optional in old saves) and shown
  in the match report and on the Record page.
- A fixture moves none of the profile's ranked or unranked totals (matches, K/D, maps, agents, MVPs); it is listed
  in the match history, tagged with its fixture id.
- Leaving a fixture after a round has been played is a forfeit; before that, nothing happens. Leaving once the deciding
  round is over, before the result screen, records the match as it was played.
- A closed page resumes from the checkpoint beside the slot, written as the first round starts and when each round ends: scores, loss streaks,
  money, kept guns and armour, ability charges and ult points (yours and the squads'), stats, and call and trade facts.
  A new half or overtime still starts with fresh guns and armour. Positions and the round in progress are not kept: the
  round that was being played starts again. If
  the deciding round had already been played, the result is recorded when the career loads. The checkpoint as stored at
  play time counts, so rounds played in another tab are not replayed. Only the due fixture resumes. A decided result
  that could not be saved (storage full) stays in the checkpoint, and later fixtures go on without one until a save
  succeeds. The fixture keeps the match length it started with, whatever `setFormat` says by then.
- Career fixtures are always 5v5 with Squad AI; the player's own Squad AI setting is put back afterwards, and so are
  the map and agent the fixture changed (unless something else has changed them since).
- The market asks by reputation: signing fee (four weeks) and wage come from a free agent's unscouted stars, not their
  rating. The wage agreed is what a signing is paid; the difference from their rating is kept (`career.deals`, optional
  in old saves), so the wage then moves with their rating like anyone's.
- `freeAgents()` lists the most stars first (the estimate at your scouting level). Equal stars are ordered by a draw
  seeded by the world seed and the player's id, never by the id itself: ids were handed out from about the best rating
  down.
- Trials and offers come from the region you play in. Contract offers are your own club's (with coach trust of 28 or
  more) and, from the other clubs there, one that fits how you have played (the strongest side after a good season the coach trusts, else the third
  strongest) and the weakest. With an Ascension Cup, or a career rating of 1.2 or better over ten or more matches of
  your own, a club from another region, picked the same way among all of them, asks as well (it says why, and signing is
  news). At the end of a season under contract you get the side that fits, and the one from abroad beside it.
  `profile.region` stays the home region: it is where trials are offered to a player with no club.
- Currency is fictional (MK) and only exists inside the career. It stops at the plus or minus 1e9 a save may hold.
  A manager's weekly income scales with the circuit's wage level (rookie 1, pro about 2.1, elite 3.5), so a squad can
  be paid at every strength.
- A trial the season has no matches left for carries into the next season; its contract is not judged on the season goal.
  A trial whose last audition is the season's last match is decided on the offers it earned, in the offseason.
- The trial contract keeps the terms its card showed (`contract.terms`). The club's offer after the trial, in the
  promised role or a better one, is never worse in salary, bonus or guarantee and runs the seasons it named.
- A title, its trophy and its prize go to whoever was on the winning club as it won (read from the career's history), not
  to whoever is on it when the books close. A move after a final keeps that title; joining the champion after its final
  gets none, and a `title` season goal is then neither met nor missed. A season's row shows the titles won with its club.
- The user is entered in the Hall of Fame on retiring only for a great career: the bar AI players pass (30 matches with
  two titles, an Ascension Cup or six MVPs; or fourteen MVPs), or a title with at least ten matches of their own.
  Matches watched from the bench do not count towards either.
- Retiring in mid-season files that season first, with any title already won. So does the year turning over for a player
  with no club.

## V30.store

Three slots in localStorage: `key(slot, part)` with parts `''`, `prev`, `staging`, `bad`, `bad2`, `premigration`,
`live`. A copy is a header line (format, schema version, sequence, length, FNV-1a checksum, summary) and the JSON body.

`register({ version, validate, summary, migrations: [{ from, run }] })`, `schema()`, `blocked()`,
`peek(slot)`, `list()`, `load(slot)`, `save(slot, data, { baseSeq, seen })`, `stamp(header)`, `remove(slot)`,
`exportCode(slot)`, `importCode(slot, code)`, `saveLive / loadLive / clearLive(slot)`, `activeSlot()`,
`setActive(slot)`.

`list()` -> `{ slot, empty, ok, summary, savedAt, bytes, quarantined, reason, recoverable }`.
Import refusals: `not-a-code`, `too-large`, `damaged`, `checksum`, `corrupt`, `invalid` (with `errors`), `newer`,
`storage-off`, `benchmark`, `quota`.

`save` refuses with `conflict` when the stored copy is not the one the caller last read (`seen`, a `stamp` of its
header) or, without `seen`, is newer than `baseSeq`.

`remove` drops every copy of a slot (ask the player first). Nothing is written while storage is switched off or a
V27 benchmark runs. "Erase saved data" removes all slots; with a career saved it takes a second click.

To change the career shape: raise `SCHEMA` in the CAREER block and add a migration; the old copy is kept in
`premigration` before the upgraded one is saved.

## V30.world

Pure data, no DOM, deterministic from `world.seed`. `create({ seed, difficulty, org })`, `standings(world, region)`,
`simFixture`, `playWeek` (one week at most), `endWeek`, `offseason`, `simulateSeasons(world, n)`, `validate(world, errs)`,
`toMatchPlayer(player)` (the V26 player shape), `teamOf`, `playerOf`, `teamStrength`, `wage`, `freeAgents`, `notable`,
`together(team)`, `regroup(world, team, before)`.

A team's `tg` is the matches the five that last played has played together (up to 60 of them raise its chemistry).
While the present five differs from that one, the team also keeps the five that last played (`lp`, optional in saves),
and `together(team)`, which chemistry is worked out from, takes a fifth of `tg` for each newcomer to it. A match fixes
the charge (`tg` becomes `together(team) + 1` and `lp` goes); putting the old five back before then costs nothing.
Transfers, signings promoted, retirements filled, lineup changes and your own moves all go through `regroup`, and
`removeFromTeams` keeps `lp` before it takes a starter out. A new path that changes a five must do the same.

A season: ten league weeks (double round robin in each of four regions of six), regional semi-finals and finals
(weeks 11-12), an eight-team international cup (weeks 13-15), then the offseason. Compact stored records: team
`{ id, tag, name, color, accent, emblem, region, strat, favMaps, st[5], bn[<=3], chem, tg, lp?, titles, intl, user? }`,
player `{ id, n, ic, role, ag, ag2, fm, sk[14], pe[11], mmr, rd, fo, age, pot, tid, s[8], c[8], ti, it, born, human? }`
(`sk`, `pe`, `fo`, `pot` in thousandths; `s` and `c` are season and career stats in `V30.world.STATS` order), fixture
`{ id, s, w, st, r, a, b, map, done, sa, sb, mvp }`.

## Headquarters (block HQ)

The career screens, registered with `V30.addView({ id: 'hq' })`: CAREER MODE (CONTINUE CAREER once a career is loaded)
directly under QUICK PLAY. They only read and act through the services above.

- `V30.hq.open(page)` opens the view; pages are `home`, `squad`, `season`, `contract`, `market` (manager), `news`,
  `record`, `slots`, `new`, `export`, `import`. `V30.hq.page()` names the page shown (`confirm` while a question is up).
- Keyboard: arrows move by the controller's own spatial rule, Enter/Space press, Escape steps back, Q/E change tabs.
  Controller: D-pad/stick, A, B, LB/RB for tabs, right stick scrolls. No step needs typing: names are picked from
  generated lists. Importing a code by controller alone needs the browser to hand over the clipboard.
- On the result screen of a career fixture it adds the CAREER REPORT from `lastResult()` to the panel CAREER creates,
  and makes BACK TO HEADQUARTERS reachable with Enter, A, or the mouse.
- The pages' action buttons have `data-a`/`data-v`/`data-k` (`action:value`), which tests use; BACK has `data-act` and
  `data-k`.
