# Changelog: main branch

Mainline releases, newest first. Graphics and Engine keep their own changelogs in `docs/branches/<branch>/CHANGELOG.md` on their own branch.

Up to V2.8.1 every build was a separate file; those are frozen in [`archive/versions/`](archive/versions/) under their original names, which is what the entries below refer to. From now on the active build is `game/valorant-fps.html` and releases are Git tags.

## Unreleased: V3.0 Ascension (development, not shipped)

"V3.0 Ascension" is the project name and a proposal for a major release. Nothing is tagged or released, and the game still calls itself V2.8.1. The number proposed is `v3.0.0`; the [versioning guide](docs/development/versioning.md) keeps 2.9 for the graphics line and otherwise names 2.10 as the next feature release. It was built and checked in software rendering (SwiftShader) with a simulated controller: no real GPU, physical controller or touch screen was used, and no person has played it. **Several changes are on by default in modes you already had**; they are listed under "Changes to the existing game". Test results, including what did not pass or finish, are in the [progress record](docs/reports/ascension-progress.md) and the [demonstrations](docs/reports/ascension-demonstrations.md). Design: [architecture](docs/architecture/ascension.md), [career](docs/architecture/career.md).

### What you can do

- **Career** (CAREER MODE on the start screen; CONTINUE CAREER once one is loaded). Three save slots. Start as a player or a manager and choose region, circuit strength and match length (a player also chooses a role and agent). A player takes a trial offer, plays two auditions with four named teammates and signs a contract. A manager gets an organisation (name, colours, emblem), a roster, scouting and the lineup. Four regions of six teams play ten league weeks, regional semi-finals and finals and an eight-team international cup; the offseason brings transfers, contracts, free agency and retirement. News, records and a Hall of Fame carry over.
- **Career matches** are 5v5 with Squad AI; a manager or a benched player can simulate or watch. Each result is applied once: standings, your rating and its parts, coach trust, relationships, chemistry, and salary and bonus in MK (money that exists only in the career). Career matches stay out of your profile's ranked and unranked totals. Extra training costs 1500 MK, once a week: coach trust rises by 2 and the chosen skill on your player record goes up, which changes nothing in a match you play. A manager's income follows the circuit's wage level. A trial with no matches left carries into the next season, a season without a club is still filed, a substitute contract lasts longer than one watched match, and transfer offers you asked for wait to be read, even past the season's end.
- **Rivals and scouting.** The next-match card and fixture brief say what the opponents saw of you last time and what to expect, and nothing they did not see. After the match the report says in which rounds that read was used against you and when you hit away from it; only a won round counts as beating it. RIVALS shows what each rival has read, and RELATIONSHIPS stays when you have no team. Teammates and opponents are described by their habits (lineup, squad, brief, and the market once scouted). A scouting report on the next opponent costs 400 MK and can be folded away. Where the window has the room, radio lines and the playbook box wait below the fixture brief when it would cover them; on a window 480 px high or less the brief keeps what changed and drops the columns of player habits, which headquarters still has.
- **Calls that count.** A call counts in your career when the round is won and the play reached its go or used its utility and was not called off (a squad order has no go and counts with any won round). Rounds you won with a play that went are kept, in the match report and on the Record page.
- **Career saves.** A closed page resumes after the last finished round with your score, money, guns, armour, ability charges and ult points; the round that was being played starts again; the pause menu, start screen and career home say which round and score. A part-played match can only be resumed. Leaving after a round has been played is a forfeit; leaving after the deciding round records the match as played. A hidden tab pauses a career match. Two tabs do not overwrite each other's career, training runs, called rounds or saved plays. A result that did not fit in full storage is applied on the next load. A damaged save falls back to the last good copy. Careers can be exported and imported as codes; tampered ones that would break the career are refused.
- **Call plays** in any squad match. PLAYBOOK has preset plays for both sides on every match map and an editor with six save slots that draws the routes from above. Backtick, or holding D-pad right, opens the wheel; 5 is go and 6 is fall back (G and F inside the wheel). A SQUAD tab gives single orders where you are looking (follow, hold, regroup, push, defend, rotate, watch flank, smoke, recon or flash, fall back), so a controller has what the keyboard's `L` wheel had; your go or fall back ends them. Teammates answer, or say why they cannot, and the radar shows where each is setting up and the way there. Afterwards the play line says whether it went, fell back, was called off or never went. A dead player cannot call. A defence play gives up its held utility after 45 s without a go, at the plant or on your death. Jump and crouch work with the wheel open, whichever keys they are on.
- **Match debrief.** After a Match, Spike Rush, Ranked or career match, MATCH DEBRIEF on the result screen (and on the last fixture at career headquarters) replays it from recorded positions: seek, round markers, speed, any player's view, follow, free and top-down cameras, a tactical map with heatmaps, the order timeline with WHERE THE TIMING BROKE and each group against the go, and coaching notes with their time and evidence. Only after the match.
- **Practise a round** from the debrief, labelled as reconstructed: the same teammates and opponents (skill, difficulty, habits, ability charges), optionally with the same play called in a short buy phase, and then the match's timing beside the practice's. Practice writes no records.
- **TRAINING** (under MODES): the aim trainer's drills, new Reaction, Recoil and Stop & Shoot drills, and Retake, Post-plant, 1 v 3 Clutch and Team Execute rounds. Seeds repeat a layout; trends per drill and seed; short sessions picked from recorded data, which say when there is too little. The aim trainer's picker still gives a new layout each run unless you choose a seed.
- **New modes** (MODES): Team Deathmatch (5v5, first to 30 kills, 5 minutes), Gun Game (ten weapons, knife last), Elimination (5v5, no spike, first to 5), 1v1 Duel (first to 5) and Team Retakes (4 v 3, first to 4). **CUSTOM GAMES** (also under MODES) builds your own round (map, side, objective, teams, weapons, spawns, spike, time) with saves and share codes. All of these write no ranked, career or profile records, put your settings back when you leave and return you to the mode you came from. A spawn you did not place turns away from a wall close up.
- **Watch matches** (BROADCAST DESK, and any match you only watch): a director camera that holds its shots ([L], [V] or a number takes over), an intro card with rosters and stakes (up for the first buy phase, which counts from when the card is on screen, so a slow first frame does not take its reading time), commentary on public events, replay cuts between rounds and a best-of-3 or 5 series score.
- **Controller 3.0** (Settings): remap with conflict warnings, stick dead zones and curves, separate values while aiming, calibration, a live input display, controller button names in prompts, and rear buttons where the browser reports them. Up and down walk these settings line by line.
- **HUD, crosshair and accessibility.** A six-screen tour, offered to new players only and replayable from Settings. A search box in Settings (`/`, Ctrl+F, or FIND on a controller) and an Accessibility page. Move, resize (60 to 150%) or hide eleven parts of the match HUD, with Default, Large and Focus presets, three profiles and `V30HUD1` codes. Three crosshair profiles and `V30XH1` codes in Crosshair Studio. Sound levels for gunfire, footsteps, abilities, spike, hit feedback and spoken radio. Off until you choose them: cues that do not rely on colour (enemy triangles, a lettered square for the spike, team shapes in the kill feed and squad strip, hit direction, spike and low health in words), a blue and orange team scheme, captions with direction for footsteps, gunfire, ability casts and the spike, and text explaining your abilities.
- **COLLECTION** (under PROFILE, the old CAREER button for your level): 30 achievements with progress, and player cards, banners, emblems, titles, sprays and two workshop finishes (Anodised, Pearl), cosmetic only. Your card shows on the main menu, on Match, Spike Rush and Deathmatch results and in the career headquarters; Competitive Hub titles, season badges, trophies and team history are listed too. Older profiles keep every unlock and choice, and what their records already show is counted once. Custom games count for nothing.

