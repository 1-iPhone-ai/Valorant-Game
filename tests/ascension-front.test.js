// Ascension front door and long sessions (V3.0 BLOCK MODES, ACCESS, AIMIND): from a fresh start a 5v5 Match is one
// press of QUICK PLAY and a lock-in (by controller and by keyboard); the next visit offers the mode last picked; the "NEW HERE" tour is offered only to
// someone without a saved profile; a benchmark's match plays without AI Mind.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { bootStandIn: boot, closeBrowser } = require('./harness');
const { seedProfile, LEGACY } = require('./fixtures/profiles');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const SIZES = [[1280, 720], [1920, 1080], [2560, 1080], [900, 600]];
const SHOTS = process.env.FRONT_SHOTS || '';

// Also draws the 3D scene at a quarter of the resolution each way (not for screenshots): under software rendering that
// is most of a frame, and a click waits on frames. A slow runner then gets the longer default too
const booted = async (page) => {
    page.setDefaultTimeout(180000);
    await page.waitForFunction(() => window.perfTelemetry && perfTelemetry.programWatermark > 0 && V26.competitive.state().booted, null, { timeout: 180000 });
    if (!SHOTS) await page.evaluate(() => {
        if (renderer.v30Small) return;
        const set = renderer.setPixelRatio.bind(renderer), now = renderer.getPixelRatio();
        renderer.setPixelRatio = (ratio) => set(ratio * 0.25);
        renderer.setPixelRatio(now);
        renderer.v30Small = true;
    });
};
// What the start screen says QUICK PLAY will do
const front = (g) => g.evaluate(() => ({
    sub: document.querySelector('#main-menu [data-act="play"]').dataset.sub,
    mode: document.getElementById('mm-mode-val').textContent,
    selected: Array.from(document.querySelectorAll('#main-menu .mm-mode.selected')).map((b) => b.dataset.mode)
}));
const playing = (g) => g.evaluate(() => {
    const s = V25.ai.v30.state();
    return { mode: currentModeId(), match: matchMode.active, ranked: matchMode.active && matchMode.ranked, squad: s.active,
        blue: s.actors.filter((a) => a.team === 'blue').length, red: s.actors.filter((a) => a.team === 'red').length };
});
const SQUAD_MATCH = { mode: 'match', match: true, ranked: false, squad: true, blue: 5, red: 5 };
async function lockIn(g) {
    await g.page.click('#agent-picker-lock-btn');
    await g.page.waitForFunction(() => !mainMenu.open, null, { timeout: 120000 });
    await g.frames(3);
}
// A standard pad in place of navigator.getGamepads(); __tap(i) is one press seen by one rendered frame (A 0, Y 3)
function fakePad() {
    const pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) };
    const press = (i, on) => { pad.buttons[i].pressed = on; pad.buttons[i].value = on ? 1 : 0; };
    const after = (f, then) => requestAnimationFrame(() => (frameIndex > f ? then() : after(f, then)));
    window.__tap = (i) => new Promise((done) => { press(i, true); after(frameIndex, () => { press(i, false); after(frameIndex, done); }); });
    navigator.getGamepads = () => [pad, null, null, null];
}

// The start screen as it is: both main buttons whole, on screen and uncovered, and the tour's card clear of them
const clearness = (g) => g.evaluate(() => {
    const out = [], box = (el) => el.getBoundingClientRect();
    const card = document.getElementById('v30a-card');
    for (const act of ['play', 'hq']) {
        const el = document.querySelector(`#main-menu [data-act="${act}"]`), r = box(el);
        if (r.left < 0 || r.top < 0 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) out.push(`${act} off screen`);
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) out.push(`${act} text cut off`);
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!hit || !(hit === el || el.contains(hit))) out.push(`${act} covered`);
        if (card && !card.hidden) {
            const c = box(card);
            if (c.left < r.right && r.left < c.right && c.top < r.bottom && r.top < c.bottom) out.push(`card over ${act}`);
        }
    }
    return out;
});

