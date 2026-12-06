# V2.3 Agent Identity: development checkpoint (2026-12-06)

Execution stopped here, at the user's request. Every subagent call had already started failing on the account's weekly usage
limit, which resets **2026-12-11 13:00 UTC**. Nothing in this folder is game code. **Delete `v23-checkpoint/` before the delivery PR.**

## 1. Last stable point

- **`claude/brave-bohr-xhefb9` at f6c959b** is the last fully reviewed, tested and pushed state:
  - M1 gate (the Sage and Omen pilots);
  - engine prep (EP-A, EP-B, EP-C);
  - contract v1 frozen.
- Checks at f6c959b:
  - static 14/14;
  - boot probe: same ordered sites (41,332 draws);
  - same.js, defaults/game/abilities and views: no differences;
  - identity-budget: 6 pass, 5 todo;
  - agent-roster: pass;
  - v23-gate: 18/18.
- '(V2.2) valorant-fps.html' is byte-identical.
- Everything after f6c959b is on local branches, preserved in `v23-branches.bundle`. None of it is merged into the claude branch.

## 2. What this folder preserves

| File | Contents |
|---|---|
| `v23-branches.bundle` | The 11 local `v23-*` branches with commits that are not on origin/claude/brave-bohr-xhefb9: v23-eng2, v23-laneint, v23-wp13, v23-wp14, v23-wp15, v23-wp16, v23-wp5m2, v23-wp7, v23-wp8m2, v23-wp10m2 and v23-wp11. The other 15 branches (epa, epb, epc, epint, gaps, gate, gate-partial1, hitch, hitch-partial1, wp3, wp4, wp5, wp6, wp9 and wp10) are already contained in origin's history; their tips are listed in section 4 if a name is ever needed (`git branch <name> <tip>`). Checked: the bundle verifies, and a fresh clone of the branch restores all 11 refs. |
| `coord-docs.tar.gz` | The coordinator scratchpad `v23/`, as text: REQUEST.md (the user's request); DESIGN.md; DESIGN-extra.json; coord/notes.md (the full decision log); coord/approval/ (decisions.md with G1-G17, E1-E11, the M2 approval rulings and L1-L11; items.md; final/{duelists,initiators,controllers,sentinels}.js, the approved original looks, with all.js, the *-approvals.md files and SUMMARY.md; the cross-role analyzer in work/cross-6 and its m2-<role> copies); coord/briefs/*.md (role briefs); coord/boot-rand.js (the boot probe); coord/ep/result.json and coord/lane/result.json; epa/r3/static-draft. It also holds the role contact sheets: wp13/sheet, wp14/sheet and wp15/sheet, if present. |
| `agent-results.tar.gz` | Every V2.3 workflow's journal results (`wf_*.json`: each agent's full structured return), the workflow result outputs (`w*.output`) and every workflow script (`scripts/*.js`). |

## 3. Restore (new session or new container)

```
git fetch origin claude/brave-bohr-xhefb9 && git checkout claude/brave-bohr-xhefb9
git bundle verify v23-checkpoint/v23-branches.bundle
git fetch v23-checkpoint/v23-branches.bundle 'refs/heads/*:refs/heads/*'
SP=<this session's scratchpad>; mkdir -p $SP/v23 && tar xzf v23-checkpoint/coord-docs.tar.gz -C $SP/v23
mkdir -p $SP/v23/agent-results && tar xzf v23-checkpoint/agent-results.tar.gz -C $SP/v23/agent-results
```

The archived documents use the old scratchpad prefix `/tmp/claude-0/-home-user-Valorant-Game/2d46fbe0-1dcb-5792-b8d0-e58bcd583e62/scratchpad/v23`. Replace it with the new `$SP/v23` in any prompt or script you reuse.
Worktrees are recreated as needed with `git worktree add <dir> <branch>` followed by
`ln -s <repo>/tests/node_modules <dir>/tests/node_modules`.

## 4. Branch tips (local; 11 in the bundle, 15 already on origin)

