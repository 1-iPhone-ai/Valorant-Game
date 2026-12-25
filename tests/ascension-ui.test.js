// Ascension UI (V3.0 CSS UI + V3.0 BLOCK UI): at 1280x720, 1920x1080 and 2560x1080 the start menu's two main actions
// come first and are named, every control of the main screens can be reached (on screen, not cut off, not covered), no
// text is cut off or smaller than 10 px, the HUD's panels do not overlap, focus is visible and nothing traps it. What runs
// out of room first (the pause menu's rows, the kill feed beside the squad strip) is also checked at 900x600.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const SIZES = [[1280, 720], [1920, 1080], [2560, 1080]];
const SHOTS = process.env.UI_SHOTS || '';

// A scripted stand-in for navigator.getGamepads(): standard mapping, 18 buttons
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard',
        axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    window.__press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    navigator.getGamepads = () => [pad, null, null, null];
}
const BTN = { A: 0, B: 1, UP: 12, DOWN: 13 };

// In the page: helpers the tests call. unusable(root): the controls under root a player cannot use as they are (outside
// the window, cut by a box that does not scroll, or covered). badText(root): text cut off or under 10 px.
// overlaps(selectors): visible HUD panels that cross each other or leave the window.
function pageHelpers() {
    const shown = (el) => {
        for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
            const s = getComputedStyle(n);
            if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
    };
    const label = (el) => el.id || el.dataset.act || el.dataset.k || el.dataset.a || el.textContent.trim().replace(/\s+/g, ' ').slice(0, 30) || el.tagName;
    const scrolls = (n) => { const s = getComputedStyle(n); return /(auto|scroll)/.test(s.overflowY + s.overflowX) && (n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1); };
    // brings an element to the middle of every scrolling box around it, the way a player would (never a clipping box)
    const reveal = (el) => {
        for (let n = el.parentElement; n; n = n.parentElement) {
            if (!scrolls(n)) continue;
            const a = el.getBoundingClientRect(), b = n.getBoundingClientRect();
            n.scrollTop += (a.top + a.height / 2) - (b.top + b.height / 2);
            if (a.left < b.left || a.right > b.right) n.scrollLeft += (a.left + a.width / 2) - (b.left + b.width / 2);
        }
    };
    window.__ui = {
        unusable(root) {
            const base = document.querySelector(root);
            if (!base || !shown(base)) return ['not shown: ' + root];
            const out = [];
            let n = 0;
            for (const el of base.querySelectorAll('button, input:not([type=hidden]), select, textarea')) {
                if (!shown(el)) continue;
                n++;
                reveal(el);
                const r = el.getBoundingClientRect();
                if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) { out.push(`${label(el)}: off screen ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`); continue; }
                const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                const own = hit && (hit === el || el.contains(hit) || Array.from(el.labels || []).some((l) => l.contains(hit)));
                if (!own) out.push(`${label(el)}: covered by ${hit ? (hit.id || hit.className || hit.tagName) : 'nothing'}`);
            }
            if (!n) out.push('no controls: ' + root);
            return out;
        },
        badText(root) {
            const base = document.querySelector(root), out = [];
            if (!base) return ['missing: ' + root];
            for (const el of [base, ...base.querySelectorAll('*')]) {
                if (['SCRIPT', 'STYLE', 'OPTION', 'CANVAS'].includes(el.tagName)) continue;
                const text = Array.from(el.childNodes).filter((c) => c.nodeType === 3).map((c) => c.textContent.trim()).join('');
                if (!text || !shown(el)) continue;
                const s = getComputedStyle(el);
                if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && /(hidden|clip)/.test(s.overflowX)) out.push('cut off: ' + text.slice(0, 40));
                if (parseFloat(s.fontSize) < 9.9) out.push(`${parseFloat(s.fontSize)}px: ${text.slice(0, 40)}`);
            }
            return out;
        },
        overlaps(selectors) {
            const boxes = [], out = [];
            for (const sel of selectors) {
                const el = document.querySelector(sel);
                if (!el || !shown(el)) continue;
                const r = el.getBoundingClientRect();
                if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${sel} off screen ${[r.left, r.top, r.right, r.bottom].map(Math.round)}`);
                boxes.push([sel, r]);
            }
            for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
                const [a, p] = boxes[i], [b, q] = boxes[j];
                const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
                if (w > 1 && h > 1) out.push(`${a} over ${b} by ${Math.round(w)}x${Math.round(h)}`);
            }
            return { seen: boxes.map((b) => b[0]), bad: out };
        },
        // the focused element's ring, keyboard or controller
        ring() {
            const el = (gamepadController.active && gamepadController.navFocus) || document.activeElement;
            if (!el || el === document.body) return { el: null };
            const s = getComputedStyle(el);
            return { el: label(el), style: s.outlineStyle, width: parseFloat(s.outlineWidth), color: s.outlineColor };
        },
        view() { const v = document.querySelector('#main-menu .mm-view.active'); return v ? v.dataset.view : null; },
        // a menu page slides in over 0.16 s (4 px up): boxes are measured where they come to rest
        settle(root) {
            const base = document.querySelector(root);
            for (const a of base ? base.getAnimations({ subtree: true }) : []) if (a.effect.getComputedTiming().endTime !== Infinity) a.finish();
        }
    };
}

const PANELS = ['#minimap-container', '#tactical-top-bar', '#v25-hud', '#v30-md-tag', '#notification', '#kill-feed', '#v30-play',
    '.vitals-panel', '#ability-bar', '.ammo-display', '#weapon-selector', '.score', '#fps-display', '#controls-hint-box', '#controls-hint-pill', '#v25-calls', '#v30-captions'];

async function open(options) {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', menu: true, viewport: { width: 1280, height: 720 }, initScript: fakePad }, options));
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    await g.evaluate(pageHelpers);
    await g.evaluate(() => { game.userSettings.resolutionScale = 35; qualityController.applyPixelRatio(); });   // the DOM is what is measured
    await g.frames(3);
    // A tap held for exactly one game frame
    g.press = async (name) => {
        await g.evaluate((i) => new Promise((done) => {
            const f0 = frameIndex;
            __press(i, true);
            const tick = () => { if (frameIndex > f0) { __press(i, false); done(); } else requestAnimationFrame(tick); };
            requestAnimationFrame(tick);
        }), BTN[name]);
        await g.frames(2);
    };
    g.size = async (w, h) => { await g.page.setViewportSize({ width: w, height: h }); await g.frames(3); };
    g.shot = async (name) => { if (SHOTS) await g.page.screenshot({ path: `${SHOTS}/ui-test-${name}.png`, timeout: 180000 }); };
    return g;
}

// The screen as it is now: every control usable, no text cut off or tiny
async function screenIsClean(g, root, what) {
    await g.evaluate((r) => __ui.settle(r), root);
    assert.deepEqual(await g.evaluate((r) => __ui.unusable(r), root), [], `${what}: every control can be used`);
    assert.deepEqual(await g.evaluate((r) => __ui.badText(r), root), [], `${what}: no text cut off or under 10 px`);
}

function ringIsVisible(ring, what) {
    assert.ok(ring.el, `${what}: something is focused`);
    assert.ok(ring.style !== 'none' && ring.width >= 2, `${what}: ${ring.el} shows a focus ring (${ring.style} ${ring.width}px)`);
}

test('Start menu and menu screens at three sizes: two main actions first, nothing clipped or covered, focus visible, no trap', { timeout: 1500000 }, async () => {
    const g = await open();
    const { page, errors, frames, evaluate } = g;
    for (const [w, h] of SIZES) {
        await g.size(w, h);
        const at = `${w}x${h}`;
        await screenIsClean(g, '#main-menu', `start menu ${at}`);
        const tiles = await evaluate(() => {
            const b = Array.from(document.querySelectorAll('#main-menu .mm-view[data-view="main"] .mm-btn')).filter((x) => x.offsetParent);
            return { first: b.slice(0, 2).map((x) => x.dataset.act), play: b[0].textContent, sub: b[0].dataset.sub, h: b.map((x) => x.getBoundingClientRect().height),
                after: getComputedStyle(b[0], '::after').content, hqSub: b[1].dataset.sub || null };
        });
        assert.deepEqual(tiles.first, ['play', 'hq'], at);
        assert.equal(tiles.play, 'QUICK PLAY', at);
        assert.match(tiles.sub, /^\S.* · \S.* · choose your agent$/, `${at}: Quick Play says what it starts`);
        assert.ok(tiles.after.includes('choose your agent'), `${at}: and shows it`);
        assert.equal(tiles.hqSub, null, `${at}: with no career there is no next fixture to name`);
        assert.ok(tiles.h.slice(0, 2).every((x) => x > 1.4 * Math.max(...tiles.h.slice(2))), `${at}: the two main actions are the big ones (${tiles.h.map(Math.round)})`);
        await g.shot(`start-${at}`);

        // The arrow keys go round every button and back to the first, each with a ring; Tab's focus shows too
        await page.keyboard.press('ArrowDown');
        await frames(1);
        const count = tiles.h.length, walk = [];
        for (let i = 0; i < count; i++) {
            const ring = await evaluate(() => __ui.ring());
            ringIsVisible(ring, `start menu ${at}`);
            walk.push(ring.el);
            await page.keyboard.press('ArrowDown');
        }
        assert.equal(new Set(walk).size, count, `${at}: the arrows visit all ${count} buttons`);
        assert.equal((await evaluate(() => __ui.ring())).el, walk[0], `${at}: and come back round`);
        await page.keyboard.press('Tab');
        ringIsVisible(await evaluate(() => __ui.ring()), `Tab ${at}`);

        // Every screen: clean, and Escape leads back to the start menu
        for (const view of ['modes', 'controls', 'ranked', 'career', 'workshop', 'hq', 'training', 'custom', 'collection', 'playbook', 'broadcast']) {
            await evaluate((v) => (['modes', 'controls', 'ranked', 'career', 'workshop'].includes(v) ? mainMenu.act(v) : V30.openView(v)), view);
            await frames(2);
            assert.equal(await evaluate(() => __ui.view()), view, `${view} opens (${at})`);
            await screenIsClean(g, '#main-menu', `${view} ${at}`);
            for (let i = 0; i < 3 && (await evaluate(() => __ui.view())) !== 'main'; i++) { await page.keyboard.press('Escape'); await frames(1); }
            assert.equal(await evaluate(() => __ui.view()), 'main', `Escape leaves ${view} (${at})`);
        }

        // Settings, every tab; the agent picker
        await evaluate(() => settingsManager.toggleSettings(true));
        for (const tab of ['video', 'fps', 'crosshair', 'controls', 'audio', 'skins', 'cheats', 'system', 'access']) {
            await evaluate((t) => settingsManager.switchTab(t), tab);
            await frames(2);
            await screenIsClean(g, '#settings-panel', `settings ${tab} ${at}`);
        }
        await page.keyboard.press('Escape');
        await frames(2);
        assert.equal(await evaluate(() => !!game.settingsOpen), false, `Escape closes the settings (${at})`);
        await evaluate(() => mainMenu.openAgentSelect());
        await frames(4);
        await screenIsClean(g, '#agent-picker-overlay', `agent select ${at}`);
        await page.keyboard.press('Escape');
        await frames(3);
        assert.equal(await evaluate(() => !!game.agentPickerOpen), false, `Escape closes agent select (${at})`);
        if (!(await evaluate(() => mainMenu.open))) await evaluate(() => mainMenu.show('start'));
        await evaluate(() => mainMenu.setView('main'));
        await frames(2);
    }

    // The controller: its ring shows on the menu, and B leaves every screen
    await g.size(1280, 720);
    await g.press('DOWN');
    ringIsVisible(await evaluate(() => __ui.ring()), 'controller');
    for (const view of ['modes', 'controls', 'ranked', 'career', 'workshop', 'hq', 'training', 'custom', 'collection', 'playbook', 'broadcast']) {
        await evaluate((v) => (['modes', 'controls', 'ranked', 'career', 'workshop'].includes(v) ? mainMenu.act(v) : V30.openView(v)), view);
        await frames(2);
        await g.press('DOWN');
        ringIsVisible(await evaluate(() => __ui.ring()), `controller on ${view}`);
        for (let i = 0; i < 3 && (await evaluate(() => __ui.view())) !== 'main'; i++) await g.press('B');
        assert.equal(await evaluate(() => __ui.view()), 'main', `B leaves ${view}`);
    }
    await evaluate(() => settingsManager.toggleSettings(true));
    await frames(2);
    await g.press('B');
    assert.equal(await evaluate(() => !!game.settingsOpen), false, 'B closes the settings');
    assert.deepEqual(errors, []);
});

test('Career, match HUD, buy menu, pause, results and a custom scenario at three sizes', { timeout: 1500000 }, async () => {
    const g = await open();
    const { page, errors, frames, evaluate } = g;
    // A manager has a next match but is never in the five
    const manager = await evaluate(() => {
        const r = V30.career.create({ slot: 2, name: 'Mara', path: 'coach', region: 'verd', seed: 9, org: { name: 'PALE HARBOR', tag: 'PLH', color: '#22c55e', accent: '#14532d', emblem: 'wave' } });
        if (!r.ok) return r;
        mainMenu.setView('main');
        return { ok: true, playing: V30.career.nextFixture().playing, sub: document.querySelector('#main-menu [data-act="hq"]').dataset.sub };
    });
    assert.equal(manager.ok, true, 'a manager career');
    assert.equal(manager.playing, false);
    assert.match(manager.sub, /^Next: vs \S.* · \S/, 'a manager is told the opponent and map');
    assert.doesNotMatch(manager.sub, /bench/, 'and not that they are on the bench');
    const created = await evaluate(() => {
        const r = V30.career.create({ slot: 1, name: 'Ashfall', role: 'DUELIST', agent: 'jett', region: 'north', path: 'player', difficulty: 'rookie', format: 'short', seed: 12345 });
        return r.ok && V30.career.accept(V30.career.offers()[0].id).ok;
    });
    assert.equal(created, true, 'a career with a signed trial');
    await evaluate(() => mainMenu.setView('main'));
    await frames(2);
    const fixture = await evaluate(() => { const f = V30.career.nextFixture(); return f.opponent.name; });
    for (const [w, h] of SIZES) {
        await g.size(w, h);
        const at = `${w}x${h}`;
        await screenIsClean(g, '#main-menu', `start menu with a career ${at}`);
        const hq = await evaluate(() => { const b = document.querySelector('#main-menu [data-act="hq"]'); return { text: b.textContent, sub: b.dataset.sub, after: getComputedStyle(b, '::after').content, top: b.getBoundingClientRect().top, h: innerHeight }; });
        assert.match(hq.text, /^CONTINUE CAREER Ashfall/, at);
        assert.ok(hq.sub && hq.sub.includes(`vs ${fixture}`) && hq.after.includes(fixture), `${at}: the next fixture is named (${hq.sub})`);
        assert.ok(hq.top < hq.h / 2, `${at}: Continue Career is in the upper half`);
        await g.shot(`start-career-${at}`);
        for (const p of ['home', 'squad', 'season', 'contract', 'news', 'record', 'slots']) {
            await evaluate((p) => V30.hq.open(p), p);
            await frames(2);
            await screenIsClean(g, '#main-menu', `headquarters ${p} ${at}`);
        }
        await evaluate(() => mainMenu.setView('main'));
    }

    // The match: the HUD's panels in the buy phase and live, the buy menu, the pause menu, the scoreboard
    await g.size(1280, 720);
    await evaluate(() => { game.userSettings.breakables = false; agentSystem.reynaDismissUntil = 1e12; });
    assert.equal((await evaluate(() => V30.career.playFixture())).ok, true);
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy', null, { timeout: 180000 });
    await evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 900000;
        document.querySelectorAll('.v26-banner, .v26-overlay').forEach((e) => e.classList.remove('open'));
        game.creds = 9000;
        const intro = document.querySelector('#v30-bc-intro .v30-bc-go');
        if (intro) intro.click();
    });
    await frames(6);
    // a kill with two long names: the feed starts under the squad strip where they would share space
    const feedClear = async (at) => {
        const feed = await evaluate(() => {
            addCustomKillFeedMessage('<span>Maximiliana Wintermere-Q</span> [Vandal] <span>Dagger_Dusk_Longname</span>');
            document.querySelectorAll('#kill-feed .kill-message').forEach((e) => { e.style.transition = 'none'; e.classList.add('visible'); });
            hudScale.apply();
            const k = document.querySelector('#kill-feed .kill-message').getBoundingClientRect(), s = document.getElementById('v25-hud').getBoundingClientRect();
            document.querySelectorAll('#kill-feed .kill-message').forEach((e) => e.remove());
            return { kill: [k.left, k.top, k.right, k.bottom].map(Math.round), squad: [s.left, s.top, s.right, s.bottom].map(Math.round), w: innerWidth };
        });
        assert.ok(feed.squad[2] > feed.squad[0] && feed.kill[2] <= feed.w + 1 && (feed.kill[0] >= feed.squad[2] || feed.kill[1] >= feed.squad[3]), `${at}: the kill feed is clear of the squad strip (${JSON.stringify(feed)})`);
    };
    // the pause menu's own rows (a career's resume card under them may still scroll): none is left below the fold
    const pauseRows = async (at) => {
        const rows = await evaluate(() => { __ui.settle('#main-menu'); const side = document.querySelector('#main-menu .mm-side'); side.scrollTop = 0; const list = Array.from(side.querySelectorAll('.mm-view[data-view="main"] > .mm-btn')).filter((b) => b.offsetParent); return { n: list.length, last: list[list.length - 1].getBoundingClientRect().bottom, fold: Math.min(innerHeight, side.getBoundingClientRect().bottom) }; });
        assert.ok(rows.n >= 12 && rows.last <= rows.fold + 1, `${at}: every row of the pause menu is in view (${JSON.stringify(rows)})`);
    };
    for (const [w, h] of SIZES) {
        await g.size(w, h);
        const at = `${w}x${h}`;
        await evaluate(() => tacticalDirector.toggleBuyMenu(true));
        await frames(3);
        await screenIsClean(g, '#buy-menu-overlay', `buy menu ${at}`);
        await page.keyboard.press('Escape');
        await frames(3);
        assert.equal(await evaluate(() => !!game.buyMenuOpen), false, `Escape closes the buy menu (${at})`);
        if (await evaluate(() => mainMenu.open)) await evaluate(() => mainMenu.hide());
        await frames(3);
        // the help collapsed to its pill, and a squad radio line as the player gets it (the COMMS captions): both live in the
        // left column
        const hud = await evaluate(([s, tag]) => {
            controlsHelp.set(false);
            const mate = V25.ai.v30.state().blue.find((a) => a.kind === 'ally');
            V30.comms.say({ who: mate, text: `Execute A, go! ${tag}`, kind: 'info', priority: 3, v25: true });
            return __ui.overlaps(s);
        }, [PANELS, at]);
        assert.ok(['#tactical-top-bar', '#v25-hud', '#ability-bar', '#minimap-container', '#controls-hint-pill', '#v30-captions'].every((s) => hud.seen.includes(s)), `${at}: the HUD is up (${hud.seen})`);
        assert.deepEqual(hud.bad, [], `buy-phase HUD ${at}`);
        await feedClear(at);
        // In a match the mode switcher is out of the way: the score, the clock and Settings only
        const bar = await evaluate(() => ({ fight: document.body.classList.contains('v30-ui-fight'),
            pills: Array.from(document.querySelectorAll('#tactical-top-bar .mode-pill-btn')).filter((b) => b.offsetParent).map((b) => b.id), bottom: document.getElementById('v25-hud').getBoundingClientRect().bottom, h: innerHeight }));
        assert.deepEqual([bar.fight, bar.pills], [true, ['open-settings-btn']], `${at}: only Settings stays on the bar`);
        assert.ok(bar.bottom < bar.h * 0.2, `${at}: the squad strip stays in the top fifth (${Math.round(bar.bottom)})`);
        await g.shot(`hud-${at}`);
        await page.keyboard.press('KeyM');
        await frames(3);
        await screenIsClean(g, '#v26-scoreboard', `scoreboard ${at}`);
        await page.keyboard.press('KeyM');
        await frames(3);
        await evaluate(() => mainMenu.show('pause'));
        await frames(2);
        await screenIsClean(g, '#main-menu', `pause menu ${at}`);
        await pauseRows(at);
        await evaluate(() => mainMenu.hide());
        await frames(2);
    }

    // Where the room runs out: a small window, and a large HUD Size on a 720p screen
    await g.size(900, 600);
    await frames(3);
    await feedClear('900x600');
    // (reduced motion too: its 1 ms transitions once left the feed measured where it had been)
    await evaluate(() => V30.access.option('reducedMotion', 'on'));
    await frames(3);
    await feedClear('900x600 with reduced motion');
    await evaluate(() => V30.access.option('reducedMotion', 'off'));
    await evaluate(() => mainMenu.show('pause'));
    await frames(3);
    await pauseRows('900x600');
    await evaluate(() => mainMenu.hide());
    await g.size(1280, 720);
    await evaluate(() => { game.userSettings.hudScale = 130; hudScale.apply(); });
    await frames(3);
    await feedClear('1280x720 at HUD Size 130');
    await evaluate(() => { game.userSettings.hudScale = 100; hudScale.apply(); });
    await frames(2);

    // Tab does not walk out of the open Settings panel into the menu behind it
    await g.size(1280, 720);
    await evaluate(() => { mainMenu.show('pause'); settingsManager.toggleSettings(true); });
    await frames(3);
    const inPanel = () => evaluate(() => document.getElementById('settings-panel').contains(document.activeElement));
    await evaluate(() => { const items = Array.from(document.querySelectorAll('#settings-panel button, #settings-panel input, #settings-panel select')).filter((e) => !e.disabled && e.getClientRects().length); items[items.length - 1].focus(); });
    await page.keyboard.press('Tab');
    assert.equal(await inPanel(), true, 'Tab past the last control stays in Settings');
    await page.keyboard.press('Shift+Tab');
    assert.equal(await inPanel(), true, 'Shift+Tab before the first control stays in Settings');
    await evaluate(() => { settingsManager.toggleSettings(false); mainMenu.hide(); });
    await frames(2);

    // Results: the three ways on are on screen and the HUD is out of the way
    await g.size(1280, 720);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => matchMode.phase !== 'buy', null, { timeout: 120000 });
    await evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; });
    for (let i = 0; i < 30; i++) {
        await evaluate(() => { for (const e of enemyObjects) if (e.isActive && !e.hit) damageEnemyActor(e, 9999, performance.now(), Date.now(), 'Test', 'torso'); });
        await frames(3);
        if (await evaluate(() => matchMode.us >= matchMode.cfg.winTarget || matchMode.phase === 'over')) break;
    }
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
    await page.waitForFunction(() => matchMode.phase === 'over', null, { timeout: 120000 });
    await frames(12);
    for (const [w, h] of SIZES) {
        await g.size(w, h);
        const at = `${w}x${h}`;
        const res = await evaluate(() => {
            const b = Array.from(document.querySelectorAll('#match-result .match-result-actions button')).filter((x) => x.offsetParent);
            return { n: b.length, bad: b.filter((x) => { const r = x.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.bottom > innerHeight || r.right > innerWidth || !hit || !x.contains(hit); }).map((x) => x.textContent.trim()),
                hud: __ui.overlaps(['#kill-feed', '#v25-hud', '#tactical-top-bar', '#minimap-container', '#wingman-hud-layer', '#tactical-pings-layer']).seen };
        });
        assert.ok(res.n >= 2, `${at}: the result offers where to go next`);
        assert.deepEqual(res.bad, [], `${at}: every result button is on screen`);
        assert.deepEqual(res.hud, [], `${at}: no HUD behind the result`);
        await g.shot(`results-${at}`);
    }
    await evaluate(() => { matchMode.stop(); });
    await frames(4);

    // A custom scenario has the banner and the squad strip at once, also at the largest HUD size
    await evaluate(() => { if (mainMenu.open) mainMenu.hide(); });
    const sc = await evaluate(() => V30.scenario.start({ map: 'ascent', side: 'attack', objective: 'elim', team: [{}, {}, {}, {}, {}], enemies: [{}, {}, {}, {}, {}], label: 'Practice: 5v5 retake drill with a long name', note: 'reconstructed' }, { leave: true }));
    assert.equal(sc.ok, true);
    await frames(10);
    for (const [w, h] of SIZES) {
        for (const scale of [100, 130]) {
            await g.size(w, h);
            await evaluate((s) => { agentSystem.reynaDismissUntil = 1e12; game.userSettings.hudScale = s; hudScale.apply(); }, scale);
            await frames(4);
            const hud = await evaluate((s) => __ui.overlaps(s), PANELS);
            assert.ok(['#v30-md-tag', '#v25-hud', '#tactical-top-bar'].every((s) => hud.seen.includes(s)), `${w}x${h} ${scale}%: banner and strip are up (${hud.seen})`);
            assert.deepEqual(hud.bad, [], `custom scenario HUD ${w}x${h} at ${scale}%`);
        }
        await g.shot(`scenario-${w}x${h}`);
    }
    await evaluate(() => { game.userSettings.hudScale = 100; hudScale.apply(); V30.scenario.exit(); });
    assert.deepEqual(errors, []);
});