### Changes to the existing game

All of these are **on by default**.

- **QUICK PLAY is a quick match:** from a fresh start a 5v5 Match with your squad, first to 13 (it was endless Wave); afterwards the mode last picked in MODES, where Wave remains. The button says the mode and map, and CONTINUE CAREER names the next opponent or what the career is waiting for.
- **Menus:** one style for panels, buttons, type and the focus ring across menus, agent select, buy menu, scoreboard, results and settings; Settings has its sections down the side on wide screens; the pause menu says it is paused; MODES puts each mode's name and description on one line, to shorten the list. Leaving a ranked match or career fixture for something else asks first, including from the tournament buttons and the armory map card.
- **In a match:** the top bar keeps the score, clock and Settings. During a match or deathmatch on a non-touch screen **the mode buttons are hidden**; switch with the F-keys or the pause menu. The squad strip sits under the bar, with whole names on windows wider than 1120 px (narrower ones cut them short), teammate nameplates pass behind HUD panels, and the result screen puts the HUD away. Clipped, tiny and dim text is easier to read, panels that overlapped on narrow windows or large HUD sizes move apart (the pass is skipped on windows narrower than 761 or shorter than 481 px), and Tab stays inside Settings.
- **AI Mind** (Match, Spike Rush, Ranked and every other squad match): AI players have lasting habits, each team plans around only what its own players saw and public facts, and score pressure changes plans. It does not touch weapons, accuracy, reactions or health. Why the other side changed plan shows as [READ] in the kill feed after the round. To turn it off: Settings, Squad AI, "Tendencies & Adaptation".
- **Radio calls** appear in a captions box, worded in one of five voice styles per teammate, with new trade calls (from a teammate who is going to trade; none once the killer is down) and save calls (your team's save buy; in a match, when badly outnumbered in a round, advice to you). You can show all, important or none, mute a teammate, or add speech through the computer's own voices (speech is off).
- **Playbook:** a hint shows in every squad buy phase, and backtick opens the playbook unless you have bound that key to something else.
- **Recording and recognition:** Match, Spike Rush and Ranked matches are recorded in memory for the debrief (up to 8 MB; a career match is also kept on this computer when saving is on). Achievements are counted and your player card is shown.
- **Watched matches** get the director, the intro card (in place of the old pre-match banner), commentary and replay cuts. [R] switches the director off and [T] the commentary.
- **Controller:** D-pad right pings when released (holding it opens the playbook). Aim held through a reload, weapon swap or respawn comes back. Triggers have separate press and release points. If you are playing with the pad, the game pauses when it disconnects or the window loses focus. A button held while connecting or leaving a menu does nothing until released. The touchpad click works as View until bound, moving the mouse brings back keyboard prompts, the right stick scrolls menus, and no pointer lock is asked for while the pad is in use. Aim slowdown (still off unless you turn it on) acts only on a target you can see, and not while you are blinded or down.
- **Keys and menus:** N no longer opens the career window (it is the spray). The buy menu takes the arrow keys and Enter (Tab still changes agent). Starting an aim trainer drill, AGAIN included, puts you back on the drill spot facing forward.
- **Sound, motion and settings:** ping, door and rope sounds follow Master volume. Reduce Flashes also softens the damage flash. Reduced Motion also stops camera shake, slide tilt, the start screen's circling camera and menu and HUD animation (flash fades, the reload bar and damage arcs keep their length); Camera Motion also scales slide tilt. New Hit Marker and Damage Screen Flash settings start as before. Reset to Defaults keeps saved HUD and crosshair profiles. With a career saved, Erase saved data takes a second click.

### Fixes to the existing game

- **Competitive (V2.6):** a Radiant rating above 99 can be saved; a failed restore or import also rolls back your record and season; the IndexedDB copy is the one the checksum was made from; a save the browser database refuses, kept in local storage instead, is now the one loaded next time, and the Hub says when a backup was restored or a save imported; a record still waiting is written when the page closes; a tournament played as the second team is recorded the right way round; a match you quit is not replayed by the next one; abandoning scores the right match, and surrender and abandon scores stop at the format's target.
- **Ranked:** your Bot Skill setting is no longer replaced after a match.
- **Settings and HUD:** equipped level-reward weapon skins survive a reload; Enhanced Animations Off survives a reload, and the setting shows what is on (still on by default since V2.7); HUD Size scales the minimap, top bar, spike and status panels again; HUD presets leave a hidden radar or hint hidden; Show Body takes effect at once.
- **Keys, mouse and controller:** the [K] career and combat report window now shows (it opened but was never drawn); result screen buttons take mouse clicks; typing in a text box no longer opens windows; overlays no longer swallow Reload and browser shortcuts. With a controller, a result waits before taking A, the Hub keeps the focus on its lists, View closing the career screen no longer reopens it, Y locking in an agent no longer changes weapon, and going down the MODES list no longer jumps to BACK.
- **Gameplay** (no weapon or balance change): the knife inspect on R can no longer end a reload started after switching away; the knife's heavy stab no longer swings while you are down or in the buy phase; a second hit restarts the red and blue screen flashes; below 60 frames a second footsteps keep the same spacing (at 30 the knife sprint was silent); respawns wait while the game is paused; aim runs are filed under the gun that fired; bots that fell in Waves no longer respawn into a 1v1, retake or custom game started right after.
- **Squad AI:** a bot no longer marks time against a teammate that holds still in the only gap (a defuser between a Sage wall and a container on Icebox's B site): it shoulders past. The bot sent for a dropped spike does the same after three seconds wedged between a teammate and a wall (as the spike carrier does); before, nobody fetched the spike.
- **Squad AI and ability walls:** a squad bot marking time beside a bot's wall (not one of yours) now plans its route round it when the walk grid has one at most 25 m longer than the route through the wall (most often met by a defuser between a crate and the wall its own squad cast across the spike). The length is measured again when its goal or the walls change, or it is moved more than 2 m at once (a dash or a teleport). With no such route (a wall across a choke, or a gap too narrow for the grid) it presses and sidesteps as before, and if that has not got it past after about 2 s it waits for the wall to drop (or for another order), instead of going on to the step of the stuck recovery that lifts it to a nearby open spot (which could be the far side of the wall).
- **Squad AI: the spike carrier in a doorway.** A carrier that rocked a metre to and fro beside a teammate holding in a narrow way onto the site kept counting that as progress, and the round could run out a few metres from the site. It now shoulders past when three seconds have not taken it 2 m from where it was, on its way to the site and on its last steps onto the spot. `main` has no shouldering past at all.
- **Squad AI throwing walls:** a squad bot no longer chooses to throw a Sage wall that would leave a teammate, a teammate's goal or, when attacking, a spot the squad takes on the site with no way to it on the walk grid from where the thrower stands; it keeps the charge. (Squad bots do not choose Deadlock's wall by themselves.) On Ascent B the attackers' own wall could end in the passage between the tall crate and the stairs, the grid's only way to the spot south of the crate. Walls thrown as part of a called play, the player's own walls and Vyse's shear wall are not checked.
- **Squad AI:** a bot that turns a shut Lotus door now waits beside it for the turn when the walk grid's route to its goal, with the door open, goes through the doorway (and it has nobody to fight), then goes through. Before, it could plan a route during the turn, run off the long way round and only then come back.
- **Squad matches:** a teammate's kill no longer rewards you as your own. It gave you an ultimate point, progress towards your signature ability's recharge, soul and Iso orbs and your kill bonuses (healing, armour, ultimate and Harmonize extensions, refills); only your own kills do now. Your Iso Kill Contract also paid its healing, shield and Flow Shield when a teammate killed the target; the contract now ends unpaid. A bot Viper's poison smoke and Viper's Pit could also pay you a kill in full (score, credits, the match kill and XP as well): they damaged your opponents as your own damage, and an opposing Viper's did that to her own side. Opposing Omen, Cypher and Clove smokes slowed their own side and revealed it to you. Now an opposing bot's smoke no longer damages, slows or reveals its own side. A teammate Viper's smoke and pit do damage only through the squad AI's poison zone, as an opposing Viper's do to your team, so they hurt your opponents less than before; teammates' smokes slow and reveal opponents as before. All of this was already so on main.
- **Bots:** under V2.7's unified animation, Wave, Deathmatch and Range bots show reloads, casts, plant and defuse, door pushes, windups and death poses again and step the way they strafe; with "Unified enemies" off they animate instead of freezing, and a leaning head's centre stays in its hit box. Fixes for places where squad bots stuck or dithered: under the floating practice targets (Haven, Lotus and other maps), on a doorway edge, walking into the end of an ability wall, passing a dropped spike to and fro, and a carrier wedged on a box corner; a planter or defuser pushed off the spot walks back and finishes.
- **Bot animation:** a strafing bot is no longer drawn with its rifle and head swung about 53 degrees off its target towards the way it moves (the chest about 24), as it was with "Unified enemies" on (the default). In Deathmatch and Gun Game a bot shooting another bot no longer turns its back on it. Main has both faults too.
- **Audio and benchmark:** no audio context is made before the first click or key press; a lost WebGL context is reported as that; a GPU step no longer ends without a time after one long stall.
- **Bot animation:** a squad bot that had fallen could move about in later rounds with its pose frozen for many seconds (at mid or far range or out of view; on Low animation quality at any range), and on a display faster than 60 Hz so could a bot that had only been close by: each early pose update pushed the next one another interval off. Main has this too.
- **Radio and `[L]` orders:** an `[L]` smoke or recon order is now thrown as it is acknowledged, or declined with why; before, the nearest teammate with a charge could say "SMOKE ON THE WAY" or "UTILITY OUT" when nothing could be thrown. A squad's execute, retake or rotate call now comes from a teammate who is not holding to your order (a stack call not from the lurker), and no rotation is called with nobody to send. A retake sent in by the clock says "now", not "together". A teammate's death is reported by one still up, not by the one who fell. A Sage with nobody to raise says her self-revive is up, and Run It Back no longer says it is going in. Main has these faults too.
- **Result screens and the mouse:** finishing a Deathmatch with the mouse captured no longer opens the pause menu over the result, and neither does the 30-bot range challenge when the game canvas holds the mouse. A surrender vote that passes (F10) closes the pause menu it had opened by letting go of the mouse, so the result is no longer hidden behind it. `main` has the same faults.
- A match you only watch no longer treats you as a player in it: your own health panel, weapon list, score and touch buttons are gone; its banners, feed and status line no longer tell you to buy, plant, hold or defuse, or call a round won or lost as yours; and the armory, your abilities, agent switching, pings and the surrender vote do nothing. Neither do a click or tap on the radar (it dropped a real smoke), the spray, the agent picker, the map key and map button, and the hidden player's weapon keys, wheel, aim, reload and inspect. The older spectator view had the same, and there your abilities also still cast into the match you were watching.
- **A held [H] in a match** no longer moves you: the first press is the broadcast HUD, and the key's repeat reached the emergency reset, which put you back at the reset point mid-round (`main` has the same fault). Outside a match [H] resets your position as before.
- A blinded bot whose way back was cut off by an ability wall no longer pushes into the wall until the stuck recovery moves it: it stops and waits there. `main` has the same fault; on this branch it happened more often.
- **Benchmark after a stall:** a run whose sample window was covered by a stall of several seconds no longer reports 0 FPS and a gameplay index of 0: the window stays open until it holds 10 frames, for at most 60 s more. `main` has the same fault.

### Fixes found by playing the story through

Found by playing the whole sequence (trial, split call, refusal, new call, lost round, debrief, practice, rematch,
reopening the browser) by scripted controller. All are in Ascension's own features.

- **Practice after a career match** is built on that match's map (it could be built on your own), and closing the debrief afterwards leads to headquarters.
- **Playbook:** the wheel marks a play that asks for utility nobody has a charge of ("no flash"); the radio keeps six lines, so the acknowledgement stays up when the refusal follows; the pad hint says to hold D-pad right first.
- **Radio captions:** the box stays off the crosshair. On a window up to 560 px high it sits wholly below it, solid where
  it crosses the briefing card; on a narrow window (660 px wide or less) it moves below it too. On a short window it also
  keeps off the health panel and off the play panel, or the weapon list when no play is listed (not on a touch screen,
  where its width is left alone and it can lie over the panels). It keeps its usual width where that is clear, and
  otherwise takes only the room between, off centre if need be. That needs 320 px of room (290 at the default caption
  size); with less it lies over them, as it does during a play on windows up to about 737 px wide, up to 767 px with enlarged
  captions and up to 805 px with the large HUD layout. Captions you have moved keep their usual width. Where the box is low for what it has to hold, its lines close up.
  **Narrowing can cost lines:** with enlarged captions or the large layout, on windows 640 to 960 px wide, fewer can be
  read than if it lay over the panels: usually one fewer, sometimes two, and three in one case measured with a wide
  fallback font (844×480, large layout, captions 150 %). Where not all fit, the other lines are cut first, oldest first,
  and the newest line and a teammate's reason for not going last; a reason is still cut when those alone do not fit. Where
  the detailed FPS readout and its graph push the box low it stops at the foot of the window. Still as before: the large
  layout's ability bar reaches 8–9 px under the box on short windows, and on taller windows long or enlarged lines can put
  the box over the health panel and ability bar (and on windows 660 px wide or less, over the play panel). On such a
  narrow window with captions at 135–150 % (390×720 and 660×600 measured), one fewer of the oldest lines can be read
  than before in some cases, because a line closed to nothing still leaves its gap.
- **Debrief:** coaching covers only the round's last call, says the count in position at the go once, and a play that went in full without some utility says that, not "Why the call failed".
- **Round end:** the ROUND WON or LOST banner sits below the MVP card (below the crosshair on short screens) and wraps in even lines.
- **Play panel and career:** teammates' names are no longer cut off; team chemistry reads as a percentage everywhere it is
  shown (the headquarters' CHEMISTRY tile and the squad page's header as well as the pre-match notes and the result).
- **Career agents:** the lineup, squad page and scouting report name the agent a player is fielded on. They named the
  first agent on the player's record, which the match often replaces (a teammate or you hold it, or the five lack a
  role). In a match you only watch, the agent selected for your own matches is no longer kept from your five.