| Branch | Tip | Last commit |
|---|---|---|
| v23-eng2 | 2bcb297 | V2.3 ENG E11a, E11b, E11c: the 3-frame upload window per event, the boot tail sp |
| v23-epa | 3f47859 | V2.3 EP-A: roster and budget tests hold once the role batches land (review 1) |
| v23-epb | a361a40 | V2.3 EP-B: drawAttr, a scratch mesh per attribute sent in a frame |
| v23-epc | 4a62c54 | V2.3 EP-C: botsheet.js refuses unknown and malformed options (review 2) |
| v23-epint | f6c959b | V2.3 engine prep integration: contract v1 text matches the code (integration rev |
| v23-gaps | b10ed4e | V2.3 gate: the staged builder records the spend it started its last unit on |
| v23-gate | b555738 | V2.3 gate: v23-gate.js screenshots at DPR 2, captures that show their evidence |
| v23-gate-partial1 | d34258c | V2.3 gate: tests/tools/v23-gate.js, the M1 gate run-through (a tool, not a test) |
| v23-hitch | 3ddadbc | V2.3: hitch tool fixes after review round 2 |
| v23-hitch-partial1 | 50fe6c4 | V2.3: hitch tool --trace (work, GC or off the CPU, per event frame) |
| v23-laneint | 4d32365 | V2.3 lane integration (review 1): BOTMOTION's headGuard allocates nothing per ti |
| v23-wp10 | c9774f0 | V2.3 WP10: review round 2 fixes (steps matched A-weighted, 300 ms warning sting, |
| v23-wp10m2 | ce7d2f9 | V2.3 WP10 (M2): bot cues take only the contract's kinds per event; deterministic |
| v23-wp11 | dace743 | V2.3 WP11: design 15's fallback for the frames (the frames and lintel bands from |
| v23-wp13 | 4b22e13 | V2.3 WP13: phoenix's hands take R6-3's booted fallback (contact-sheet check) |
| v23-wp14 | 822e8db | V2.3 WP14: Initiator looks, breach, gekko and tejo (LOOKS-INITIATORS) |
| v23-wp15 | a457967 | V2.3 WP15: LOOKS-CONTROLLERS comment wrapping (brimstoneRig, brimstoneLamp) |
| v23-wp16 | 2bcb297 | V2.3 ENG E11a, E11b, E11c: the 3-frame upload window per event, the boot tail sp |
| v23-wp3 | 36fa6a5 | V2.3 WP3: review round 2 fixes (the in-game picker below the HUD's top bar, in-p |
| v23-wp4 | 0129218 | V2.3 WP4: tests follow review round 2 (wrist placement, left-handed cast frames, |
| v23-wp5 | 289470a | V2.3 WP5: vm-shots reads perfTelemetry.firstUseStalls and fails when programs di |
| v23-wp5m2 | 45bf07a | V2.3 WP5 (M2, review 2): the Bandit's hammer cocked where it is seen, moved part |
| v23-wp6 | 7ea62d3 | V2.3 WP6: review round 2 fixes (the switch-on repack, the reserve and free kits  |
| v23-wp7 | 4a814bd | V2.3 WP7: review round 2 fixes (head guard, exact death tables per geometry, fal |
| v23-wp8m2 | 9a0f6a4 | V2.3 WP8 (M2): bot-clip runs the pooled effects' lifetimes each tick |
| v23-wp9 | 3ba15d6 | V2.3 WP9: screens-shots holds the post-round in the call that ends the round |

Superseded or archival branches, already merged or folded into others: v23-wp3, v23-wp4, v23-wp5, v23-wp6, v23-wp9, v23-wp10,
v23-gate*, v23-gaps, v23-hitch*, v23-epa, v23-epb, v23-epc and v23-epint (= f6c959b). The engine-lane branches v23-wp5m2,
v23-wp7, v23-wp8m2, v23-wp10m2 and v23-wp11 are merged into v23-laneint.

## 5. Work in flight (exact state)

### 5.1 Engine lane integration: `v23-laneint` (base f6c959b, tip 4d32365). Not merged.
- **Done.** 9b4ed30 (integrator) has:
  - the 5 lane merges: wp10m2, wp8m2, wp7, wp11, wp5m2;
  - one semantic conflict resolved: _GEST_AGENT;
  - rulings L1 (minimap slow colours), L5 (V23.util.windupOf and V23.bots.motionKilled, M2 additive), L6 (the botCue entry) and L7 (clocks.arena);
  - L4 root-caused: the Enhanced Animations divergence is V2.2's own 80 uuid draws at the first switch-on, so it is pre-existing and nothing was changed;
  - L2: the bot clip re-recorded.

  All 28 named tests passed at 9b4ed30. Boot probe same; same.js both parts clean; v23-gate 18/18; hitch 11/12 traced (the base gives the same).
- **Reviews done:**
  - Review A: 5 minor defects.
  - Review B: 1 major (the head guard did not cover locomotion) and 5 minor.
- **Fix round 1: committed, not verified.** It stopped on the usage limit during its final verification. Commits:
  - 99c509a: contract and header text;
  - 74ce203: the head stays inside its hit box in play (stride, flinch, own lean and stagger);
  - 6a1d8d7: ARENA marks get 3 layers on Medium;
  - 9678142: bot-balance determinism and bot-clip seeding;
  - 4d32365: headGuard allocates nothing per tick.
- **Still to do:**
  - verify fix round 1: static, bot-motion, anim, bot-anim, arena-polish, bot-utility, the boot probe, same.js both parts;
  - recheck review (round 2), then fix round 2 if needed;
  - then merge into the claude branch.
- **Known merge conflict ahead.** ENG's E11f (365da08) adds its own one-reading-per-event clock to AUDIO (`_voice(ctx, rng, v, te)`, `opt.t0`). The lane tip already carries WP10's S.base mechanism. Keep one mechanism, WP10's, and make sure ENG's span test still holds.

### 5.2 Engine follow-ups: `v23-eng2` (base f6c959b, tip 2bcb297). Not merged.
- **Built and self-tested:**
  - E1-late: C26 hip carry row; kit 22 in _KIT_LOW;
  - E7: the lensRise and linemanTurn intros;
  - E11a-g;
  - Q16: 'radio' renamed to 'spotter'.
- **Review 1 found 2 major and 9 minor defects. Fix round 1 failed (usage limit) and nothing was fixed.** Full list: agent-results, wf_260aa984-47d.json, second result. Main items:
  - **major:** on the default start-screen boot, the split tail is neither capped nor measured, because the stage calls build(active,'show') in frame 1's task (CORE buildNow tail branch);
  - **major:** same.js __resetBotHazards cannot affect the wave-bind flake, because scenarios run on a driven clock starting at T0=5e6, so E11g is unproven;
  - **minor:**
    - the killcam hold does not hold a pending switch-on;
    - the static C2 guard regex catches only two-level calls;
    - the C26 probe is weaker than items.md's test;
    - defineImpl tail filter edge case;
    - the E11c test needs two steps inside the 650 ms real-time window (load-fragile);
    - the audio span assertion is not a deterministic regression test;
    - no showroom test plays lensRise or linemanTurn;
    - the hitch numbers only partly reproduce;
    - the hitch.js header text is stale.
- **Still to do:** fix round 1, recheck, fix round 2, then merge.

### 5.3 Role batches: building the 27 original looks from `coord/approval/final/*.js`
| Batch | Branch (base) | State |
|---|---|---|
| WP13 Duelists (8) | v23-wp13 (f6c959b), tip 4b22e13 | **Built**: all 8 are full entries with 16 custom modules; role checks green except the two gaps below; contact sheets made and self-reviewed; R6-3 and phoenix fallbacks applied. **Not done:** critic A (slot names), critic B (other characters and distinctness) and code review all failed on the limit, so originality review, fix and recheck are pending. |
| WP14 Initiators (7) | v23-wp14 (2bcb297 = ENG tip), tip 822e8db | **Built**: all 7 full, 14 custom modules, all role tests green, sheets made and self-reviewed. **Not done:** critics, review, fix and recheck (same failures as WP13). |
| WP15 Controllers (6) | v23-wp15 (2bcb297), tip a457967 | **Built** (6 entries, 11 custom modules, committed: f10671d, 19cd777, a3ed01b, a457967). The build agent stopped during its checks (role tests, matrix, analyzer, boot probe, same views), so its checks, contact sheets and report are **not done**. Then critics, review, fix and recheck. |
| WP16 Sentinels (6) | v23-wp16 (2bcb297), no commits | Rulings applied to coord/approval/final/sentinels.js (in the archive). The block **build has not started**: no game edits were saved. |

Open gaps reported by the builds (to resolve in the fix rounds; full text in agent-results):
- **WP13:**
  - fp-identity line ~731's 'two-hand views seen' check fails for phoenix and waylay. decisions.md Q13 rules that the check moves to their one-hand wrist-glow views and is never skipped.
  - identity-budget tests 8 and 9 fail at f6c959b: jett, the boot agent, has a 286,320 B boot tail. ENG's E11b split should fix this; re-run on the merged base.
  - jett's crop and band read as a cuffed cap (R5-8 line raised);
  - waylay's kit 9 no longer maps to a figure piece;
  - phoenix's copper cheek plate reads as a red block on the world LOD;
  - warm PREVIEW frames for the G2 review;
  - helmHalf's soft read.
- **WP14:**
  - breach's pistonPair rods frame the face like ear flaps (no named fallback);
  - kayo's chin-strap cup may read as a headset mic;
  - kayo's compressionSuit seams float;
  - tejo's lockIn changed fistTap -> pointOut (needs sign-off);
  - agent-casts windRings pool flake (tejo e; passes alone);
  - built-in seam combs (breach jacket waist, tejo harness);
  - tejo C15/C16 pose-row sign-off.

### 5.4 Not started
- The M2 integration (v23-m2int):
  - merges eng2, wp13, wp14, wp15, wp16;
  - roster-wide tests, including RECIPES_STRICT=1 agent-previews;
  - botsheet --agents all, the matrix and ROSTER.png;
  - final review, roster originality critic, fix;
  - the DESIGN.md text step.
- The coordinator's own originality sign-off of every contact sheet. The user's rule is original designs only: no look may recreate an existing character, and a look is designed away when in doubt.
- M0 (#68): V2.2 baseline bench, A/A noise floor and watermarks, in a quiet window.
- M3-M5 (#72):
  - verification and the coverage matrix;
  - bench (Medium within 5%) and hitch;
  - quiet-window measurements L8/L9 (WP7 stepMs, WP11 bench Mode D);
  - prototypes;
  - full suite;
  - README changelog (decision 17, the CI 403 note);
  - the unverifiable list (decisions.md "Delivery": miks, veto, tejo, waylay and the G13 design-aways need the user's reference check; sounds need a human listen);
  - the delivery PR (only then), CI, merge.

## 6. Next steps on "go" (in order; do not redo completed work)
1. Restore if the container was reset (section 3). Otherwise, the worktrees under the old scratchpad `wt/` may still exist: check them with `git worktree list`.
2. **Lane:** verify fix round 1 on v23-laneint (4d32365), run the round-2 recheck (reviewer A's lens plus B's head-guard lens), and do fix round 2 if needed. Then push: merge v23-laneint into claude/brave-bohr-xhefb9 (fast-forward from f6c959b), re-run static, the boot probe and same.js, and push.
3. **ENG:** fix round 1 on v23-eng2 (the review-1 defects above), recheck and fix 2. Then merge into the claude branch on top of the lane, resolving the AUDIO clock conflict (5.1). Re-test and push.
4. **Role batches:**
   - WP15: finish its checks and sheets.
   - WP16: build it from final/sentinels.js on the new tip.
   - Rebase or merge WP13, WP14 and WP15 onto the new tip as needed.
   - For each role: critic A + critic B + code review, then fix (design away every medium or high resemblance), then recheck + critic A2, then fix 2.
   - Script template: agent-results/scripts/v23-m2-batches-*.js. Skip the agents whose results are archived: ENG build, ENG review 1, WP13 build, WP14 build.
5. **M2 integration:** as in 5.4. Coordinator sign-off from ROSTER.png and the role sheets. Then the docs step.
6. **M0 and M3-M5:** as in 5.4.

Standing rules:
- push only claude/brave-bohr-xhefb9;
- commit trailers: Co-Authored-By plus the Claude-Session line;
- no model IDs; never weaken tests;
- a PR only at delivery;
- the gh REST API only;
- CI runs only on the delivery PR (workflow_dispatch returns 403).
