/**
 * Holds a page's frame loop, so a scene can be rendered at a chosen moment
 * and come out the same every time. `pnpm compare` and `pnpm thumbnails` both
 * capture this way.
 *
 * Before any of the page's scripts run, requestAnimationFrame, performance.now
 * and Date.now are replaced with a clock that only moves when stepped, and
 * Math.random with seeded streams. The page then loads its assets in real
 * time with no frames running, and `stepFrames` runs exactly as many frames
 * as asked, each the same length.
 */
import type { Page } from 'playwright-core';

declare global {
    interface Window {
        /** On a held page: moves its clock on by `ms` and runs the frames that were waiting. */
        __step?: (ms: number) => void;
    }
}

export async function holdFrames(page: Page) {
    await page.addInitScript(() => {
        // Two streams from fixed seeds. The example's own code (the page, its modules and its
        // scripts) draws from the first; the engine, React and everything else draw from the
        // second. The two pages stand on different libraries, and those draw for themselves as
        // they go (the engine makes each entity's guid from 31 draws), so one shared stream hands
        // the same `Math.random()` in an example different numbers in the original and the port.
        const stream = (a: number) => () => {
            a = (a + 0x6d2b79f5) | 0;
            let t = Math.imul(a ^ (a >>> 15), 1 | a);
            t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
        const own = stream(0x9e3779b9);
        const library = stream(0x85ebca6b);
        // Whose call it is: the frame that called Math.random. The originals' own code is served
        // from examples/, a port's from src/examples/ and src/scripts/. This reads source URLs,
        // so it only tells them apart on a dev server, where modules aren't bundled. The folder
        // is looked for at the start of the URL's path: a library served from a checkout that
        // has an examples/ folder somewhere above it is still the library.
        const ownCode = /https?:\/\/[^/]+\/(?:(?:[\w.-]+\/)?examples|src\/(?:examples|scripts))\//;
        Math.random = () => {
            const caller = new Error().stack?.split('\n')[2] ?? '';
            return ownCode.test(caller) ? own() : library();
        };
        let now = 0;
        let nextId = 1;
        let queue = new Map<number, FrameRequestCallback>();
        window.requestAnimationFrame = (cb) => {
            queue.set(nextId, cb);
            return nextId++;
        };
        window.cancelAnimationFrame = (id) => {
            queue.delete(id);
        };
        const epoch = 1767268800000;
        performance.now = () => now;
        Date.now = () => epoch + now;
        window.__step = (ms) => {
            now += ms;
            const due = queue;
            queue = new Map();
            for (const cb of due.values()) cb(now);
        };
    });
}

/** Runs `count` frames on a held page, each `ms` long. */
export async function stepFrames(page: Page, count: number, ms: number) {
    for (let i = 0; i < count; i++) {
        await page.evaluate((step) => {
            if (!window.__step) throw new Error('This page is not held. Call holdFrames before it loads.');
            window.__step(step);
        }, ms);
    }
}

/**
 * Waits for a port to show its scene: its page keeps the scene back until every asset has loaded
 * (src/page/Example.tsx). An original never says it is loading, and passes at once. It asks on a
 * timer, because a held page has no frames to ask on.
 */
export async function waitForScene(page: Page) {
    await page.waitForFunction(() => !document.querySelector('.example[data-loading]'), null, {
        polling: 100,
        timeout: 60_000
    });
}