- **Controller:** the halftime banner and the practice result card no longer show keyboard keys.
- **Quick play:** the agent screen's button says PLAY AS the agent, with its button; LOCKED IN did not say how to start.

### Fixes found by the test runs

Also in Ascension's own features.

- **HUD layout editor:** choosing Default, a profile or a code no longer leaves the health panel lifted for a moment, as if the parts were still where they had been.
- **Spawns:** a Gun Game or custom-round spawn you did not place no longer keeps facing a wall in a passage too narrow for the check (there were such spots on Haven and Bind); it looks along the passage.
- **Career briefing:** a pause of more than 45 s in the first buy phase no longer removes the card. At 900x600, with a wide system font or a line in the kill feed, it ended just below the crosshair; its type now comes down a size.
- **Play panel:** the round's play line goes up as the round ends; with several seconds between frames the next round could begin before it was drawn.
- **Watched matches:** a pause that opened while the intro card was first being drawn left a buy phase of up to 45 s instead of 15, and a pause of more than 45 s removed the card. The buy clock and the card now stand still with the pause.
- **Squad bots at an ability wall:** the doorway step (a blocked squad bot heads for the middle of the grid cell ahead) is now left out where a wall would push the bot off that spot: the bots' walls, your Barrier Orb and, for hostiles, your Shear wall, Barrier Mesh and Kill Contract arena. It could turn a bot's step into a wall and hold it there. Walls can [still hold a bot](docs/branches/main/KNOWN-ISSUES.md#play).

### Gaps closed after an audit against the brief

- **Competitive (V2.6) save:** the copy of the record that the browser database is given is read back once the database is open, no longer in the turn that serialises the record, so that turn is shorter again (the record written is unchanged; [measurement](docs/branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle)).
- **Radio voices:** answers to squad orders, requests, plan, rotate and execute calls, spike, ability and ultimate
  calls, sensor reports and buy-phase drop lines now come in each teammate's voice. Before, only sightings, deaths and
  the low-health fall-back did; the rest read the same from everyone. What a line tells you and its priority are as before.
- **Commentary with radio captions off:** watched-match commentary now shows whatever Radio captions is set to; that
  setting is for radio calls. It was not shown at Off, and at Important only its bigger moments were, while the desk bar
  said COMMENTARY ON. Commentary's own switch turns it off. If your HUD layout hides the caption box, the desk bar says so.
- **Watched matches on a narrow window:** with a series on, the desk bar of a watched match could run off both sides of a narrow window. From 640 x 360 up it now stays inside: it is set closer and smaller on a narrower window, or where long team names need it, and a score still too long for one row wraps inside its own box. At those sizes, with the default HUD layout, the line under it that says who you are watching also keeps between the health panel and the score, in smaller type on a narrower window; on a window more than 560 px tall it also starts to the right of the radio captions, where that leaves it 300 px.
- **Career market (manager):** a free agent's signing fee, wage and place in the list gave away the rating that scouting is for. The market now asks by reputation (the stars before any report), a signing is paid what was agreed, and players with the same stars are listed in a seeded order that does not follow their rating.
- **Career titles:** signing with the champion after its final no longer puts the title, trophy and prize in your name. A title you won stays yours if you move or lose your club before the season closes.
- **Hall of Fame:** retiring no longer enters you whatever you did; it takes a great career, as it does for the circuit's other players.
- **Team chemistry:** a club keeps its experience of playing together only as far as it keeps its five; each newcomer to the five that last played takes a fifth of it once the changed five plays. A change undone before then costs nothing.
- **Leadership credit:** an order that never went or did not come off no longer raises your rating or a teammate's trust, and an order nobody could carry out is not counted as a call.
- **Moving region:** with an Ascension Cup, or a career rating of 1.20 or better over ten matches, a club from another region makes a transfer offer as well as those from your own. Before, no offer ever did.
- **Replay shows the utility that stands:** walls, zones, turrets, cameras and traps of both squads, your teleport anchors, recon darts and watching eyes, strike lanes and the orbs kills leave, and the squad bots' anchors and Run It Back points (which the match itself does not show) are recorded and drawn on the tactical map and in the 3D view until they go, with a key beside the map to what the round has. At most 160 a round are kept (smokes and your fire zones are counted apart), and the viewer says when some are missing. A thing is not drawn while it moves (thrown things, waves, creatures that roam); a Cascade and a Gatecrash tether are drawn once they rest. Flashes and other instant bursts, auras that go with a player and dropped guns are not drawn.
- **A saved play can name a teammate:** each job in the editor has a WHO choice (best fit, your career squad or a match teammate by identity, or a seat 1 to 4). When that teammate is away, down or already has a job, the job goes to the best fit and the radio says why. Plays saved before load as they were.
- **Custom games set both sides' skill:** TEAMMATE SKILL beside ENEMY SKILL (the old BOT SKILL, which only changed the enemy). Old saves and share codes are unchanged and leave teammates at your setting.

### Known limits and open questions

- Only a round's last call is judged. A go given while the barriers are still up counts as went, and a round won after a squad order counts for the call.
- A retake play keeps its utility locked if the spike is never planted. The route preview is only in the play editor.
- Habit words are free on the cards and lineups, and the paid scouting report repeats them; what it adds is how fast they adapt, their record, their top fragger and what each habit does in a round.
- Practice does not restore ultimate points, smokes, walls, what a side had noticed or the bots' decisions.
- At phone size the fixture brief still overlaps the playbook box and the kill feed. On small windows the brief and announcement can reach past the crosshair in the buy phase, and at 900x600 the pause menu's career card scrolls. In windows about 480 to 560 px tall a called play's box can lie over part of the weapon list, and where there is no room for it under the brief it covers a corner of the brief. In taller windows at least 761 px wide, a box that would lie on the list in a buy phase now moves straight up, closing up its lines where that is needed, and would stay where it was if even that did not make room (with the default HUD layout, no size measured was left that way, at HUD Size 100% or 130%; the Large HUD preset is not fixed). A live round is not adjusted: there the box can still reach the top of the list at about 561 to 625 px tall (650 at HUD Size 130%). Windows under 761 px wide are not adjusted either, so there it can lie over the list in a buy phase too. An announcement does not move the box, so in a window under about 860 px wide the box can lie a few px over the announcement's edge while it is up. While the ability explanations are showing the box is not moved, so it can lie over the list there. At about 761 px wide with a long briefing the box can move once, when the first kill feed line of the match expires.
- Jump cannot be bound to G (G opens agent select first). The mouse wheel still switches weapons while you are down, as on `main`.
- QUICK PLAY pressed before the player pool has loaded starts against default bots (seen only with the browser database delayed on purpose).
- On Bind the attackers' spawn in Team Deathmatch, Elimination and Duel faces a wall about 5 m away.
- With AI Mind on, attackers won less often in one measurement (your side attacking while you stood unhurt, 960 rounds each way: 23% against 30% with it off). The cause was not traced.
- An imported career code can carry wrong types in display-only fields. A career slot deleted in one tab is written again by another tab that still has it open.
- From reading the code, not from a run, and the same on `main`: bots' self-revive and rewind abilities (Clove's Not Dead Yet among them) do not save them from your own shots. The live scoreboard shows opponents' ultimate points, also as on `main`.
- The debrief also records benchmark matches.
- Reloading in the middle of a career round starts that round again and is not a forfeit.
- A called play's deadline runs on the wall clock, so below 15 frames a second a squad gets less game time before "deadline passed".
- A reviewer's browser crashed once after about 560 headless matches in one tab; this was not reproduced.
- **For the owner:** the game's title says "VALORANT", its crosshair presets carry the names of real professional players and some text says "VCT". That conflicts with the original-branding rule for Ascension; these older texts were left as they were. Also the owner's decision: the drawn head is usually partly outside the head box, and a shot on the drawn legs counts as a body hit (both as on `main`, not changed).

