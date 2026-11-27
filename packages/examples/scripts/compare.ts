/**
 * Checks a port against the Web Components example it came from: renders both
 * at the same moment and compares the pictures.
 *
 *   pnpm dev --port 5300 &
 *   pnpm compare glb-loader            # one
 *   pnpm compare                       # all
 *
 * How two live scenes become comparable pictures:
 * - both pages get the same held frame loop (requestAnimationFrame,
 *   performance.now, Date.now) and the same seeded Math.random, in place
 *   before any of their scripts run;
 * - each loads its assets in real time, with no frames running;
 * - then exactly the same number of frames is stepped on both, with the same
 *   time step, so a spinning cube has turned by the same angle in each.
 *
 * Writes .compare/<slug>.png (original, port, differing pixels) and exits 1
 * if a port differs from its original by more than the limit.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium, type Browser, type Page } from 'playwright-core';


const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        port: { type: 'string', default: '5300' },
        original: { type: 'string', default: 'https://playcanvas.github.io/web-components/examples/' },
        frames: { type: 'string', default: '40' },
        software: { type: 'boolean', default: false }
    }
});

const outDir = join(import.meta.dirname, '..', '.compare');
mkdirSync(outDir, { recursive: true });

const VIEWPORT = { width: 960, height: 600 };
const STEP_MS = 50;
const FRAMES = Number(args.frames);
/** A pixel differs past this summed RGB distance; a port fails past this share of pixels. */
const PIXEL_TOLERANCE = 48;
const MAX_CHANGED = 0.01;
/**
 * The picture is also judged in tiles, because a share of the whole frame hides small subjects:
 * a line of text covers under 1% of the screen, so every glyph could be wrong and still pass.
 * A port fails if any one tile differs by more than this share of its pixels.
 */
const TILE = 32;
const MAX_TILE_CHANGED = 0.15;

const all = readdirSync(join(import.meta.dirname, '..', 'src', 'examples'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.replace(/\.tsx$/, ''))
    .sort();
const slugs = positionals.length ? positionals : all;

const browser: Browser = await chromium.launch({
    channel: 'chrome',
    args: args.software
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        : ['--ignore-gpu-blocklist', '--enable-gpu']
});

async function render(url: string): Promise<{ image: Buffer; log: string[] }> {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page: Page = await context.newPage();
    const log: string[] = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error' && !msg.text().includes('GL Driver Message') && !msg.text().includes('favicon')) log.push(msg.text());
    });
    page.on('pageerror', (err) => log.push(err.message));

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
        // so it only tells them apart on a dev server, where modules aren't bundled.
        Math.random = () => {
            const caller = new Error().stack?.split('\n')[2] ?? '';
            return /\/examples\/|\/src\/scripts\//.test(caller) ? own() : library();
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
        (window as unknown as { __step: (ms: number) => void }).__step = (ms) => {
            now += ms;
            const due = queue;
            queue = new Map();
            for (const cb of due.values()) cb(now);
        };
    });

    await page.goto(url);
    await page.waitForSelector('canvas', { timeout: 30_000 });
    // Assets arrive in real time; nothing renders until the frames are stepped.
    // A page that streams (a playing video keeps its request open) never goes idle: go on with
    // what has loaded once the wait runs out, and let the picture say whether that was enough.
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500));
    for (let i = 0; i < FRAMES; i++) {
        await page.evaluate((ms) => (window as unknown as { __step: (ms: number) => void }).__step(ms), STEP_MS);
    }
    await new Promise((r) => setTimeout(r, 200));
    const image = await page.screenshot({ animations: 'disabled' });
    await context.close();
    return { image, log };
}

/** Lays original, port and diff side by side, and counts the differing pixels. */
const scratch = await (await browser.newContext()).newPage();
async function sideBySide(a: Buffer, b: Buffer): Promise<{ changed: number; worstTile: number; sheet: string }> {
    return scratch.evaluate(
        async ([ua, ub, tolerance, tile]) => {
            const load = async (src: string) => {
                const img = new Image();
                img.src = src;
                await img.decode();
                return img;
            };
            const [ia, ib] = await Promise.all([load(ua as string), load(ub as string)]);
            const w = ia.width;
            const h = ia.height;
            const data = (img: HTMLImageElement) => {
                const c = new OffscreenCanvas(w, h);
                const g = c.getContext('2d')!;
                g.drawImage(img, 0, 0);
                return g.getImageData(0, 0, w, h);
            };
            const da = data(ia);
            const db = data(ib);
            const diff = new ImageData(w, h);
            let changed = 0;
            const size = tile as number;
            const cols = Math.ceil(w / size);
            const tiles = new Uint32Array(cols * Math.ceil(h / size));
            for (let i = 0; i < da.data.length; i += 4) {
                const d = Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2]);
                if (d > (tolerance as number)) {
                    changed++;
                    const px = i / 4;
                    tiles[Math.floor(Math.floor(px / w) / size) * cols + Math.floor((px % w) / size)]++;
                    diff.data.set([255, 40, 90, 255], i);
                } else {
                    const v = 255 - (255 - (da.data[i] + da.data[i + 1] + da.data[i + 2]) / 3) * 0.25;
                    diff.data.set([v, v, v, 255], i);
                }
            }
            const gap = 8;
            const label = 28;
            const sheet = document.createElement('canvas');
            sheet.width = w * 3 + gap * 2;
            sheet.height = h + label;
            const g = sheet.getContext('2d')!;
            g.fillStyle = '#121212';
            g.fillRect(0, 0, sheet.width, sheet.height);
            g.drawImage(ia, 0, label);
            g.drawImage(ib, w + gap, label);
            g.putImageData(diff, (w + gap) * 2, label);
            g.fillStyle = '#e6e6e6';
            g.font = '600 15px system-ui, sans-serif';
            g.fillText('Web Components original', 4, 19);
            g.fillText('React port', w + gap + 4, 19);
            g.fillText('Differing pixels in pink', (w + gap) * 2 + 4, 19);
            return { changed: changed / (w * h), worstTile: Math.max(...tiles) / (size * size), sheet: sheet.toDataURL('image/png') };
        },
        [`data:image/png;base64,${a.toString('base64')}`, `data:image/png;base64,${b.toString('base64')}`, PIXEL_TOLERANCE, TILE] as const
    );
}

let failed = 0;
try {
    for (const slug of slugs) {
        try {
            const [original, port] = await Promise.all([
                render(`${args.original}${slug}.html`),
                render(`http://localhost:${args.port}/#/${slug}?bare`)
            ]);
            const { changed, worstTile, sheet } = await sideBySide(original.image, port.image);
            writeFileSync(join(outDir, `${slug}.png`), Buffer.from(sheet.split(',')[1], 'base64'));
            const errors = port.log.length ? `; console: ${port.log[0]}` : '';
            const pass = changed <= MAX_CHANGED && worstTile <= MAX_TILE_CHANGED && port.log.length === 0;
            if (!pass) failed++;
            console.log(`${pass ? 'match' : 'DIFFER'}  ${slug}  ${(changed * 100).toFixed(2)}% of pixels differ, worst ${TILE}px tile ${(worstTile * 100).toFixed(0)}%${errors}  → .compare/${slug}.png`);
        } catch (err) {
            failed++;
            console.log(`ERROR   ${slug}  ${(err as Error).message.split('\n')[0]}`);
        }
    }
} finally {
    await browser.close();
}
if (failed) {
    console.error(`\n${failed} of ${slugs.length} port(s) don't match their original`);
    process.exit(1);
}
console.log(`\nall ${slugs.length} port(s) match their originals`);
