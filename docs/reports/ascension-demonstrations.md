# Ascension demonstrations

Six demonstrations of the V3.0 Ascension work, run through the real game (`game/valorant-fps.html`) in headless
Chromium. Demonstrations 1, 2, 3 and 5 are `tests/ascension-demos-1-career.test.js`, `-2-seasons`, `-3-saves` and
`-5-modes` (one test each, shared helpers in `tests/ascension-demos-kit.js`; they are separate files so that no CI shard
carries them all); demonstration 4 is `tests/ascension-debrief.test.js`; demonstration 6, the comparison with the
baseline, is in [benchmarks](../branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle).

## How to run

```
cd tests
export GAME_FILE=game/valorant-fps.html GAME_FILE_V28=game/valorant-fps.html GAME_FILE_V281=game/valorant-fps.html
node --test --test-concurrency=1 ascension-demos-*.test.js    # demonstrations 1, 2, 3, 5
node --test --test-concurrency=1 ascension-debrief.test.js    # demonstration 4
```

Name one file to run one. `DEMO_SHOTS=<folder>` saves screenshots as `demo-*.png`.
Each test prints its measured numbers on lines beginning `# demo N`. The numbers below are from those lines, mostly in
runs made while the four were one file drawing at full size (section 2's were taken again after `af4893e`). Match seeds
come from the clock, so round-by-round details differ between runs, and distances walked and the like also move with the
frame rate. Demonstrations 1, 2, 3 and 5 passed together in one run of the committed files (9 minutes on this machine; 26
as one file). Their tests also passed in CI run 51783766156 on `d87a1e0`. That run did not pass as a whole; the latest
full runs are in the [progress record](ascension-progress.md#full-suite-status). Later CI runs failed demonstration 5 (on `37cfa16`) and
demonstration 1 (on `5fc3e5f`). Both tests were changed (`9b4bbfd`, `1806e07`); demonstration 1 then passed in CI on
`ab286c1`, and demonstration 5 passed locally. After that, CI failed demonstration 5 on `79dada2` (with Squad AI off no
bot moved: the broadcast step had left a random map picked, and on Icebox every plain bot can end up too far from you to
be updated; the match is now put on Ascent, `e43252e`), after which it passed in CI on `cb5caa6`. Demonstration 1 failed in CI on `cb5caa6` (no read explained;
see section 1). Demonstrations 1, 2, 3 and 5 and the eleven tests of demonstration 4 passed in CI run 52066432473 on
`4f3e7f0`, and again in both runs on `126b4d2` (52112253358 and 52112253330).

## What is true of every demonstration

- The machine had no GPU: Chromium drew with SwiftShader, a few frames a second. Nothing here says anything about
  frame rate, frame pacing or how the game feels to play.
- Without `DEMO_SHOTS` the 3D scene is drawn at a quarter of the resolution each way, because under software rendering
  most of a frame is its pixels and the tests wait on frames. The page, menus and HUD are at full size, and the draw
  calls and shaders are those of play.
- The controller is a script standing in for `navigator.getGamepads()` with the standard mapping. No physical pad was
  used: browser mappings for particular hardware, dead zones, rumble and Bluetooth reconnects are not covered.
- Matches are hurried: the wait in a buy or post-round pause is cut, and once a round is live it is decided (every
  defender is eliminated through the game's damage path, or `matchMode.endRound`). One round, in demonstration 1, is
  instead shot by the pad. So no result here says anything about balance, AI strength, or how a full match plays.
  Further shortcuts are named under the demonstration that uses them.
- No person played or judged any of it. The screenshots were looked at by the agent that wrote the tests.

## 1. A career fixture, every press by controller, reload, a changed playbook, the same opponent again

From the start menu, every press is from the controller: new career, a trial offer, the headquarters, the fixture
(A RUSH called from the playbook wheel each round), the career report, a reload, the second audition, signing for the
club, weeks 3 to 5, then the playbook editor (a B play saved to slot 1), a reload, and the return fixture in week 6
with the saved play called from the wheel.

"Every press by controller" (the test's name says "by controller alone") is about what presses the buttons. It does not
mean the matches were played out: the test decides every round but one. In the second audition's second round the pad buys a Vandal and shoots all five defenders with the
right trigger, and the game ends the round and takes the match into the career as usual. The test arranges that round:
it stands each defender in turn a few metres away on an open line and turns the player to face it, blinds the
defenders, keeps the teammates out of the fight, switches bot abilities off and holds the round clock. So it shows that
pad fire reaches a career result, not that a fight was won by aiming or against bots that fight back.

The reloads are the browser's, made by the test. A buy phase is held open while the playbook wheel is used, so that a
slow machine does not run it out.

One more shortcut applies here only. In the first fixture the player is moved onto site A when each round goes live,
nobody can be hurt until the spike is down, and the spike is then planted with the pad's own Use button. Without it,
whether the opponents ever saw an A hit depended on how the fight went: in earlier runs one first fixture was lost
0-4, and in others too few A hits were remembered for the return fixture's read.

And one in the return fixture: in its first round the opponents cannot draw a stack plan. The match seed comes from the
clock, and a stack on A drawn by chance is where their memory would send them anyway: when the defender left on
the other site is no rotator, the memory then moves nobody, no [READ] line is due, and the test fails there (the likely cause of its CI failure, whose log names no plan). In a probe
of the game, 28 of 480 draws (12 careers with an A memory written in, 40 match seeds each) gave no line, every one a
stack; with the stack plan taken out, none of 480 did. The test also checks that they set up with more on A than a plan
their memory leaves alone deals there.

The run reported here: the opponent was HYPERION SQUAD (week 1 on Icebox, week 6 on Bind). A second passing run
(KRAKEN FORCE, Lotus both times) gave the same read, the same memory and the same scores, with two of their defenders at A
in round 1 of the first fixture and three in the return.

| | First fixture (week 1) | Return fixture (week 6) |
|---|---|---|
| What their squad remembers at the start | nothing | A hits, weight 2.46 |
| Their defenders' home sites, round 1 | B, A, B, A, A | B, A, A, A, A |
| Their players' count of matches against you | 0 | 1 |
| Result | 4-0 | 7-0 |

How the first result showed up in the second fixture:

- Headquarters, "SINCE LAST MATCH": "Last time against HYP: won 4-0 (season 1, week 1)", with the trust and chemistry
  changes since.
- The briefing over the first buy phase: "HYP met 1× (1W 0L). They have seen you hit A 4 times; expect A-heavy holds."
- After round 1 the kill feed said: "[READ] They stacked A: they remember your A hits from past matches."
- Coach trust went 50, 60 (after week 1), 100 (after week 6).

What this does not prove:

- That the opponents become harder to beat. The return fixture was won 7-0: rounds were decided by the test.
- That the change in their set-up is large. It was one more defender at A in round 1 (three in the first fixture, four
  in the return), and their squad plan picks sites at random too, so round 1 alone could look like that by chance.
  The read is what says why.
- That a normal first match leaves this much behind. A team that rarely reaches the site gives them little to remember.

In the screenshots of that run the team strip lay over part of the briefing card and of the kill feed at 960×540. A
later change to the HUD layout (`d5e0a0a`) is meant to keep them apart; the screenshots were not taken again.

## 2. Ten seasons on each of three seeds

Three careers (manager path, seeds 11, 2027 and 90210, one in each save slot) run ten seasons each through the public
career API: every fixture simulated, the career saved after every step, and a free agent signed or a player released
at each offseason. After every step the test checks unique player ids, five starters and at most three on the bench,
nobody on two teams, and the career's own validator. Each season it checks 120 league fixtures (every pair in a region
once at each home, one match per team per week), league tables recounted from the fixtures against the standings,
semi-finalists being the top four, finals between the semi-final winners, recorded champions and cup winner against
those fixtures, ten appearances per played fixture, and each player's career statistics being last season's plus this
season's.

| Seed | Fixtures | Free agents into clubs | Club to club | Left the circuit | New players | Hall of Fame | Players at the end |
|---|---|---|---|---|---|---|---|
| 11 | 1390 | 82 | 4 | 118 | 96 | 31 | 166 |
| 2027 | 1390 | 70 | 4 | 117 | 94 | 29 | 165 |
| 90210 | 1390 | 72 | 5 | 120 | 97 | 29 | 165 |

| Seed | Career save, end | Largest save seen | Slot with its previous copy |
|---|---|---|---|
| 11 | 127,986 chars | 132,155 chars | 260,136 chars |
| 2027 | 126,491 chars | 130,933 chars | 257,470 chars |
| 90210 | 126,828 chars | 132,037 chars | 258,856 chars |

Sizes differ by a few characters from run to run (they hold dates and times).

No check failed. Each seed had 40 regional semi-final pairs and 40 regional finals, three different cup winners in ten
seasons, no duplicate names, departures aged 28 to 35, and a population that settled near 165 players. The most a
player appeared in was 143 to 148 matches. The news list stayed capped at 120 entries and the match history at 80. The
three slots together held 776,767 characters. Every slot loaded again at the end.

Direct club-to-club moves are rare: 4 to 5 in ten seasons of a whole circuit. Rosters change mostly through retirements
and free agents. That is how the career module behaves, not a fault the test found, but someone expecting a busy
transfer market will not see one.

What this does not prove: that the circuit is interesting to follow or well balanced; anything past ten seasons; or
behaviour when the browser's storage quota is small (only the size is measured).

## 3. An older profile, a backup, damaged imports, interrupted writes, a result sent twice

The profile is the V2.6.1 fixture in `tests/fixtures`: 2 placement matches, MMR 1199, 2 competitive matches (1 won,
1 lost, 34 kills), level 5 with 4400 XP, the Ember skin, sensitivity 0.0031, crosshair colour #2bf0a5, Bot Skill
platinum.

| Step | What happened |
|---|---|
| Old profile loaded, then reloaded | every value above unchanged |
| Benchmark history and calibration rollback (the V2.8.1 keys, added to the fixture: V2.6.1 had neither) | stored text unchanged and read by the benchmark and calibration after the upgrade, a reload and the backup restore |
| Backup made, record emptied, backup restored (Competitive Hub buttons) | record back, in memory and after a reload |
| Import of half a file, of a file that is not a save, of a changed rating, of a changed rank, of a changed match history | all five rejected with a reason on screen, nothing changed |
| Import of the untouched export | accepted |
| IndexedDB aborts the save of a changed record | saved to local storage instead; after a reload the newer record is the one loaded |
| Career slot: storage full | save reported as failed (`quota`), stored copy untouched |
| Career slot: page dies with half the current copy written | the staged copy is used; the change is there |
| Career slot: current copy damaged | previous copy loaded, damaged one kept aside |
| Career slot: damaged or truncated career code, or nonsense | refused (`checksum`, `checksum`, `not-a-code`), slots untouched |
| A career fixture's result handed in again (twice more, by both routes) | money 722, 1 match, 9100 XP: unchanged, also after a reload |
| Storage full when the last round ends, then reload | the result is recorded once on load (money 1222, 2 matches), and not again on a second reload |
| Keys from before V2.6 only | migrated: 2 placements, 2 matches, 1 win, level 5; originals kept in `valorant_v26_pre_migration_backup` |

In the pre-migration backup the day's three challenges are the newly dealt ones, not the old day's: the profile loads
before the migration runs. Everything else in it is the original text.

What this does not prove:

- That a real crash behaves like these. Full storage, the aborted IndexedDB transaction and the half-written key are
  produced by replacing `setItem` and `put` in the page; no browser process was killed.
- That the local storage fallback always has room. The fixture's competitive record is about 1.98 million characters,
  and a browser limits local storage to a few million characters per site. With other saves already there the fallback
  could be refused, and then the save fails.
- Anything about profiles other than these fixtures.

## 4. Record, review, practise, return, records unchanged

`tests/ascension-debrief.test.js` records a career fixture, reviews it by mouse and keyboard, starts a practice
retry, comes back, and checks that the ranked, competitive and career records did not change; another of its tests
reviews a quick match and practises from it by controller and keyboard. When this section was
written its 8 tests passed (760 s on this machine), and the five-round recording took 115,754 bytes of an 8 MB budget.

The file has 11 tests now. In CI run 51783766156 on `d87a1e0` two of the 9 it then had failed: the career fixture walk
described above (on that slow machine the round had ended before the test could win it) and a check that a respawn waits
while the game is held. Both were made independent of the frame rate (`7352830`), and the commit that extended the replay
(`b3beb34`) reports all 11 and `smoke` passing. In a local run on 2026-12-26 the five-round recording took 123,336 bytes.

## 5. Every mode, the old quick play, AI off, spectating, controller reconnect, keyboard fallback

From the start menu with a scripted pad, at 1280×720. Where a number differed between the three passing runs,
each value is given. The counts of bots that moved are from before `7307f93`, which made the test measure them inside one
live round.

| Part | What happened |
|---|---|
| The old quick play: Wave, picked in MODES first (a fresh start's QUICK PLAY is now a 5v5 Match) | agent picker, then waves: walked 24.5 m, a burst took the magazine from 25 to 19, both bots moved |
| Pad unplugged with the trigger held | the game paused and nothing more was fired while it was out |
| Keyboard while it was gone | Escape resumed, S walked 8.5 m, and Escape, arrows and Enter started Team Deathmatch |
| Pad plugged back in, trigger still held | nothing fired until the trigger was pressed again |
| MODES list | 16 entries, one D-pad press each, top to bottom |
| Team Deathmatch, Elimination, Team Retakes, 1v1 Duel | started from MODES; every bot moved (5 of 5, 5 of 5, 3 of 3, 1 of 1). The duel's defender holds its spot for the first 6 s of a round, so the test now waits until it sets off |
| Gun Game | started; bots that moved more than a metre in 6 s: 2 of 6, 5 of 6 and 2 of 5 |
| 1v1 Duel to the end | VICTORY 5 : 0 card, which says nothing counts toward ranked, career or profile |
| A custom game (1 v 3 Clutch) and a Training drill (Flick) | started from their screens; the drill ran to its result |
| Spectating: Broadcast Desk, and Squad AI set to Spectate | both watched; 5 of 5 bots moved (4 of 5 once, with Squad AI on Spectate) |
| Squad AI off | match played with the plain bots: no squad AI, adaptive AI inactive, you can walk; bots that moved in 5 s: 5, 3 and 1 of 5 (on whatever map came up; this match is now played on Ascent) |
| Whole run | no page errors; 40 shader programs before and after, so nothing compiled after warm-up |

Each mode was chosen and started with the pad (Team Deathmatch with the keyboard). The pad then played only in Wave
(walk and fire), Team Deathmatch (fire), the Flick drill (fire) and the match with Squad AI off (walk). In Gun Game,
Elimination, Team Retakes, 1v1 Duel and the custom game nobody held the controls: the test watched the bots for a few
seconds, and ended the duel itself. The test itself
did the housekeeping between parts: the Squad AI setting (mouse), leaving the custom game, going back to waves and
opening the menu. It also cut the drill's three-second count-in and its remaining time.

In one earlier run, which failed further on, the duel's result card counted 6 kills for five rounds
won. A probe of five rounds counted one kill a round, and every passing run showed 5; the cause of the 6 is not known.

The screenshots (`demo-5-*.png`) were looked at. Every mode drew its own HUD. Two things in them were not right in
that run: in the added 5v5 and duel modes the team strip covered the CUSTOM RULES tag, and Gun Game opened with the
camera facing a dark wall close up. Later changes are meant to fix both (`d5e0a0a` for the layout, `efeefe7` for the
facing), and the screenshots were not looked at again. On Bind's attacker spawn there is still only about 5 m clear
ahead.

What this does not prove: that any mode is enjoyable or balanced; that a whole match of each plays through (each ran a
few seconds, and only the duel was taken to its result); anything about a physical controller's disconnect.

## Product faults found by these demonstrations, and fixed

1. **A newer competitive save was thrown away at the next load.** When IndexedDB refused a save, the whole record went
   to local storage, but the next start loaded the older IndexedDB copy and the newer one was later overwritten. The
   start now takes the local storage record when it is newer and passes validation. Found by demonstration 3.
2. **The Competitive Hub did not say that a restore or import had worked.** The message was written and then wiped by
   the tab being drawn again. Found by demonstration 3.
3. **The D-pad went back and forth through the MODES list.** BACK is pinned over the foot of the scrolling list, and
   going down, the focus jumped to it between every two cards from the ninth on. Up and down now reach a pinned button
   only when no row is left. Found by demonstration 5.
