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
    // No real pointer lock: nothing here aims with the mouse, and while Chrome Headless Shell 158 holds one, its browser
    // and page processes run flat out on about two CPUs, which slows every frame and call waited for here. A stand-in keeps
    // what the game sees of it: who holds the mouse, and pointerlockchange when that changes
    await g.evaluate(() => {
        let held = null;
        const tell = () => setTimeout(() => document.dispatchEvent(new Event('pointerlockchange')), 0);
        Object.defineProperty(document, 'pointerLockElement', { configurable: true, get: () => held });
        Element.prototype.requestPointerLock = function () { if (held !== this) { held = this; tell(); } return Promise.resolve(); };
        document.exitPointerLock = () => { if (held) { held = null; tell(); } };
    });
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

// In the page: the contrast of each match of `selectors` against the colours painted behind it, those under 4.5 : 1
function lowContrast(selectors) {
    const rgb = (s) => { const p = s.match(/rgba?\(([^)]+)\)/)[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
    const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3]));
    const lum = (c) => c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4))).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const bad = [];
    let seen = 0;
    for (const sel of selectors) {
        for (const el of document.querySelectorAll(sel)) {
            if (!el.getClientRects().length || !el.textContent.trim()) continue;
            seen++;
            const chain = [];
            for (let n = el; n && n.nodeType === 1; n = n.parentElement) chain.push(getComputedStyle(n));
            let bg = [8, 11, 20];   // the darkest backdrop: the panels' own colours are painted over it
            for (let i = chain.length - 1; i >= 0; i--) bg = over(rgb(chain[i].backgroundColor), bg);
            const a = lum(over(rgb(chain[0].color), bg)), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            if (ratio < 4.5) bad.push(`${sel} ${ratio.toFixed(2)}: ${el.textContent.trim().slice(0, 30)}`);
        }
    }
    return { seen, bad };
}