test('a fresh start: QUICK PLAY and a lock-in are a 5v5 Match with your squad, career untouched; the next visit offers the last mode picked', { timeout: 900000 }, async () => {
    const g = await boot({ file: GAME, menu: true, quality: 'low', viewport: { width: 1280, height: 720 }, initScript: fakePad });
    const { page, evaluate, frames, errors } = g;
    await booted(page);

    for (const [width, height] of SIZES) {
        await page.setViewportSize({ width, height });
        await frames(3);
        assert.deepEqual(await clearness(g), [], `${width}x${height}`);
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/front-${width}x${height}.png` });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    await frames(3);

    const first = await front(g);
    assert.match(first.sub, /^5V5 MATCH · .+ · choose your agent$/);
    assert.deepEqual([first.mode, first.selected], ['MATCH', ['match']]);
    // By controller alone: A on QUICK PLAY (the first press may only take the focus), Y locks the agent in
    for (let i = 0; i < 3 && !(await evaluate(() => game.agentPickerOpen)); i++) await evaluate(() => __tap(0));
    await page.waitForFunction(() => game.agentPickerOpen, null, { timeout: 60000 });
    await frames(3);
    await evaluate(() => __tap(3));
    await page.waitForFunction(() => !mainMenu.open, null, { timeout: 120000 });
    await frames(3);
    assert.deepEqual(await playing(g), SQUAD_MATCH);
    assert.deepEqual(await evaluate(() => [V30.career.active(), [1, 2, 3].filter((n) => localStorage.getItem(`valorant_v30_career${n}`) !== null)]), [null, []], 'no career was made');

    // Wave stays one pick away, and is what the next visit offers
    await evaluate(() => mainMenu.show('pause'));
    await page.click('#main-menu [data-act="modes"]');
    await page.click('#main-menu [data-mode="wave"]');
    await page.click('#main-menu [data-act="play"]');
    await frames(3);
    assert.deepEqual(await evaluate(() => [currentModeId(), matchMode.active]), ['wave', false]);

    await page.reload();
    await booted(page);
    await frames(3);
    const second = await front(g);
    assert.match(second.sub, /^WAVE · .+ · choose your agent$/);
    assert.deepEqual([second.mode, second.selected], ['WAVE', ['wave']]);
    await evaluate(() => document.querySelector('#main-menu [data-act="play"]').focus());
    await page.keyboard.press('Enter');
    await lockIn(g);
    assert.deepEqual(await evaluate(() => [currentModeId(), matchMode.active]), ['wave', false]);

    // A pick made on the start screen is kept too; Ranked never is (a quick button must not stake a rating)
    await page.reload();
    await booted(page);
    await page.click('#main-menu [data-act="modes"]');
    await page.click('#main-menu [data-mode="retake"]');
    await page.click('#main-menu [data-act="modes"]');
    await page.click('#main-menu [data-mode="ranked"]');
    assert.match((await front(g)).sub, /^RANKED 2\.0 · /, 'this visit plays what was just picked');
    await page.reload();
    await booted(page);
    await frames(3);
    assert.equal((await front(g)).mode, 'RETAKE');
    assert.deepEqual(errors, []);
});

test('the NEW HERE tour is offered to someone new, not to someone with a saved profile', { timeout: 900000 }, async () => {
    const offered = async (g) => {
        await g.frames(3);
        return g.evaluate(() => { const c = document.getElementById('v30a-card'); return !!c && !c.hidden && getComputedStyle(c).display !== 'none'; });
    };
    let g = await boot({ file: GAME, menu: true, quality: null });
    assert.equal(await offered(g), true, 'a first visit');
    // The first boot writes an untouched progression record: looking and leaving does not make a player old
    assert.equal(await g.evaluate(() => localStorage.getItem('valorant_v17_progression') !== null), true);
    await g.page.reload();
    await booted(g.page);
    assert.equal(await offered(g), true, 'a second visit with nothing played or changed');

    const seed = (entries) => { for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v); };
    const known = {
        'a profile an older build wrote': [seedProfile, LEGACY],
        'progression earned before': [seed, { valorant_v17_progression: JSON.stringify({ level: 3, xp: 10, totalXp: 2400, stats: { matches: 4 } }) }],
        'settings from a build before the tour': [seed, { valorant_v16_user_settings: JSON.stringify({ sensitivity: 1.4 }) }],
        'saving switched off by hand': [seed, { valorant_v16_ls_consent: 'false' }]
    };
    for (const [who, [initScript, initArg]] of Object.entries(known)) {
        g = await boot({ file: GAME, menu: true, quality: null, initScript, initArg });
        assert.equal(await offered(g), false, who);
        assert.deepEqual(g.errors, [], who);
    }
    // The older build's settings are that player's only sign, and this visit's first save rewrites them: still not offered
    const once = (entries) => {
        if (sessionStorage.getItem('front-seed')) return;
        sessionStorage.setItem('front-seed', '1');
        for (const [k, v] of Object.entries(entries)) localStorage.setItem(k, v);
    };
    g = await boot({ file: GAME, menu: true, quality: null, initScript: once, initArg: known['settings from a build before the tour'][1] });
    await booted(g.page);
    assert.equal(await offered(g), false);
    await g.page.click('#main-menu [data-act="modes"]');
    await g.page.click('#main-menu [data-mode="retake"]');
    assert.ok(await g.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('valorant_v16_user_settings'))).length > 1), 'the visit saved settings');
    await g.page.reload();
    await booted(g.page);
    assert.equal(await offered(g), false, 'on the next visit too');
    // Asked for, the tour still opens
    await g.evaluate(() => V30.access.onboarding.open());
    assert.equal(await g.evaluate(() => V30.access.onboarding.step()), 0);
});

test('a V27 benchmark match plays without AI Mind, so its work is as before; your own next match has it', { timeout: 900000 }, async () => {
    const g = await boot({ file: GAME, quality: 'low' });
    const { page, evaluate, frames, errors } = g;
    await booted(page);
    const r = await evaluate(async () => {
        const seen = [];
        V30.on('frame', () => { if (V27.bench.running && matchMode.active) seen.push([V25.ai.v30.state().active, !!V25.ai.v30.state().split, V30.aimind.active()]); });
        const res = await V27.bench.runScenario({ map: 'ascent', scenario: 'live_5v5', quality: 'low', durationSec: 1, warmupSec: 0.5 });
        return { ok: res.ok, frames: seen.length, squad: seen.filter((s) => s[0]).length, split: seen.filter((s) => s[1]).length, minds: seen.filter((s) => s[2]).length };
    });
    assert.equal(r.ok, true);
    assert.ok(r.frames > 0 && r.squad === r.frames, `the benchmark played a squad match: ${JSON.stringify(r)}`);
    assert.deepEqual([r.split, r.minds], [0, 0], 'no per-team random streams and no minds during the run');
    await evaluate(() => tacticalDirector.setGameMode('match'));
    await frames(3);
    assert.deepEqual(await evaluate(() => [V25.ai.v30.state().active, !!V25.ai.v30.state().split, V30.aimind.active()]), [true, true, true]);
    assert.deepEqual(errors, []);
});
