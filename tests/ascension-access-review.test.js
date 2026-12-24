// Ascension ACCESS, review regressions: what reduced motion must not shorten, captions that must not say more than the
// sound does, team marks, HUD parts that fill up after they were moved, and input under the menus and overlays.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./harness');

after(closeBrowser);

const GAME = 'game/valorant-fps.html';
const open = async (options) => {
    const g = await boot(Object.assign({ file: GAME, quality: 'low', viewport: { width: 1280, height: 720 } }, options));
    await g.page.waitForFunction(() => V26.competitive.state().booted, null, { timeout: 180000 });
    return g;
};
// A match with a long buy phase and nobody able to hurt the player
async function openMatch(options) {
    const g = await open(options);
    await g.evaluate(() => { game.userSettings.breakables = false; tacticalDirector.setGameMode('match'); });
    await g.frames(4);
    await g.evaluate(() => { agentSystem.reynaDismissUntil = 1e12; matchMode.phaseEndsAt = performance.now() + 900000; });
    return g;
}

test('Reduced motion keeps the flash fade, the reload bar and the damage arc at their real length', { timeout: 600000 }, async () => {
    const { page, errors, frames, evaluate } = await openMatch();
    await evaluate(() => { V30.access.option('reducedMotion', 'on'); const w = game.weapons[game.activeWeapon]; w.ammo = w.maxAmmo - 1; });
    await frames(2);
    await page.keyboard.press('r');
    const timers = await evaluate(async () => {
        agentSystem.triggerScreenWash('rgba(255, 251, 235, 0.78)', 620);
        tacticalDirector.spawnDamageArc({ x: characterController.position.x + 8, y: 1.7, z: characterController.position.z });
        const wash = getComputedStyle(agentSystem._washEl).transitionDuration;
        const reload = [game.reloading, getComputedStyle(document.getElementById('reload-progress')).transitionDuration, game.weapons[game.activeWeapon].reloadTime];
        await new Promise((r) => setTimeout(r, 330));
        const arc = document.querySelector('.damage-arc');
        return { wash, reload, arc: arc ? getComputedStyle(arc).transitionDuration : 'no arc', hud: getComputedStyle(document.getElementById('ability-bar')).transitionDuration };
    });
    assert.equal(timers.wash, '0.62s', 'the flash fades as long as it did');
    assert.deepEqual([timers.reload[0], parseFloat(timers.reload[1])], [true, timers.reload[2]], 'the reload bar fills over the reload');
    assert.equal(timers.arc, '0.45s', 'the damage arc keeps its fade');
    assert.ok(parseFloat(timers.hud) <= 0.001, 'the rest of the HUD is still instant');
    assert.deepEqual(errors, []);
});

test('Sound captions and levels say only what is played: silent cues, the mortar target, flat audio, a placed rope', { timeout: 600000 }, async () => {
    const { errors, evaluate } = await openMatch();
    await evaluate(() => { V30.access.option('soundCaptions', 'on'); soundFX.ensureContext(); });
    const cues = await evaluate(() => {
        const enemy = enemyObjects.find((e) => e.isActive && e.agentId) || enemyObjects.find((e) => e.isActive);
        const a = -camera.rotation.y;
        const at = (rel, d) => ({ x: camera.position.x + Math.sin(a + rel) * d, y: 0, z: camera.position.z - Math.cos(a + rel) * d });
        const caster = { agentId: enemy.agentId || 'brimstone', mesh: { position: at(Math.PI / 2, 12) }, slot: 0, generation: 0 };
        const run = (fn) => {
            document.querySelectorAll('#v30a-sounds div').forEach((n) => n.remove());
            fn();
            return Array.from(document.querySelectorAll('#v30a-sounds div')).map((n) => n.textContent);
        };
        const silent = run(() => V23.audio.botCue(caster, 'nonsense.kind'));
        const mortar = run(() => V23.audio.botCue(caster, 'arm.mortar', at(-Math.PI / 2, 12)));
        game.userSettings.positionalAudio = false;
        const flat = run(() => soundFX.at(at(Math.PI, 9).x, 1, at(Math.PI, 9).z, () => soundFX.enemyGunshot()));
        game.userSettings.positionalAudio = true;
        return { silent, mortar, flat };
    });
    assert.deepEqual(cues.silent, [], 'a cue that plays nothing is not captioned');
    assert.deepEqual(cues.mortar, ['[Ability ◀ left]'], 'captioned where the sound is, not where the caster is');
    assert.deepEqual(cues.flat, ['[Gunfire · nearby]'], 'no direction when the audio gives none');

    // A bot's rope, placed in 3D, takes the Abilities level too
    const rope = await evaluate(() => {
        const ctx = soundFX.ensureContext(), edges = new Map(), oscs = [];
        const connect = AudioNode.prototype.connect, make = ctx.createOscillator.bind(ctx);
        AudioNode.prototype.connect = function (to) { if (!edges.has(this)) edges.set(this, to); return connect.apply(this, arguments); };
        ctx.createOscillator = () => { const o = make(); oscs.push(o); return o; };
        // the gain between the sound's own envelope and its panner
        const level = (percent) => {
            V30.access.volume('abilities', percent);
            oscs.length = 0;
            tacticalEnhancements.playZiplineSound({ x: camera.position.x + 3, y: 1.5, z: camera.position.z });
            let n = edges.get(edges.get(oscs[0])), product = 1;
            while (n instanceof GainNode) { product *= n.gain.value; n = edges.get(n); }
            return product;
        };
        const out = [level(50), level(0), level(100)];
        AudioNode.prototype.connect = connect;
        ctx.createOscillator = make;
        return out;
    });
    assert.deepEqual(rope, [0.5, 0, 1]);
    assert.deepEqual(errors, []);
});

