// Browser regressions for faults found in review, on the built file. Gamepads are simulated.
'use strict';
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { boot, closeBrowser } = require('./apexis-harness.js');

after(closeBrowser);

async function startWithKeyboard(game) {
    await game.page.keyboard.press('Enter');
    await game.until(() => window.apexisTest.state === 'playing');
    await game.page.mouse.move(240, 135);
    await game.ticks(4);
}
const pads = (game) => {
    const call = (fn, ...args) => game.page.evaluate(([f, a]) => window.fakePad[f](...a), [fn, args]);
    const tap = async (button) => { await call('button', button, 1); await game.frames(3); await call('button', button, 0); await game.frames(3); };
    return { call, tap };
};
const menuText = (page) => page.evaluate(() => document.querySelector('#menu')?.textContent || '');
const bindings = (page, group) => page.evaluate((g) => JSON.parse(JSON.stringify(window.apexisTest.settings[g])), group);
const row = (page, label, index = 0) => page.locator('#menu button.binding', { hasText: label }).nth(index);
/** Test hook: the opponent stays behind its cover. */
const holdOpponent = (page) => page.evaluate(() => {
    const o = window.apexisTest.sim.opponent;
    o.relocate = () => {};
    o.timer = 1e9;
});

test('leaving a waiting rebind changes nothing, and a rebind never silently unbinds', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await page.getByRole('button', { name: 'Settings' }).click();
        await row(page, 'Jump').click();
        assert.match(await menuText(page), /Press now/);
        await page.getByRole('button', { name: 'Back', exact: true }).click(); // meant to leave
        assert.equal((await game.inspect()).menu, 'title');
        let keys = await bindings(page, 'keyBindings');
        assert.deepEqual([keys.fire, keys.jump], [['Mouse0'], ['Space']]);

        // clicking the row again binds the mouse button, without starting to capture again
        await page.getByRole('button', { name: 'Settings' }).click();
        await row(page, 'Fire').click();
        await row(page, 'Fire').click();
        assert.doesNotMatch(await menuText(page), /Press now/);
        keys = await bindings(page, 'keyBindings');
        assert.deepEqual(keys.fire, ['Mouse0']);

        // taking another action's only key: it gets the one given up, and the menu says so
        await row(page, 'Jump').click();
        await page.keyboard.press('KeyR');
        keys = await bindings(page, 'keyBindings');
        assert.deepEqual([keys.jump, keys.reload], [['KeyR'], ['Space']]);
        assert.match(await menuText(page), /Saved\. Reload is now Space\./);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a controller leaves a waiting rebind with the stick, and Options never resumes over one', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = pads(game);
    try {
        await pad.call('connect');
        await pad.tap(0); // Start drill
        await game.until(() => window.apexisTest.state === 'playing');
        await pad.tap(9);
        await game.until(() => window.apexisTest.state === 'paused');
        await page.getByRole('button', { name: 'Settings' }).click();

        await row(page, 'Fire', 1).click(); // the controller's Fire
        assert.match(await menuText(page), /Press now/);
        await pad.call('axis', 1, 1);
        await game.frames(3);
        await pad.call('axis', 1, 0);
        assert.doesNotMatch(await menuText(page), /Press now/);
        assert.match(await menuText(page), /Unchanged\./);

        await row(page, 'Pause').click(); // the keyboard's Pause
        await pad.tap(9);
        assert.equal((await game.inspect()).state, 'paused', 'still in the menus');
        assert.doesNotMatch(await menuText(page), /Press now/);
        const saved = await bindings(page, 'padBindings');
        assert.deepEqual([saved.fire, saved.pause], [[7], [9]]);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('pause on a mouse button works, Tab stays in the game, and leaving mid-drill asks first', async () => {
    const game = await boot();
    const { page } = game;
    const asks = () => page.evaluate(() => {
        const e = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(e);
        return e.defaultPrevented;
    });
    try {
        await page.evaluate(() => {
            const a = window.apexisTest;
            a.settings.keyBindings.pause = ['KeyP', 'Mouse1'];
            a.applySettings();
        });
        assert.equal(await asks(), false, 'nothing to lose on the title screen');
        await startWithKeyboard(game);
        assert.equal(await asks(), true);
        const tabKept = await page.evaluate(() => {
            const e = new KeyboardEvent('keydown', { code: 'Tab', key: 'Tab', bubbles: true, cancelable: true });
            document.getElementById('view').dispatchEvent(e);
            return e.defaultPrevented;
        });
        assert.equal(tabKept, true);
        assert.equal((await game.inspect()).state, 'playing');
        await page.mouse.down({ button: 'middle' });
        await page.mouse.up({ button: 'middle' });
        await game.until(() => window.apexisTest.state === 'paused');
        assert.equal(await asks(), true, 'still mid-drill');
        await page.getByRole('button', { name: 'Quit to title' }).click();
        assert.equal(await asks(), false);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a lost graphics device keeps the drill paused until it returns', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await page.evaluate(() => window.apexisTest.device.loseContext());
        await game.until(() => window.apexisTest.state === 'paused');
        await page.keyboard.press('Enter'); // Resume
        await game.frames(3);
        assert.equal((await game.inspect()).state, 'paused');
        assert.match(await menuText(page), /Waiting for the graphics device/);
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => !window.apexisTest.device.lost);
        await game.frames(2);
        assert.doesNotMatch(await menuText(page), /Waiting for the graphics device/);
        await page.keyboard.press('Enter');
        await game.until(() => window.apexisTest.state === 'playing');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a win counts as best score even when restarted before the results appear', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await page.evaluate(() => { window.apexisTest.sim.stats.kills = 5; });
        await game.until(() => window.apexisTest.sim.phase === 'won');
        await page.keyboard.press('KeyP');
        await game.until(() => window.apexisTest.state === 'paused');
        await page.getByRole('button', { name: 'Restart drill' }).click();
        await game.until(() => window.apexisTest.state === 'playing');
        const best = await page.evaluate(() => JSON.parse(localStorage.getItem('apexis.drill.best') || 'null'));
        assert.ok(best && best.score > 0, JSON.stringify(best));
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('the damage arc keeps pointing at the shooter, and shots flash in the frame they are fired', async () => {
    const game = await boot();
    const { page } = game;
    const arc = () => page.evaluate(() => document.querySelector('#hud .damage').style.transform);
    try {
        await startWithKeyboard(game);
        await holdOpponent(page);
        await page.evaluate(() => window.apexisTest.presentation.hud.damageFrom(window.apexisTest.input.yaw + Math.PI / 2));
        await game.frames(2);
        assert.equal(await arc(), 'rotate(-90deg)', 'from the left');
        await page.evaluate(() => { const a = window.apexisTest; a.input.setView(a.input.yaw + Math.PI / 2, 0); });
        await game.frames(2);
        assert.equal(await arc(), 'rotate(0deg)', 'turned to face it');

        await page.mouse.down();
        const ages = await page.evaluate(() => new Promise((resolve) => {
            const a = window.apexisTest, before = a.sim.shotSerial;
            const wait = () => (a.sim.shotSerial === before ? requestAnimationFrame(wait) : resolve(a.effects.flashes.map((f) => f.age)));
            requestAnimationFrame(wait);
        }));
        await page.mouse.up();
        assert.ok(ages.includes(0), `flash ages in the frame of the shot: ${ages}`);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('the inspector stays in front of walls, clear of its panel, and opens at its top', async () => {
    const game = await boot({ gamepad: true, viewport: { width: 640, height: 300 } });
    const { page } = game;
    const pad = pads(game);
    try {
        await pad.call('connect');
        await pad.tap(0);
        await game.until(() => window.apexisTest.state === 'playing');
        await holdOpponent(page);

        // shots with a wall right behind the shooter, and with one beside them
        const cameras = await page.evaluate(() => {
            const a = window.apexisTest;
            const at = (origin, yaw) => {
                const dir = { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
                const record = { origin, dir, point: { x: origin.x + dir.x * 10, y: origin.y, z: origin.z + dir.z * 10 } };
                const c = a.inspectorCamera(record);
                const to = { x: c.x - origin.x, y: c.y - origin.y, z: c.z - origin.z };
                const far = Math.hypot(to.x, to.y, to.z);
                return { x: c.x, z: c.z, far, wall: a.world.raycast(origin, { x: to.x / far, y: to.y / far, z: to.z / far }, far) };
            };
            return [at({ x: 0, y: 1.6, z: 19.6 }, 0), at({ x: 15.6, y: 1.6, z: 8 }, 0)];
        });
        for (const camera of cameras) assert.equal(camera.wall, null, `the camera at (${camera.x}, ${camera.z}) sees the shooter's eye`);
        assert.ok(cameras[1].x < 15.6 - 0.5, 'the open side is used');

        await page.evaluate(() => new Promise((resolve) => {
            const a = window.apexisTest, before = a.sim.shotSerial;
            window.fakePad.button(7, 1);
            const wait = () => {
                if (a.sim.shotSerial === before) return requestAnimationFrame(wait);
                window.fakePad.button(7, 0);
                resolve();
            };
            requestAnimationFrame(wait);
        }));
        await pad.tap(8); // Create: shot inspector
        await game.until(() => window.apexisTest.state === 'inspector');
        await game.frames(2);
        const layout = await page.evaluate(() => {
            const a = window.apexisTest, panel = document.querySelector('#menu .panel');
            const record = a.inspected(), c = a.presentation.camera;
            const reach = Math.min(12, Math.hypot(record.point.x - record.origin.x, record.point.y - record.origin.y, record.point.z - record.origin.z));
            const v = ['x', 'y', 'z'].map((k) => record.origin[k] + record.dir[k] * reach - c[k]);
            const f = [-Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), -Math.cos(c.yaw) * Math.cos(c.pitch)];
            const r = [Math.cos(c.yaw), 0, -Math.sin(c.yaw)];
            const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
            const ndc = dot(v, r) / (dot(v, f) * Math.tan(c.fovY / 2) * (a.renderer.width / a.renderer.height));
            return { x: (ndc + 1) / 2 * window.innerWidth, left: panel.getBoundingClientRect().left, top: panel.scrollTop, overflow: panel.scrollHeight - panel.clientHeight };
        });
        assert.ok(layout.x < layout.left, `the shot is at ${layout.x.toFixed(0)} px, the panel starts at ${layout.left.toFixed(0)} px`);
        assert.ok(layout.overflow > 0, 'the panel is taller than this window');
        assert.equal(layout.top, 0, 'and starts at its top');
        await pad.call('axis', 3, 1); // right stick down
        await game.frames(4);
        await pad.call('axis', 3, 0);
        assert.ok(await page.evaluate(() => document.querySelector('#menu .panel').scrollTop) > 0, 'the stick scrolls it');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('menu prompts follow the device in use', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = pads(game);
    try {
        const hint = () => page.evaluate(() => document.querySelector('#menu .hint').textContent);
        assert.match(await hint(), /Enter to choose/);
        await pad.call('connect');
        await pad.tap(13);
        assert.match(await hint(), /✕ choose/);
        await page.keyboard.press('ArrowUp');
        assert.match(await hint(), /Enter to choose/);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a click away leaves a waiting rebind, its message stays in view, and a held direction does not cancel it', async () => {
    const game = await boot({ gamepad: true, viewport: { width: 960, height: 540 } });
    const { page } = game;
    const pad = pads(game);
    const heading = page.locator('#menu h2', { hasText: 'Keyboard and mouse bindings' });
    const view = () => page.evaluate(() => {
        const box = (el) => el.getBoundingClientRect();
        const panel = box(document.querySelector('#menu .panel')), note = box(document.querySelector('#menu .note.sticky'));
        const pending = box(window.apexisTest.capturing.row);
        return { inPanel: note.top >= panel.top && note.bottom <= panel.bottom + 1, clear: pending.bottom <= note.top + 1 };
    });
    try {
        await page.getByRole('button', { name: 'Settings' }).click();
        await row(page, 'Reload').click();
        assert.deepEqual(await view(), { inPanel: true, clear: true });
        await heading.click(); // not a button: still meant to leave
        assert.match(await menuText(page), /Unchanged\./);
        let keys = await bindings(page, 'keyBindings');
        assert.deepEqual([keys.fire, keys.reload], [['Mouse0'], ['KeyR']]);

        await row(page, 'Reload').click(); // other mouse buttons cannot click anything, so they bind anywhere
        await heading.click({ button: 'right' });
        keys = await bindings(page, 'keyBindings');
        assert.deepEqual([keys.reload[0], keys.ads], ['Mouse2', ['KeyR']]);
        assert.match(await menuText(page), /Saved\. Aim down sights is now R\./);

        await row(page, 'Fire', 1).click(); // a controller row, then on to another control by keyboard
        await page.keyboard.press('ArrowDown');
        assert.equal(await page.evaluate(() => window.apexisTest.capturing), null);

        // a direction still held when the capture starts must not repeat and cancel it
        await pad.call('connect');
        await page.evaluate(() => {
            const menu = window.apexisTest.menu;
            const at = menu.focusable.findIndex((f) => f.item.kind === 'binding' && f.item.label === 'Jump');
            menu.focus(at - 1);
        });
        await pad.call('button', 13, 1);
        await game.frames(3);
        await pad.tap(0);
        await page.waitForTimeout(700);
        await game.frames(3);
        assert.match(await menuText(page), /Press now/);
        await pad.call('button', 13, 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a side mouse button that is bound does not send the browser back', async () => {
    const game = await boot();
    const { page } = game;
    try {
        const cdp = await game.context.newCDPSession(page);
        const side = async (x, y) => {
            for (const type of ['mousePressed', 'mouseReleased']) await cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'back', clickCount: 1 });
        };
        await page.evaluate(() => {
            window.sideEvents = [];
            for (const type of ['pointerup', 'mouseup']) window.addEventListener(type, (e) => { if (e.button === 3) window.sideEvents.push(e.defaultPrevented); });
        });
        await page.getByRole('button', { name: 'Settings' }).click();
        await row(page, 'Pause').click();
        const box = await row(page, 'Pause').boundingBox();
        await side(box.x + 10, box.y + 10);
        assert.equal((await bindings(page, 'keyBindings')).pause[0], 'Mouse3');
        let prevented = await page.evaluate(() => window.sideEvents);
        assert.ok(prevented.length >= 2 && prevented.every(Boolean), `while binding: ${prevented}`);

        await page.getByRole('button', { name: 'Back', exact: true }).click();
        await startWithKeyboard(game);
        await page.evaluate(() => { window.sideEvents = []; });
        await side(240, 135); // pauses
        await game.until(() => window.apexisTest.state === 'paused');
        prevented = await page.evaluate(() => window.sideEvents);
        assert.ok(prevented.length >= 2 && prevented.every(Boolean), `while pausing: ${prevented}`);
        assert.equal((await game.inspect()).state, 'paused', 'the page is still the drill');
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('the results say when the graphics device is lost, and an ignored click moves the highlight', async () => {
    const game = await boot();
    const { page } = game;
    try {
        await startWithKeyboard(game);
        await page.evaluate(() => { window.apexisTest.sim.stats.kills = 5; });
        await game.until(() => window.apexisTest.state === 'results');
        await page.evaluate(() => { window.apexisTest.menu.screen.guardMs = 1e9; });
        await page.getByRole('button', { name: 'Title screen' }).click(); // ignored
        assert.equal((await game.inspect()).state, 'results');
        assert.equal(await page.evaluate(() => document.querySelector('#menu button.focused').textContent), 'Title screen', 'what Enter would do is what is highlighted');
        await page.evaluate(() => { window.apexisTest.menu.screen.guardMs = 0; });

        await page.evaluate(() => window.apexisTest.device.loseContext());
        await game.until(() => window.apexisTest.device.lost);
        await game.frames(2);
        assert.match(await menuText(page), /Waiting for the graphics device/);
        await page.getByRole('button', { name: 'Watch replay' }).click();
        await page.getByRole('button', { name: 'Restart' }).click();
        assert.equal((await game.inspect()).state, 'results', 'neither starts while nothing can be drawn');
        await page.evaluate(() => window.apexisTest.device.restoreContext());
        await game.until(() => !window.apexisTest.device.lost);
        await game.frames(2);
        assert.doesNotMatch(await menuText(page), /Waiting for the graphics device/);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});

test('a stick held while a replay ends does not run through the results', async () => {
    const game = await boot({ gamepad: true });
    const { page } = game;
    const pad = pads(game);
    try {
        await pad.call('connect');
        await pad.tap(0);
        await game.until(() => window.apexisTest.state === 'playing');
        await game.ticks(30);
        await page.evaluate(() => { window.apexisTest.sim.stats.kills = 5; });
        await game.until(() => window.apexisTest.state === 'results');
        await page.waitForTimeout(900); // presses just after the results appear are ignored
        await page.getByRole('button', { name: 'Watch replay' }).click();
        await game.until(() => window.apexisTest.state === 'replay');
        await pad.call('axis', 1, 1); // held down as the replay runs out
        await game.until(() => window.apexisTest.state === 'results');
        const highlighted = await page.evaluate(() => new Promise((resolve) => {
            const seen = new Set(), from = performance.now();
            const look = () => {
                seen.add(document.querySelector('#menu button.focused').textContent);
                if (performance.now() - from < 900) requestAnimationFrame(look); else resolve([...seen]);
            };
            look();
        }));
        assert.deepEqual(highlighted, ['Restart'], 'the highlight stays where it was');
        await pad.call('axis', 1, 0);
        assert.deepEqual(game.errors, []);
    } finally {
        await game.close();
    }
});
