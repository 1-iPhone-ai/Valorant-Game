// Tuning for the Cover Fire drill. Game data, not engine code.

export const DRILL_CONFIG = Object.freeze({
    version: 1,
    hz: 60,
    player: {
        health: 100,
        runSpeed: 5.4,
        walkSpeed: 2.9,
        crouchSpeed: 2.2,
        adsSpeedScale: 0.76,
        strideLength: 2.1, // metres between footsteps
    },
    weapon: {
        name: 'Kestrel KS-9',
        magazine: 25,
        fireInterval: 0.1, // 600 rounds per minute
        automatic: true,
        damage: 34,
        headMultiplier: 2.5,
        limbMultiplier: 0.75,
        range: 90,
        adsTime: 0.17,
        adsZoom: 1.35,
        reload: { time: 1.9, emptyTime: 2.4, commitFraction: 0.68 },
        spread: {
            hip: 0.35, ads: 0.07, // degrees, half angle, standing still
            move: 3.2, adsMoveScale: 0.75, accurateSpeed: 1.6,
            air: 5, crouchScale: 0.7,
            bloomPerShot: 0.11, bloomMax: 1.1, adsBloomScale: 0.55,
        },
        recoil: {
            // [up, left] degrees per bullet: climbs, leans right, then sways
            pattern: [
                [0.30, 0.00], [0.38, 0.05], [0.48, 0.02], [0.56, -0.06], [0.58, -0.12], [0.52, -0.16],
                [0.42, -0.10], [0.30, 0.06], [0.22, 0.20], [0.16, 0.28], [0.12, 0.26], [0.10, 0.12],
                [0.08, -0.14], [0.08, -0.28], [0.06, -0.30], [0.06, -0.18], [0.06, 0.10], [0.05, 0.26],
                [0.05, 0.28], [0.05, 0.12],
            ],
            loopFrom: 12,
            recoveryDelay: 0.13,
            recoveryRate: 9,
            sprayDecay: 30,
            jitter: 0.12,
            adsScale: 0.78,
            crouchScale: 0.78,
            cameraFraction: 0.65, // share of the recoil the view shows; the rest leaves the crosshair
        },
    },
    opponent: {
        health: 100,
        speed: 4.0,
        reactionTime: [0.34, 0.55],
        burst: [2, 4],
        shotInterval: 0.13,
        burstPause: [0.45, 0.8],
        damage: 9,
        headDamage: 15,
        headChance: 0.18,
        spread: 2.3, // degrees
        movingSpread: 5.5,
        hideTime: [0.6, 1.5],
        peekTime: [1.3, 2.4],
        relocateChance: 0.45,
        headshotBonus: 300,
    },
    rules: {
        duration: 120,
        killsToWin: 5,
        healthPerKill: 30,
        respawnDelay: 1.6,
        graceTime: 1.6, // the opponent holds fire at the start
    },
});