### Engineering

- Still one file: marked `V3.0 BLOCK` sections, reached from older code through guarded hooks. New data is stored under its own keys; the V26 save format and database version are unchanged.
- Tests: `tests/ascension-*.test.js`; `tests/fixtures/` (a clean profile, a V2.6.1 save, a seeded match) with the `active-fixes`, `v26-integrity` and `fixtures` tests; rendering, animation and structure tests follow V2.5 to V2.7.3; `ranked`, `cinematic`, `cast`, `menu`, `viewmodel`, benchmark and Match economy tests updated; the `fp-identity` drift check now lets the weapon sway settle (test timing, not a game fault). The harness loads the active build by default.
- `tests/ascension-story.test.js` plays the story above from a new profile; the test harness can keep a browser profile on disk (`options.profile`) so that a test can close and reopen the game.
- `tests/ascension-lifecycle.test.js` goes five times round every mode (the existing ones and the five new ones, a custom scenario, a career fixture, training drills, a watched match), the menu views, the debrief and the custom-game and playbook editors, and checks a career's bounds past 12 seasons. It found no growth beyond its limits in listeners, timers, observers, looping sounds, DOM or GPU objects.
- Measured in software rendering only: the [comparison with `main`](docs/branches/main/BENCHMARKS.md#ascension-engineering-baseline-comparison-and-lifecycle) (`tests/tools/ascension-perf.js`) and [gunplay drills](docs/branches/main/BENCHMARKS.md#gunplay-drills) at 30, 60 and 144 Hz.
- V27 and V28 benchmark matches run without AI Mind, so the squad AI plays them as in earlier builds. Other additions, debrief recording among them, still run.

## Repository reorganization (2026-12-21, no version change)

- The active build is `game/valorant-fps.html`, byte-identical to V2.8.1.
- All earlier builds moved, unchanged, to `archive/versions/`; reports moved to `docs/reports/`.
- V2.5.1, V2.6, V2.6.1, V2.7.1 and V2.7.2 added to the archive. They had never been committed.
- Added branch architecture, agent instructions, per-branch status documents and a CI check of the active build.

## v2.8.1

**V2.8.1 (Advanced CPU & GPU Benchmarking, Hardware Calibration & Diagnostic Accuracy)** is `(V2.8.1) valorant-fps.html`, built from an unchanged copy of `(V2.8) valorant-fps.html`. It adds:

- More accurate diagnostics:
  - CPU work paired with the frame it produced; stalls kept and counted.
  - Exact values for long frames, and a fix for a V2.8 histogram bug.
  - Statistics per context (gameplay, menu, showroom, photo, replay, benchmark).
  - GPU sample expiry and invalidation, and a full-frame GPU timer.
  - A pacing breakdown, target-consistency checks, a gated 360 Hz adaptive target and a statistics self-check.
- A **Benchmark & Calibration Center** in **Settings → 8. System & Performance**:
  - CPU benchmarks on the real engine (raycasting, collision, pathfinding, scene graph, JS, Web Workers).
  - Bounded GPU benchmarks that use the GPU timer, or are labelled indirect.
  - Deterministic gameplay benchmarks, extending V27.bench.
  - Quick (~25 s), Standard (~3 min) and Extended (~8 min) modes, with progress, ETA and cancel at any time; settings are always restored.
  - CPU, GPU, gameplay and stability scores with a documented method, and a bottleneck verdict from controlled comparisons.
  - Calibration profiles with explicit apply and rollback.
  - Local history, comparison and JSON, CSV or text export.

Nothing runs or changes without the user starting it. Details: [docs/V2.8.1-benchmark-calibration-report.md](docs/reports/V2.8.1-benchmark-calibration-report.md). Tests: `tests/v281-agpe.test.js`.

## v2.8.0

**V2.8 (Hardware Intelligence & Performance Diagnostics)** is `(V2.8) valorant-fps.html`. The file previously uploaded under that name held V2.7.3; it is kept unchanged as `(V2.7.3) valorant-fps.html`, the baseline. V2.8 adds:

- Hardware and capability detection, with every value tagged detected, estimated, manual or unavailable.
- A Personal PC Profile.
- Low-overhead rolling performance statistics (lows, percentiles, CPU update and render split, GPU timer where supported, bottleneck estimate).
- An optional in-game overlay (Off, Minimal, Detailed or Advanced).
- A **Settings → 8. System & Performance** center with an exportable system report.
- 165 and 360 FPS caps, and tracking of WebGL context loss and restore.

It changes no graphics setting automatically. Details, measurements and limitations: [docs/V2.8-AGPE-report.md](docs/reports/V2.8-AGPE-report.md). Tests: `tests/v28-agpe.test.js`.

## Earlier releases

Summaries from commit and pull request titles and, for builds that had neither, from the page title inside the file.

| Version | Summary | Source |
|---|---|---|
| V2.7.3 | Animation 3.0, QA & Performance Polish | page title |
| V2.7.2 | Performance & Polish 2.0 | page title; recovered file |
| V2.7.1 | Animation Fidelity 2.0 | page title; recovered file |
| V2.7 | Animation, Performance & Gameplay Polish | page title |
| V2.6.1 | Competitive Ecosystem Refinement | page title; recovered file |
| V2.6 | Competitive Evolution | page title; recovered file |
| V2.5.1 | Tactical Intelligence Refinement | page title; recovered file |
| V2.5 | Tactical Intelligence: 5v5 squad AI | PR #42 |
| V2.4.1 | World refinement | PR #42 |
| V2.4 | World & Environment Overhaul | PR #41 |
| V2.3 | Agent Identity: looks and identity for all 29 agents | PRs #36 to #40 |
| V2.2 | Ability timers on game time, Enhanced Animations, High Fidelity for every ability | PRs #32 to #35 |
| V2.1 | Own layouts for Bind, Haven, Icebox, Lotus, Split and Skyline | PRs #29 to #31 |
| V2.0 | High Fidelity ability effects | PR #28 |
| V1.9.1 | `AGENT_TUNING` table for the Duelists' ability numbers | PR #27 |
| V1.9 | HUD layout rework, Ability Names, Classic HUD option | PR #26 |
| V1.8.1 | Content tier, Bandit ammo and weapon name fixes (in the `(V1.8)` file) | PR #24 |
| V1.8 | Gunplay depth, real Ascent layout, Ultra Realism tier | PR #23 |
| V1.7 | Graphics and lighting, controller support, bots, match mode, ranked ladder | PRs #1 to #22 |
| V1 to V1.5 | Initial uploads | no notes recorded |

There is no V1.6 release: the only file with that number was a renamed copy of V1.5.