test('Team marks: a blinded radar enemy stays yellow, a free-for-all bot in the ally colour is an enemy, code colours are text', { timeout: 600000 }, async () => {
    const { errors, frames, evaluate } = await openMatch();
    assert.deepEqual(await evaluate(() => {
        V30.access.option('palette', 'safe');
        const ctx = document.createElement('canvas').getContext('2d');
        return [true, false].map((blinded) => { ctx.fillStyle = '#ffd166'; V30.access.radarBlip(ctx, 0, 0, 3, blinded); return ctx.fillStyle; });
    }), ['#ffd166', '#ff9e1b']);
    // A crosshair code whose colour is a list that merely prints like a colour is refused
    assert.equal(await evaluate(() => {
        const b = btoa(JSON.stringify({ c: ['#ffffff'], d: true, o: true, z: 6, l: 10, t: 2, g: 13, b: 'dynamic' })).replace(/=+$/, '');
        return V30.access.crosshair.import(`V30XH1.${b}.${V30.hash('V30XH1.' + b).toString(16).padStart(8, '0')}`).ok;
    }), false);

    await evaluate(() => { V30.access.option('cues', 'on'); tacticalDirector.setGameMode('deathmatch'); });
    await frames(3);
    const feed = await evaluate(async () => {
        const live = enemyObjects.filter((e) => e.isActive && !e.hit);
        live[0].archetype = 'armored';   // the type whose colour is the ally cyan
        dmMode.scores.delete(live[0]);
        document.getElementById('kill-feed').textContent = '';
        dmMode.botKillsBot(live[0], live[1]);
        await new Promise((r) => setTimeout(r, 100));
        return Array.from(document.querySelectorAll('#kill-feed span[style]')).map((s) => [s.className, getComputedStyle(s).color]);
    });
    assert.deepEqual(feed, [['v30a-enemy', 'rgb(255, 158, 27)'], ['v30a-enemy', 'rgb(255, 158, 27)']]);
    assert.deepEqual(errors, []);
});

test('HUD layout: a part moved while empty stays on screen, a bigger HUD is not shrunk, wheel and lost drags do nothing', { timeout: 600000 }, async () => {
    const g = await openMatch();
    const { page, errors, frames, evaluate } = g;
    await evaluate(() => {
        V30.access.option('soundCaptions', 'on');
        V30.access.hud.set('feed', { x: 60 });
        V30.access.hud.set('sounds', { y: 60 });
        addCustomKillFeedMessage('<span style="color:#38f6ff">Ally</span> [Vandal] <span style="color:#ff4655">Foe</span>');
        soundFX.ensureContext();
        soundFX.at(camera.position.x + 8, 1, camera.position.z, () => soundFX.enemyStep());
    });
    await page.waitForFunction(() => ['#kill-feed', '#v30a-sounds'].every((s) => {
        const b = document.querySelector(s).getBoundingClientRect();
        return b.width > 2 && b.height > 2 && b.left >= -1 && b.top >= -1 && b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1;
    }), null, { timeout: 30000 });
    // Large and Focus do not shrink a HUD Size that was set bigger; Default puts it back
    assert.deepEqual(await evaluate(() => {
        game.userSettings.hudScale = 130; hudScale.apply();
        return ['large', 'focus', 'default'].map((p) => { V30.access.hud.preset(p); return game.userSettings.hudScale; });
    }), [130, 130, 100]);
    // The ability explanations sit above a weapon list that was made bigger
    await evaluate(() => { V30.access.option('abilityHints', 'on'); V30.access.hud.set('weapons', { s: 150, y: -6 }); });
    await page.waitForFunction(() => {
        const a = document.getElementById('v30a-abil');
        return a && !a.hidden && a.getBoundingClientRect().bottom <= document.getElementById('weapon-selector').getBoundingClientRect().top;
    }, null, { timeout: 30000 });

    // The editor: the wheel does not switch guns behind it, and a drag whose pointer is taken away is over
    await evaluate(() => { tacticalDirector.setGameMode('wave'); });
    await frames(3);
    await evaluate(() => { agentSystem.reynaDismissUntil = 1e12; V30.access.hud.preset('default'); V30.access.hud.edit(); });
    await frames(2);
    const gun = await evaluate(() => game.activeWeapon);
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 200);
    await frames(2);
    assert.equal(await evaluate(() => game.activeWeapon), gun);
    const box = await page.locator('.v30a-handle[data-hud="abilities"]').boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height - 10);
    await page.mouse.down();
    await evaluate(() => document.querySelector('.v30a-handle[data-hud="abilities"]').releasePointerCapture(1));
    await page.mouse.move(box.x - 120, box.y - 60, { steps: 2 });
    await page.mouse.up();
    assert.deepEqual(await evaluate(() => V30.access.hud.get('abilities')), { x: 0, y: 0, s: 100, on: true });
    assert.deepEqual(errors, []);
});

