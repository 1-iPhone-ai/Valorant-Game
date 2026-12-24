// A long session on the built APEXIS drill: seeded random play with restarts and arena switches.
// After every round it records live resource counts, sound voices and the JavaScript heap (after a
// forced collection) to tests/out/apexis/soak.jsonl, and fails if counts change, errors appear or
// anything but the page itself is requested.
//
//   node tests/tools/apexis-soak.js [minutes]
//
// Headless Chromium draws in software: the frame times it notes say nothing about real hardware.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { boot, closeBrowser, ROOT } = require('../apexis-harness.js');

const MINUTES = Number(process.argv[2]) || 20;
const LOG = path.join(ROOT, 'tests', 'out', 'apexis', 'soak.jsonl');

let seed = 41;
const random = () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (list) => list[Math.floor(random() * list.length)];

async function main() {
    const game = await boot({ viewport: { width: 640, height: 360 } });
    const { page, errors, requests } = game;
    await page.evaluate(() => {
        window.soakFrames = [];
        let last = performance.now();
        const note = (now) => { window.soakFrames.push(now - last); last = now; requestAnimationFrame(note); };
        requestAnimationFrame(note);
    });
    const cdp = await page.context().newCDPSession(page);
    fs.mkdirSync(path.dirname(LOG), { recursive: true });
    fs.writeFileSync(LOG, '');

    const state = () => page.evaluate(() => window.apexisTest.state);
    const wait = (ms) => page.waitForTimeout(ms);
    const click = (label) => page.locator('#menu button', { hasText: label }).first().click();
    const focused = () => page.evaluate(() => document.activeElement.textContent.trim());

    /** From wherever the game is, into a drill that is playing. */
    async function toPlaying() {
        for (let i = 0; i < 12; i++) {
            const now = await state();
            if (now === 'playing') return;
            if (now === 'paused') await page.keyboard.press('KeyP');
            else if (now === 'results') { await wait(900); await click('Restart'); } // input is ignored at first
            else if (now === 'inspector' || now === 'replay') await page.keyboard.press('Escape');
            else await page.keyboard.press('Enter');
            await wait(400);
        }
        throw new Error(`stuck in ${await state()}`);
    }

    async function play(ms) {
        const until = Date.now() + ms;
        while (Date.now() < until && (await state()) === 'playing') {
            const what = random();
            if (what < 0.3) {
                const key = pick(['KeyW', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
                await page.keyboard.down(key);
                await wait(150 + random() * 900);
                await page.keyboard.up(key);
            } else if (what < 0.55) await page.mouse.move(120 + random() * 400, 120 + random() * 120, { steps: 4 });
            else if (what < 0.82) {
                const button = what < 0.75 ? 'left' : 'right'; // fire, or aim down sights
                await page.mouse.down({ button });
                await wait(30 + random() * 700);
                await page.mouse.up({ button });
            } else if (what < 0.88) await page.keyboard.press('KeyR');
            else if (what < 0.93) await page.keyboard.press('Space');
            else if (what < 0.97) {
                await page.keyboard.down('KeyC');
                await wait(200 + random() * 800);
                await page.keyboard.up('KeyC');
            } else await page.keyboard.press(pick(['F3', 'F4']));
            await wait(30);
        }
    }

    /** Back to the title, over to the other arena. */
    async function switchArena() {
        const results = (await state()) === 'results';
        if (results) await wait(900);
        await click(results ? 'Title screen' : 'Quit to title');
        await wait(500);
        const before = await page.evaluate(() => window.apexisTest.scenario.id);
        for (let i = 0; i < 6 && !(await focused()).startsWith('Arena'); i++) await page.keyboard.press('ArrowUp');
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('ArrowDown'); // back to Start
        if (await page.evaluate(() => window.apexisTest.scenario.id) === before) throw new Error('the arena did not switch');
    }

    const measure = () => page.evaluate(() => {
        const a = window.apexisTest, s = a.device.stats, frames = window.soakFrames.splice(0).sort((x, y) => x - y);
        return {
            arena: a.scenario.id,
            resources: { buffers: s.buffers, textures: s.textures, pipelines: s.pipelines, bindGroups: s.bindGroups,
                bufferBytes: s.bufferBytes, textureBytes: s.textureBytes, listeners: a.scope.size,
                hud: document.getElementById('hud').getElementsByTagName('*').length, dom: document.getElementsByTagName('*').length },
            voices: a.audio.live,
            frameMedianMs: Math.round(frames[Math.floor(frames.length / 2)] || 0),
            framesOver250Ms: frames.filter((t) => t > 250).length,
        };
    });

    const started = Date.now();
    const rows = [];
    while (Date.now() - started < MINUTES * 60000) {
        const round = rows.length + 1;
        await toPlaying();
        await play(15000 + random() * 15000);
        const during = await measure();
        if ((await state()) === 'playing') await page.keyboard.press('KeyP');
        await wait(300);
        const how = round % 5 === 0 ? 'switch arena' : round % 5 === 2 ? 'restart' : 'resume';
        if (how === 'switch arena') await switchArena();
        else if (how === 'restart' && (await state()) === 'paused') await click('Restart');
        await toPlaying();
        await wait(1500);
        await page.keyboard.press('KeyP');
        await wait(1200);
        const rest = await measure(); // paused, a moment into the drill: the same point every round
        await cdp.send('HeapProfiler.collectGarbage');
        const heapMB = +((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576).toFixed(2);
        rows.push({ round, how, heapMB, ...rest, played: { frameMedianMs: during.frameMedianMs, framesOver250Ms: during.framesOver250Ms } });
        fs.appendFileSync(LOG, `${JSON.stringify(rows[rows.length - 1])}\n`);
        await page.keyboard.press('KeyP');
    }
    await game.close();

    const problems = [...errors.slice(0, 5)];
    if (requests.length !== 1) problems.push(`requested: ${requests.join(', ')}`);
    for (const arena of new Set(rows.map((r) => r.arena))) {
        const mine = rows.filter((r) => r.arena === arena);
        const sets = new Set(mine.map((r) => JSON.stringify(r.resources)));
        if (sets.size !== 1) problems.push(`${arena}: resource counts changed: ${[...sets].join(' then ')}`);
        console.log(`${arena}: ${mine.length} rounds, heap ${Math.min(...mine.map((r) => r.heapMB))}–${Math.max(...mine.map((r) => r.heapMB))} MB, `
            + `resources ${[...sets][0]}`);
    }
    console.log(`heap by round, MB: ${rows.map((r) => r.heapMB).join(' ')}`);
    if (problems.length) {
        console.error(`FAILED\n${problems.join('\n')}`);
        process.exitCode = 1;
    } else console.log(`passed: ${rows.length} rounds in ${MINUTES} minutes, no errors, nothing requested but the page`);
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closeBrowser);