test('Narrow windows and large sizes: nothing crosses the briefing, tag, announcement or feed; buy menu by arrows; readable dim text; result names click', { timeout: 1800000 }, async () => {
    const g = await open({ viewport: { width: 960, height: 540 } });
    const { page, errors, frames, evaluate } = g;

    // Dim text: the menu's footer hint and the telemetry labels of Settings
    let dim = await evaluate(lowContrast, ['#main-menu .mm-foot']);
    assert.deepEqual([dim.seen, dim.bad], [1, []], 'the footer hint is readable');
    await evaluate(() => { settingsManager.toggleSettings(true); settingsManager.switchTab('system'); });
    await frames(4);
    dim = await evaluate(lowContrast, ['#settings-tab-system .agpe-dim', '#settings-tab-system .agpe-stat em', '#settings-tab-system .agpe-chk.no']);
    assert.ok(dim.seen >= 5, `the telemetry text is up (${dim.seen})`);
    assert.deepEqual(dim.bad, [], 'telemetry text is readable');
    await evaluate(() => { settingsManager.toggleSettings(false); mainMenu.started = true; mainMenu.hide(); controlsHelp.set(false); });

    // The buy menu by keyboard: the arrows reach every item, Enter buys, Tab is still the agent key
    await evaluate(() => { tacticalDirector.setGameMode('wave'); game.creds = 9000; tacticalDirector.toggleBuyMenu(true); });
    await frames(3);
    await page.keyboard.press('ArrowDown');
    const items = await evaluate(() => {
        window.__items = gamepadController.focusables(document.getElementById('buy-menu-overlay'));
        return { cards: __items.map((el, i) => (el.classList.contains('buy-card') ? i : -1)).filter((i) => i >= 0), all: document.querySelectorAll('#buy-menu-overlay .buy-card').length, at: __items.indexOf(gamepadController.navFocus) };
    });
    assert.ok(items.at >= 0, 'an arrow focuses an item');
    ringIsVisible(await evaluate(() => { const s = getComputedStyle(gamepadController.navFocus); return { el: 'buy item', style: s.outlineStyle, width: parseFloat(s.outlineWidth) }; }), 'buy menu');
    const reached = new Set([items.at]), queue = [items.at];
    while (queue.length) {
        const from = queue.shift();
        for (const key of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) {
            await evaluate((i) => gamepadController.setNavFocus(__items[i]), from);
            await page.keyboard.press(key);
            const to = await evaluate(() => __items.indexOf(gamepadController.navFocus));
            if (!reached.has(to)) { reached.add(to); queue.push(to); }
        }
    }
    assert.deepEqual(await evaluate((r) => __items.filter((el, i) => el.classList.contains('buy-card') && r.indexOf(i) < 0).map((el) => el.dataset.buy), [...reached]), [], 'the arrows reach every buy item');
    assert.equal(items.cards.length, items.all, `every item is focusable (${items.cards.length} of ${items.all})`);
    await evaluate(() => { game.creds = 9000; gamepadController.setNavFocus(document.querySelector('#buy-menu-overlay .buy-card[data-buy="gun:vandal"]')); });
    // With the Competitive Hub over the buy menu the arrows are not the buy menu's
    await page.keyboard.press('KeyO');
    await frames(2);
    await page.keyboard.press('ArrowDown');
    assert.deepEqual(await evaluate(() => [document.getElementById('v26-hub').classList.contains('open'), gamepadController.navFocus.dataset.buy]), [true, 'gun:vandal'], 'the hub keeps the arrows');
    await page.keyboard.press('KeyO');
    await frames(2);
    await page.keyboard.press('Enter');
    await frames(3);
    assert.equal(await evaluate(() => game.weapons[game.activeWeapon].gunId), 'vandal', 'Enter buys the focused item');
    const agent = await evaluate(() => game.activeAgent);
    await page.keyboard.press('Tab');
    await frames(3);
    assert.notEqual(await evaluate(() => game.activeAgent), agent, 'Tab still changes agent');
    await page.keyboard.press('Escape');
    await frames(20);
    assert.deepEqual(await evaluate(() => [!!game.buyMenuOpen, gamepadController.navFocus && gamepadController.navFocus.dataset.buy || null]), [false, null], 'the focus goes with the menu');

    // A career match's buy phase (the briefing card) and a five-a-side custom run (the rules tag)
    const fill = () => evaluate(() => {
        notification.style.transition = 'none';
        showNotification('DODGED HOSTILE CURVEBALL FLASH AND A LONG ANNOUNCEMENT AFTER IT! (Turned away)', 600000);
        killFeed.innerHTML = '';
        // built as addCustomKillFeedMessage builds them, without its removal timers (a slow frame would take them away)
        for (const label of ['<span>Maximiliana Wintermere-Q</span> [Vandal] <span>Dagger_Dusk_Longname</span>', '<span>Alpha</span> [Vandal] <span>Bravo</span>']) {
            const m = document.createElement('div');
            m.className = 'kill-message visible';
            m.style.transition = 'none';
            m.innerHTML = `<span>${label}</span>`;
            killFeed.appendChild(m);
        }
    });
    const LAYOUT = ['#minimap-container', '#tactical-top-bar', '#v25-hud', '#v30-md-tag', '#v30-cr-brief', '#notification', '#kill-feed .kill-message', '#v30-play', '.vitals-panel', '#ability-bar', '.ammo-display'];
    // Shown and measured in one task: an earlier announcement's own timer could fade this one between two calls
    const measure = () => evaluate((s) => { notification.style.opacity = '1'; hudScale.apply(); return __ui.overlaps(s); }, LAYOUT);
    const clean = async (what, must) => {
        for (const [w, h, scale] of [[960, 540, 100], [900, 600, 100], [1280, 720, 130]]) {
            await g.size(w, h);
            await evaluate((s) => { game.userSettings.hudScale = s; hudScale.apply(); }, scale);
            await fill();
            await frames(2);
            await evaluate(() => hudScale.apply());
            await page.waitForTimeout(600);   // past the briefing card's entrance
            const hud = await measure();
            assert.ok(must.every((s) => hud.seen.includes(s)), `${what} ${w}x${h} ${scale}%: up (${hud.seen})`);
            assert.deepEqual(hud.bad, [], `${what} ${w}x${h} at ${scale}%`);
            await g.shot(`${what}-${w}x${h}-${scale}`);
        }
        await evaluate(() => { game.userSettings.hudScale = 100; hudScale.apply(); });
    };
    await evaluate(() => {
        const later = window.setTimeout;   // the briefing card's 45 s fallback removal: slow frames must not take it away mid-check
        window.setTimeout = (fn, ms, ...rest) => (ms === 45000 ? 0 : later(fn, ms, ...rest));
        V30.career.create({ slot: 1, name: 'Ashfall', role: 'DUELIST', agent: 'jett', region: 'north', path: 'player', difficulty: 'rookie', format: 'short', seed: 12345 });
        V30.career.accept(V30.career.offers()[0].id);
        V30.career.playFixture();
    });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy', null, { timeout: 180000 });
    await evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 900000;
        document.querySelectorAll('.v26-banner, .v26-overlay').forEach((e) => e.classList.remove('open'));
        const intro = document.querySelector('#v30-bc-intro .v30-bc-go');
        if (intro) intro.click();
        const card = document.getElementById('v30-cr-brief');   // the lines a later week adds
        for (const t of ['Flare376 +7 trust (you fought beside them)', 'Team chemistry 1.018 (last match 1.012)', 'HYP met 1x; they have watched you plant at A 4x.']) { const s = document.createElement('span'); s.textContent = t; card.appendChild(s); }
    });
    await frames(4);
    await clean('career-buy', ['#v30-cr-brief', '#notification', '#v25-hud', '#kill-feed .kill-message']);

    // With a play called the playbook box is tall. A briefing that reaches across to it sends it below only where it then
    // still ends above the weapon list, score and ammo (nothing in the kill feed: the briefing is at its widest)
    const called = async (w, h) => {
        await g.size(w, h);
        await evaluate(() => { killFeed.innerHTML = ''; hudScale.apply(); });
        await page.waitForTimeout(600);
        const at = await evaluate(() => {
            hudScale.apply();
            const r = (id) => document.getElementById(id).getBoundingClientRect();
            const card = r('v30-cr-brief'), play = r('v30-play');
            return { card: [card.right, card.bottom].map(Math.round), play: [play.left, play.top, play.bottom].map(Math.round),
                hud: __ui.overlaps(['#v30-play', '#weapon-selector', '#ui-root .hud .score', '.ammo-display', '#ability-bar']) };
        });
        assert.ok(at.card[0] > at.play[0], `${w}x${h}: the briefing reaches across to the playbook box (${JSON.stringify(at)})`);
        assert.equal(at.hud.seen.length, 5, `${w}x${h}: the box and the bottom HUD are up (${at.hud.seen})`);
        assert.deepEqual(at.hud.bad, [], `${w}x${h}: the playbook box is on screen and off the weapon list, score and bottom row`);
        return at;
    };
    await evaluate(() => V30.playbook.call(V30.playbook.plays(matchMode.side, game.mapPreset)[0].id, {}));
    await page.waitForFunction(() => !!document.querySelector('#v30-play.on .v30-mate'), null, { timeout: 60000 });
    const tight = await called(1280, 520);
    assert.ok(tight.card[1] > tight.play[1], `1280x520: there is no room below the briefing (${JSON.stringify(tight)})`);
    await evaluate(() => { for (let i = 0; i < 3; i++) document.getElementById('v30-cr-brief').lastElementChild.remove(); });   // the later week's lines
    const roomy = await called(1280, 520);
    assert.ok(roomy.play[1] >= roomy.card[1], `1280x520: with the shorter briefing there is room, so the box goes under it (${JSON.stringify(roomy)})`);

    // Over 560 px the stylesheet drops the called box to 52% under a briefing, whatever is there. The pass moves it
    // straight up off the weapon list, closing up its lines where it takes that, and never sideways
    const tallest = async () => {
        await evaluate(() => { V30.playbook.cancel(); V30.playbook.call('execute:A', {}); });
        await page.waitForFunction(() => /EXECUTE/.test((document.querySelector('#v30-play.on .v30-head b') || {}).textContent || ''), null, { timeout: 60000 });
    };
    // Where the box is after a pass: its place (right: the gap to the window's edge), whether its lines are closed up,
    // what it lies on, and where a box clear of the kill feed's column starts
    const where = () => evaluate(() => {
        hudScale.apply();
        const el = document.getElementById('v30-play'), r = el.getBoundingClientRect(), feed = document.getElementById('kill-feed').getBoundingClientRect();
        return { top: Math.round(r.top), right: Math.round(innerWidth - r.right), compact: el.classList.contains('v30-play-compact'),
            under: Math.round(Math.max(feed.bottom, feed.top + feed.width / 2) + 8), card: !!document.getElementById('v30-cr-brief'),
            list: __ui.overlaps(['#v30-play', '#weapon-selector']).bad.length, bad: __ui.overlaps(['#v30-play', '#v30-cr-brief', '#weapon-selector', '#ui-root .hud .score', '.ammo-display', '#ability-bar']).bad };
    });
    const sized = async (w, h) => {
        await g.size(w, h);
        await evaluate(() => { killFeed.innerHTML = ''; notification.textContent = ''; hudScale.apply(); });
        await page.waitForTimeout(600);
        return where();
    };
    // the weapon list made taller, so that it starts at y: a box with that much less room, whatever the fonts
    const listFrom = (y) => evaluate((y) => {
        const list = document.getElementById('weapon-selector');
        list.style.minHeight = '';
        if (y !== null) list.style.minHeight = `${list.getBoundingClientRect().bottom - y}px`;
    }, y);
    await tallest();
    const clear = async (w, h, compact, why) => {
        const at = await sized(w, h);
        assert.deepEqual([at.bad, at.right, at.compact], [[], 16, compact], `${w}x${h}: ${why} (${JSON.stringify(at)})`);
        return at;
    };
    await clear(900, 570, true, 'the box is off the list and the briefing, at the edge, its lines closed up');
    const closed = await clear(1280, 600, true, 'closed up, the box fits between the briefing and the list');
    // closing up takes spacing only: every line it had is still there to read
    const lines = await evaluate(() => {
        const el = document.getElementById('v30-play');
        const read = () => ({ text: el.innerText.replace(/\s+/g, ' '), hidden: [...el.querySelectorAll('*')].filter((n) => n.textContent.trim() && !n.getClientRects().length).length,
            sizes: [el, ...el.querySelectorAll('*')].map((n) => getComputedStyle(n).fontSize).join(), height: el.getBoundingClientRect().height });
        const small = read();
        el.classList.remove('v30-play-compact');
        const full = read();
        el.classList.add('v30-play-compact');
        return { small, full, mates: el.querySelectorAll('.v30-mate').length };
    });
    assert.ok(lines.mates >= 4 && lines.small.height < lines.full.height, `1280x600: the closed up box is the shorter (${JSON.stringify(lines)})`);
    assert.deepEqual([lines.small.text, lines.small.hidden, lines.small.sizes], [lines.full.text, 0, lines.full.sizes], '1280x600: it says all it said, in letters as large');
    const roomier = await clear(1280, 650, false, 'with more height the box opens out again and moves up only as far as it needs');
    assert.ok(roomier.top < 338, `1280x650: above the stylesheet's 52% (${roomier.top})`);
    const still = await clear(1280, 800, false, 'a box that is clear is left alone');
    assert.equal(still.top, 416, "1280x800: where the stylesheet puts it, at 52%");

    // No room between the briefing and the list, even closed up: the box stays where it was, as it was
    await sized(1280, 600);
    await listFrom(await evaluate(() => document.getElementById('v30-cr-brief').getBoundingClientRect().bottom + 70));
    const stuck = await where();
    assert.deepEqual([stuck.top, stuck.right, stuck.compact, stuck.list], [312, 16, false, 1], `1280x600, a list too tall to clear under the briefing: left at 52%, not closed up (${JSON.stringify(stuck)})`);
    await listFrom(null);

    // An announcement that reaches under the box does not move it
    const quiet = await sized(761, 600);
    const said = await evaluate(() => {
        notification.style.transition = 'none';
        showNotification('DODGED HOSTILE CURVEBALL FLASH AND A LONG ANNOUNCEMENT AFTER IT! (Turned away) AND ANOTHER AS LONG AS THAT ONE, WORD FOR WORD, AFTER IT', 600000);
        notification.style.opacity = '1';
        hudScale.apply();
        const note = notification.getBoundingClientRect(), el = document.getElementById('v30-play'), play = el.getBoundingClientRect();
        return { top: Math.round(play.top), compact: el.classList.contains('v30-play-compact'), reaches: note.right > play.left && note.bottom > play.top };
    });
    assert.ok(said.reaches, `761x600: the long announcement reaches under the box (${JSON.stringify(said)})`);
    assert.deepEqual([said.top, said.compact], [quiet.top, quiet.compact], '761x600: the box does not move for an announcement');

    // A real kill line, gone after its own 4.8 s: the briefing narrows and widens again, the box stays put
    await sized(1280, 600);
    await evaluate(() => {
        window.__seen = { box: [], card: [] };
        addCustomKillFeedMessage('Alpha [Vandal] Bravo');
        const tick = () => {
            if (!window.__seen) return;
            const note = (list, v) => { if (list[list.length - 1] !== v) list.push(v); };
            const el = document.getElementById('v30-play'), r = el.getBoundingClientRect();
            if (document.querySelector('#kill-feed .kill-message')) window.__seen.fed = true;
            note(window.__seen.box, `${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.height)}`);
            note(window.__seen.card, Math.round(document.getElementById('v30-cr-brief').getBoundingClientRect().width));
            requestAnimationFrame(tick);
        };
        hudScale.apply();
        tick();
    });
    await page.waitForFunction(() => window.__seen.fed && !document.querySelector('#kill-feed .kill-message'), null, { timeout: 120000 });
    await page.waitForTimeout(1000);
    await frames(4);
    const seen = await evaluate(() => { const s = window.__seen; window.__seen = null; return s; });
    assert.ok(seen.card.length > 1, `1280x600: the briefing changed width as the line came and went (${seen.card})`);
    assert.equal(seen.box.length, 1, `1280x600: the box did not move (${seen.box.join(' then ')})`);

    // Pass after pass under reduced motion, whose 1 ms transition would otherwise have the closed up lines measured open
    await evaluate(() => V30.access.option('reducedMotion', 'on'));
    await sized(1280, 600);
    for (let pass = 1; pass <= 3; pass++) {
        await page.waitForTimeout(400);
        const at = await where();
        assert.deepEqual([at.bad, at.top, at.compact], [[], closed.top, true], `reduced motion, pass ${pass}: the box is where it was with motion (${JSON.stringify(at)})`);
    }
    await evaluate(() => V30.access.option('reducedMotion', 'off'));

    // With the ability explanations up (they sit above the list) the box stays where the stylesheet has it
    await evaluate(() => V30.access.option('abilityHints', 'on'));
    await page.waitForFunction(() => { const el = document.getElementById('v30a-abil'); return !!el && !el.hidden; }, null, { timeout: 60000 });
    const explained = await sized(1280, 600);
    assert.deepEqual([explained.top, explained.compact], [312, false], `1280x600, ability explanations up: left at 52% (${JSON.stringify(explained)})`);
    await evaluate(() => V30.access.option('abilityHints', 'off'));

    // A live round: the briefing has gone and the box is left on the list, at the edge, under the kill feed's column
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
    await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 180000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    await frames(4);
    const live = await sized(900, 561);
    assert.deepEqual([live.card, live.list, live.compact, live.right, live.top - live.under], [false, 1, false, 16, 0], `900x561, live round: the box is left where it was (${JSON.stringify(live)})`);

    // The next round's buy phase has no briefing: the box is taken off the list all the same
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 30; });
    // The pause after a round is 4.5 s, which a slow machine's round trips can outlast: a second push from here would then
    // end round 2's buy phase, and the wait would sit through whole rounds. So the pause is cut short and the buy phase
    // held from inside the page, in one wait that looks every frame
    await page.waitForFunction(() => {
        const now = performance.now();
        if (matchMode.phase === 'post') matchMode.phaseEndsAt = Math.min(matchMode.phaseEndsAt, now + 30);
        if (matchMode.phase !== 'buy' || matchMode.round !== 2) return false;
        matchMode.phaseEndsAt = now + 900000;
        return true;
    }, null, { timeout: 180000 });
    await tallest();
    const later = await clear(900, 561, true, 'the later buy phase has the box closed up and off the list');
    assert.deepEqual([later.card, later.top - later.under], [false, 0], `900x561, round 2: no briefing, the box under the kill feed's column (${JSON.stringify(later)})`);
    // and not into the kill feed's column where the list leaves no other room
    await listFrom(340);
    const low = await where();
    assert.deepEqual([low.top - low.under, low.compact, low.list], [0, false, 1], `900x561, round 2, a list too tall to clear: the box stays under the column (${JSON.stringify(low)})`);
    await listFrom(null);
    await evaluate(() => { V30.playbook.cancel(); matchMode.stop(); tacticalDirector.setGameMode('wave'); if (mainMenu.open) mainMenu.hide(); });
    await frames(4);
    await evaluate(() => tacticalDirector.setGameMode('tdm'));
    await frames(8);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now() + 900000; });
    await clean('tdm', ['#v30-md-tag', '#v25-hud', '#notification']);

    // Reduced motion leaves every element a 1 ms transition: the moved boxes are still measured where they are, pass after pass
    await g.size(960, 540);
    await frames(4);
    const places = async (motion) => {
        await evaluate((m) => V30.access.option('reducedMotion', m), motion);
        await fill();
        await frames(2);
        const seen = [];
        for (let i = 0; i < 3; i++) {
            await page.waitForTimeout(400);   // past the next pass
            const hud = await measure();
            assert.deepEqual(hud.bad, [], `reduced motion ${motion}, pass ${i + 1}`);
            seen.push(await evaluate(() => ['v30-md-tag', 'notification'].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top))));
        }
        return seen;
    };
    const moving = await places('off');
    assert.deepEqual(await places('on'), moving, 'reduced motion places them the same');
    await evaluate(() => V30.access.option('reducedMotion', 'off'));

    // A new announcement is placed as it appears, and keeps its place while it fades
    const fade = await evaluate(async () => {
        const n = document.getElementById('notification'), placed = () => [n.style.top, n.style.maxWidth];
        document.getElementById('v30-md-tag').classList.add('visible');
        showNotification('A second long announcement that needs the room under the mode tag as well', 60000);
        await null;   // the observer's turn, before any frame
        const shown = placed();
        n.style.opacity = '0';
        await new Promise((done) => setTimeout(done, 700));
        hudScale.apply();
        const faded = placed();
        n.style.opacity = '1';
        return { shown, faded };
    });
    assert.ok(fade.shown[0] !== '', `placed at once: ${fade.shown}`);
    assert.deepEqual(fade.faded, fade.shown, 'it does not jump while it fades');

    // With room again everything is back where the stylesheet puts it
    await g.size(1920, 1080);
    await frames(8);
    assert.deepEqual(await evaluate(() => ['v30-md-tag', 'notification'].map((id) => document.getElementById(id).style.top + document.getElementById(id).style.maxWidth)), ['', ''], 'nothing stays moved');

    // The 'large' HUD preset in a small window: the health panel steps over the ability bar, its low-health badge with it
    await g.size(900, 600);
    await evaluate(() => {
        V30.access.hud.preset('large'); agentSystem.reynaDismissUntil = 1e12; game.health = 15; tacticalDirector.updateVitalsHUD();
        V30.comms.say({ who: V25.ai.v30.state().blue.find((a) => a.kind === 'ally'), text: 'Execute A, go!', kind: 'info', priority: 3, v25: true });
    });
    await page.waitForTimeout(700);
    await frames(6);
    const large = await evaluate((s) => __ui.overlaps(s), ['.vitals-panel', '#ability-bar', '.ammo-display', '#weapon-selector', '#controls-hint-pill', '#fps-display', '#minimap-container', '#v30a-lowhp', '#v30-captions']);
    assert.ok(large.seen.includes('.vitals-panel') && large.seen.includes('#ability-bar'), `large preset: up (${large.seen})`);
    assert.deepEqual(large.bad, [], "the 'large' preset at 900x600");
    await g.shot('large-900x600');
    await evaluate(() => V30.access.hud.preset('default'));

    // A mouse click on a player's name on the result board opens that profile
    await g.size(1280, 720);
    await evaluate(() => { tacticalDirector.setGameMode('match'); });
    await frames(4);
    await page.waitForFunction(() => matchMode.phase === 'buy', null, { timeout: 180000 });
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 180000 });
    await evaluate(() => { matchMode.us = matchMode.cfg.winTarget - 1; matchMode.endRound(true, 'TEST', performance.now()); });
    for (let i = 0; i < 200 && await evaluate(() => matchMode.phase) !== 'over'; i++) {
        await evaluate(() => { matchMode.phaseEndsAt = performance.now(); replayDirector.stop(); });
        await frames(2);
    }
    await page.waitForFunction(() => !!document.querySelector('#match-result.visible .v25-board [data-v26-profile]'), null, { timeout: 180000 });
    await frames(6);
    const name = await evaluate(() => {
        const el = document.querySelector('#match-result .v25-board [data-v26-profile]');
        el.scrollIntoView({ block: 'center' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    // a real pointer lock would have taken this click for the element holding it
    assert.equal(await evaluate(() => !!document.pointerLockElement), false, 'the result has let go of the mouse');
    await page.mouse.click(name.x, name.y);
    await frames(4);
    assert.equal(await evaluate(() => document.getElementById('v26-profile-modal').classList.contains('open')), true, 'a click on a name opens the profile');
    assert.deepEqual(errors, []);
});

// In the page: the six lines a split with one refusal puts on the radio, said once and kept as markup (a line lasts
// about five seconds, and a frame here can take longer than that)
function sayRadio() {
    for (const [who, text] of [['YOU', 'B SPLIT'], ['SilentLurk', "Let's go, MID COURTYARD!"], ['Terra_Vand', 'Alright, B MAIN is mine.'],
        ['Dagger_Dusk', 'Copy: taking CISTERN.'], ['Spike_Flar', 'Copy, B MAIN.'], ['Spike_Flar', "Can't: my kit has no flash."]]) {
        V30.comms.say({ who, text, kind: 'info', priority: 3, v25: true });
    }
    window.__radio = Array.from(document.querySelectorAll('#v30-captions .v30-line'), (l) => l.outerHTML);
}
// In the page: what an execute with empty kits puts on the radio, in the game's own words. Lines this long wrap where the
// ones above hardly do; the last three are the reasons
function sayExecute() {
    V30.comms.hush();
    document.getElementById('v30-captions').innerHTML = '';
    for (const [who, text, kind, priority] of [['YOU', 'A EXECUTE', 'plan', 3], ['SilentLurk', 'Fine. A SITE.', 'ack', 1], ['Dagger_Dusk', 'Copy: taking SPICE HALL.', 'ack', 1],
        ['Terra_Vand', 'Negative: already used DARK COVER.', 'refuse', 2], ['SilentLurk', 'Love to. My kit has no flash.', 'refuse', 2], ['Dagger_Dusk', 'Negative: no money for INCENDIARY.', 'refuse', 2]]) {
        V30.comms.say({ who, text, kind, priority, v25: true });
    }
    window.__radio = Array.from(document.querySelectorAll('#v30-captions .v30-line'), (l) => l.outerHTML);
}
// In the page: those lines put back and measured in one task. long: words added to each, to overfill the box
function radioNow(long) {
    hudScale.apply();
    const box = document.getElementById('v30-captions');
    box.innerHTML = __radio.join('');
    if (long) for (const l of box.children) l.firstElementChild.insertBefore(document.createTextNode(long), l.firstElementChild.lastChild);
    const r = box.getBoundingClientRect(), cx = innerWidth / 2, cy = innerHeight / 2;
    // (a line squeezed shut to make room for another lies inside the box, but its words do not)
    const whole = (l) => { const q = l.getBoundingClientRect(); return l.scrollHeight <= l.clientHeight + 1 && q.top >= r.top - 0.5 && q.bottom <= r.bottom + 0.5 && q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight; };
    const over = (sel) => { const q = document.querySelector(sel).getBoundingClientRect(); return Math.min(r.right, q.right) - Math.max(r.left, q.left) > 1 && Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top) > 1; };
    return {
        lines: box.children.length, whole: Array.from(box.children).filter(whole).length, newest: whole(box.lastElementChild), shown: Array.from(box.children, whole),
        // the default crosshair reaches about 16 px each way from the centre
        onCrosshair: r.right > cx - 15 && r.left < cx + 15 && r.bottom > cy - 15 && r.top < cy + 15,
        under: ['#ability-bar', '.vitals-panel', '#v30-play'].filter(over), box: [r.left, r.top, r.right, r.bottom].map(Math.round)
    };
}

test('Radio captions: clear of the crosshair at short and narrow windows, all six lines of a split call where there is room', { timeout: 900000 }, async () => {
    const g = await open({ viewport: { width: 844, height: 390 } });
    const { page, errors, frames, evaluate } = g;
    // A career match, for its briefing card (the card's 45 s removal is held off: frames are slow here)
    await evaluate(() => {
        const later = window.setTimeout;
        window.setTimeout = (fn, ms, ...rest) => (ms === 45000 ? 0 : later(fn, ms, ...rest));
        controlsHelp.set(false);
        V30.career.create({ slot: 1, name: 'Ashfall', role: 'DUELIST', agent: 'jett', region: 'north', path: 'player', difficulty: 'rookie', format: 'short', seed: 12345 });
        V30.career.accept(V30.career.offers()[0].id);
        V30.career.playFixture();
    });
    await page.waitForFunction(() => matchMode.active && matchMode.phase === 'buy', null, { timeout: 180000 });
    await evaluate(() => {
        matchMode.phaseEndsAt = performance.now() + 900000;
        document.querySelectorAll('.v26-banner, .v26-overlay').forEach((e) => e.classList.remove('open'));
        const intro = document.querySelector('#v30-bc-intro .v30-bc-go');
        if (intro) intro.click();
    });
    await frames(4);
    await evaluate(sayRadio);
    // Before any call the play panel holds only its hint, which the full briefing card can push down beside the box
    await g.size(1024, 500);
    await evaluate(() => V30.access.hud.preset('large'));
    await frames(3);
    assert.ok(await evaluate(() => !!document.querySelector('#v30-play.on .v30-hint') && !document.querySelector('#v30-play .v30-mate')), 'the hint alone');
    const hint = await evaluate(radioNow, '');
    assert.deepEqual(hint.under.filter((x) => x !== '#ability-bar'), [], `1024x500 large preset, no play: on neither the health panel nor the hint (${hint.box})`);
    await evaluate(() => V30.access.hud.preset('default'));
    await g.size(844, 390);
    // and the play panel up, as after a split call: the box must stay clear of it too
    assert.equal(await evaluate(() => V30.playbook.call('split:B').ok), true, 'the call goes out');
    await frames(3);
    assert.ok(await evaluate(() => document.getElementById('v30-play').getBoundingClientRect().height > 0), 'the play panel is up');
    const at = async (w, h, long) => { await g.size(w, h); return evaluate(radioNow, long || ''); };
    const readable = async (w, h, what) => {
        const m = await at(w, h);
        assert.equal(m.onCrosshair, false, `${w}x${h} ${what}: the radio box is clear of the crosshair (${m.box})`);
        assert.deepEqual([m.lines, m.whole], [6, 6], `${w}x${h} ${what}: all six lines can be read (${m.box})`);
        if (w >= 844) assert.deepEqual(m.under, [], `${w}x${h} ${what}: and lie on no health, ability or play panel (${m.box})`);
    };
    // phones on their side and upright, short desktop windows, both sides of the 560 px and 660 px steps, a usual one
    const WINDOWS = [[640, 360], [844, 360], [667, 375], [844, 390], [932, 430], [844, 480], [1280, 540], [844, 560], [844, 561],
        [360, 640], [640, 561], [390, 720], [480, 720], [660, 720], [661, 720], [1280, 720]];
    for (const card of ['with the briefing card', 'without it']) {
        assert.equal(await evaluate(() => !!document.getElementById('v30-cr-brief')), card === 'with the briefing card', card);
        for (const [w, h] of WINDOWS) await readable(w, h, card);
        await evaluate(() => { const c = document.getElementById('v30-cr-brief'); if (c) c.remove(); });
    }
    // as a touch screen has it
    await evaluate(() => document.body.classList.add('touch-ui'));
    for (const [w, h] of [[844, 390], [390, 720]]) await readable(w, h, 'touch');
    await evaluate(() => document.body.classList.remove('touch-ui'));
    // Far more than six short lines: the box still stops short of the crosshair, and the newest line is the one kept
    for (const [w, h] of [[844, 390], [390, 360], [390, 720], [1280, 720]]) {
        const m = await at(w, h, 'Negative, I cannot make that one: not enough credits and no charge of any kind left. ');
        assert.deepEqual([m.onCrosshair, m.newest], [false, true], `${w}x${h} long lines (${m.box})`);
    }
    // The 'large' HUD preset enlarges the box by a quarter, and the health panel by a fifth; the captions' own size goes to
    // 150 %. The widening on a short window has to leave both the health panel and the play panel clear. (The ability bar,
    // enlarged too, reaches a few pixels up under the foot of the box there: not checked here)
    for (const captions of [125, 150]) {
        await evaluate((s) => { V30.access.hud.preset('large'); V30.access.hud.set('captions', { s }); }, captions);
        for (const [w, h] of [[844, 360], [844, 390], [844, 540], [915, 412], [932, 430], [960, 450], [1024, 560], [390, 720], [720, 720], [1280, 720]]) {
            const m = await at(w, h), what = `${w}x${h} large preset, captions ${captions} % (${m.box})`;
            assert.deepEqual([m.onCrosshair, m.newest], [false, true], what);
            if (h >= 540 && captions === 125) assert.equal(m.whole, 6, `${what}: all six lines`);
            if (w >= 844 && h <= 560) assert.deepEqual(m.under.filter((x) => x !== '#ability-bar'), [], `${what}: on no health or play panel`);
        }
    }
    // Where six do not fit, a teammate's reason for not going is not cut for lines that matter less, however many follow it
    await evaluate(() => {
        V30.access.hud.preset('large');
        window.__split = __radio;
        const reason = __radio[5].replace('data-kind="info"', 'data-kind="refuse"');
        window.__radio = [__radio[0], __radio[1], reason, __radio[2], __radio[3], __radio[4]];
    });
    const few = await at(568, 320);
    assert.ok(few.whole < 6, `568x320 large preset: not all six fit (${few.box})`);
    assert.deepEqual([few.shown[2], few.shown[5]], [true, true], `the reason and the newest line can be read (${few.shown})`);
    const rest = few.shown.filter((v, i) => i !== 2);
    assert.deepEqual(rest, rest.slice().sort(), `and of the rest the oldest go first (${few.shown})`);
    await evaluate(() => { window.__radio = __split; V30.access.hud.preset('default'); });
    // Real lines, short windows. Clearing the health and play panels narrows the box, so it closes its lines up: all three
    // reasons stay readable, and on the large layout at least one line besides them does (two with a narrow font)
    await evaluate(sayExecute);
    assert.ok(await evaluate(() => !!document.querySelector('#v30-play .v30-mate')), 'the play panel lists the teammates');
    const captionsAt = (s) => evaluate((s) => { V30.access.hud.preset('default'); V30.access.hud.set('captions', { s }); }, s);
    for (const [w, h, set, least] of [[844, 390, 'large', 4], [812, 375, 150, 3]]) {
        if (set === 'large') await evaluate(() => V30.access.hud.preset('large'));
        else await captionsAt(set);
        const m = await at(w, h), what = `${w}x${h} real lines, ${set === 'large' ? 'large preset' : `captions ${set} %`} (${m.box}: ${m.shown})`;
        assert.deepEqual(m.shown.slice(3), [true, true, true], `${what}: the three reasons can be read`);
        assert.ok(m.whole >= least, `${what}: at least ${least} lines can be read`);
        assert.deepEqual(m.under.filter((x) => x !== '#ability-bar'), [], `${what}: on no health or play panel`);
    }
    // The box is left as wide as it would be by itself where narrowing would not be enough to clear the panels, and when
    // the captions are made smaller
    for (const [w, h, s] of [[667, 375, 150], [844, 390, 80]]) {
        await captionsAt(s);
        const m = await at(w, h), own = Math.max(290, Math.min(460, w - 488)) * s / 100;
        assert.ok(Math.abs(m.box[2] - m.box[0] - own) <= 2, `${w}x${h} captions ${s} %: ${own} px wide (${m.box})`);
    }
    // With no play on the panel there is nothing to clear at the right but the weapon list: the box keeps its width there
    // too, moved off the health panel
    assert.equal(await evaluate(() => V30.playbook.cancel().ok), true, 'the play is called off');
    await page.waitForFunction(() => !document.querySelector('#v30-play .v30-mate'), null, { timeout: 60000 });
    await evaluate(() => V30.access.hud.preset('large'));
    const alone = await at(844, 390);
    assert.ok(Math.abs(alone.box[2] - alone.box[0] - 445) <= 2, `844x390 large preset, no play: 445 px wide (${alone.box})`);
    assert.deepEqual([alone.whole, alone.under.filter((x) => x !== '#ability-bar')], [6, []], `844x390 large preset, no play: all six lines, off the health panel (${alone.box})`);
    await evaluate(() => { window.__radio = __split; V30.access.hud.preset('default'); });
    // The detailed FPS readout with its graph puts the box's top low: it stays on the window, all six lines on it
    await evaluate(() => { game.userSettings.fpsDisplayMode = 'detailed'; game.userSettings.showSparkline = true; settingsManager.applyHudVisibility(); });
    for (const [w, h] of [[1024, 561], [1024, 600], [1280, 600]]) {
        const m = await at(w, h);
        assert.deepEqual([m.onCrosshair, m.lines, m.whole], [false, 6, 6], `${w}x${h} detailed readout and graph (${m.box})`);
    }
    await evaluate(() => { game.userSettings.fpsDisplayMode = 'compact'; game.userSettings.showSparkline = false; settingsManager.applyHudVisibility(); });
    // Calls in a live round use the same box
    await g.size(844, 390);
    await evaluate(() => { matchMode.phaseEndsAt = performance.now(); });
    await page.waitForFunction(() => matchMode.phase === 'live', null, { timeout: 180000 });
    await evaluate(() => { document.getElementById('v30-captions').innerHTML = ''; });
    await evaluate(sayRadio);
    await readable(844, 390, 'in a live round');
    await g.shot('radio-844x390');
    assert.deepEqual(errors, []);
});

test('The stylesheet learns what is on screen from classes on <body>, not from body:has()', { timeout: 600000 }, async () => {
    const g = await open({ menu: false });
    const { errors, evaluate } = g;
    // Asked of the body, :has() had every HUD change restyle the HUD, partly inside animate(): about 1 ms a frame
    assert.deepEqual(await evaluate(() => {
        const bad = [];
        const walk = (owner) => {
            for (const r of owner.cssRules) {
                if (r.selectorText === undefined) { if (r.cssRules) walk(r); } else if (/(^|,)\s*(body|html|:root|#ui-root)[^\s,>+~]*:has\(/.test(r.selectorText)) bad.push(r.selectorText);
            }
        };
        for (const sheet of document.styleSheets) walk(sheet);
        return bad;
    }), [], 'no rule asks :has() of the page, the body or the HUD root');
    // What the classes are for: the announcement under the MVP card, the HUD put away behind the result screen
    const look = () => evaluate(() => {
        const said = document.getElementById('notification'), up = document.body.classList;
        said.style.top = '';
        return {
            mvp: up.contains('v30-has-mvp'), result: up.contains('v30-has-result'),
            underCard: Math.abs(parseFloat(getComputedStyle(said).top) - (0.09 * innerHeight + 196) / hudScale.value()) < 1,
            radar: getComputedStyle(document.getElementById('minimap-container')).visibility
        };
    });
    const none = { mvp: false, result: false, underCard: false, radar: 'visible' };
    assert.deepEqual(await look(), none);
    await evaluate(() => replayDirector.showMvp('<b>MVP</b>', 600000));
    assert.deepEqual(await look(), { mvp: true, result: false, underCard: true, radar: 'visible' });
    await evaluate(() => replayDirector.mvpEl.classList.remove('visible'));
    assert.deepEqual(await look(), none);
    await evaluate(() => { tacticalDirector.setGameMode('match'); matchMode.finish(performance.now()); });
    assert.deepEqual(await look(), { mvp: false, result: true, underCard: false, radar: 'hidden' });
    await evaluate(() => matchMode.hideOverlay());
    assert.deepEqual(await look(), none);
    assert.deepEqual(errors, []);
});
