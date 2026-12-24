/**
 * Checks a port against the Web Components example it came from: renders both
 * at the same moment and compares the pictures.
 *
 *   pnpm dev --port 5300 &
 *   pnpm compare glb-loader            # one
 *   pnpm compare                       # all
 *
 * It loads each example's own page, <slug>.html, the same page the examples
 * browser frames.
 *
 * How two live scenes become comparable pictures:
 * - both pages get the same held frame loop (requestAnimationFrame,
 *   performance.now, Date.now) and the same seeded Math.random, in place
 *   before any of their scripts run (scripts/frames.ts);
 * - each loads its assets in real time, with no frames running;
 * - then exactly the same number of frames is stepped on both, with the same
 *   time step, so a spinning cube has turned by the same angle in each.
 *
 * Writes .compare/<slug>.png (original, port, differing pixels) and exits 1
 * if a port differs from its original by more than the limit. The ports in
 * KNOWN can't match in one part of the picture; a difference there is
 * reported as `known` and doesn't fail the run, one anywhere else does.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright-core';
import type { Browser, Page } from 'playwright-core';

import { holdFrames, stepFrames, waitForScene } from './frames.ts';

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
if (!Number.isInteger(FRAMES) || FRAMES < 1) {
    console.error(`--frames takes a whole number of frames, 1 or more; got "${args.frames}"`);
    process.exit(1);
}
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
/**
 * Ports whose picture can't match, why, and where: the rectangle of the picture, in pixels
 * (left, top, right, bottom), that the difference stays inside. They are rendered and reported
 * like the rest. A difference inside the rectangle doesn't fail the run; one outside it does, so
 * a failing run always means something changed.
 */
type Rect = readonly [left: number, top: number, right: number, bottom: number];
const KNOWN: Record<string, { why: string; within: Rect }> = {
    gizmos: { why: 'its markup panel prints JSX where the original prints HTML', within: [12, 465, 358, 571] },
    'video-texture': {
        why: 'it plays a live video, which the held frame loop does not hold',
        within: [350, 50, 600, 300]
    }
};

/** React-only examples that do not have a PlayCanvas Web Components counterpart to diff against. */
const REACT_ONLY = new Set(['custom-root']);

const all = readdirSync(join(import.meta.dirname, '..', 'src', 'examples'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.replace(/\.tsx$/, ''))
    .filter((slug) => !REACT_ONLY.has(slug))
    .sort();
const slugs = positionals.length ? positionals : all;

const browser: Browser = await chromium.launch({
    channel: 'chrome',
    args: args.software
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        : ['--ignore-gpu-blocklist', '--enable-gpu']
});

/**
 * Console errors that say nothing about a port. The last is the engine's debug build, which the
 * dev server serves and the published originals do not: `scroll-story`'s reflection cameras draw
 * its glass without a scene colour map, and the original logs the same when given that build.
 */
const IGNORED = ['GL Driver Message', 'favicon', 'uSceneColorMap texture is used by the shader'];

async function render(url: string): Promise<{ image: Buffer; log: string[] }> {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page: Page = await context.newPage();
    const log: string[] = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error' && !IGNORED.some((text) => msg.text().includes(text))) log.push(msg.text());
    });
    page.on('pageerror', (err) => log.push(err.message));

    await holdFrames(page);

    const response = await page.goto(url);
    if (!response?.ok()) throw new Error(`${url} answered ${response?.status() ?? 'nothing'}`);
    await page.waitForSelector('canvas', { timeout: 30_000 });
    // Assets arrive in real time; nothing renders until the frames are stepped.
    await page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => {
        // A page that streams (a playing video keeps its request open) never goes idle: go on
        // with what has loaded once the wait runs out, and let the picture say whether that
        // was enough.
    });
    await waitForScene(page);
    await new Promise((r) => setTimeout(r, 1500));
    await stepFrames(page, FRAMES, STEP_MS);
    await new Promise((r) => setTimeout(r, 200));
    const image = await page.screenshot({ animations: 'disabled' });
    await context.close();
    return { image, log };
}

type Difference = {
    /** The share of the picture's pixels that differ, and the worst tile's share of its own. */
    changed: number;
    worstTile: number;
    /** The same two, leaving out the pixels inside the rectangle a known difference stays in. */
    changedOutside: number;
    worstTileOutside: number;
    /** A picture that is one colour all over: nothing was drawn. */
    blank: 'original' | 'port' | null;
    sheet: string;
};

/** Lays original, port and diff side by side, and counts the differing pixels. */
async function sideBySide(scratch: Page, a: Buffer, b: Buffer, excused: Rect | null): Promise<Difference> {
    return scratch.evaluate(
        async ({ original, port, tolerance, tile, excused }) => {
            const load = async (src: string) => {
                const img = new Image();
                img.src = src;
                await img.decode();
                return img;
            };
            const [ia, ib] = await Promise.all([load(original), load(port)]);
            const w = ia.width;
            const h = ia.height;
            const data = (img: HTMLImageElement) => {
                const g = new OffscreenCanvas(w, h).getContext('2d');
                if (!g) throw new Error('No 2d canvas to read the picture from');
                g.drawImage(img, 0, 0);
                return g.getImageData(0, 0, w, h).data;
            };
            const da = data(ia);
            const db = data(ib);
            const oneColour = (d: Uint8ClampedArray) => {
                for (let i = 4; i < d.length; i += 4)
                    if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) return false;
                return true;
            };
            const diff = new ImageData(w, h);
            const cols = Math.ceil(w / tile);
            const rows = Math.ceil(h / tile);
            const tiles = new Uint32Array(cols * rows);
            const tilesOutside = new Uint32Array(cols * rows);
            let changed = 0;
            let changedOutside = 0;
            for (let i = 0; i < da.length; i += 4) {
                const d = Math.abs(da[i] - db[i]) + Math.abs(da[i + 1] - db[i + 1]) + Math.abs(da[i + 2] - db[i + 2]);
                if (d > tolerance) {
                    const x = (i / 4) % w;
                    const y = Math.floor(i / 4 / w);
                    const at = Math.floor(y / tile) * cols + Math.floor(x / tile);
                    changed++;
                    tiles[at]++;
                    if (!excused || x < excused[0] || y < excused[1] || x >= excused[2] || y >= excused[3]) {
                        changedOutside++;
                        tilesOutside[at]++;
                    }
                    diff.data.set([255, 40, 90, 255], i);
                } else {
                    const v = 255 - (255 - (da[i] + da[i + 1] + da[i + 2]) / 3) * 0.25;
                    diff.data.set([v, v, v, 255], i);
                }
            }
            // A tile on the right or bottom edge is smaller than the rest: its share is of its own
            // pixels
            const worst = (counts: Uint32Array) =>
                counts.reduce((most, count, at) => {
                    const tw = Math.min(tile, w - (at % cols) * tile);
                    const th = Math.min(tile, h - Math.floor(at / cols) * tile);
                    return Math.max(most, count / (tw * th));
                }, 0);
            const gap = 8;
            const label = 28;
            const sheet = document.createElement('canvas');
            sheet.width = w * 3 + gap * 2;
            sheet.height = h + label;
            const g = sheet.getContext('2d');
            if (!g) throw new Error('No 2d canvas to lay the pictures out on');
            g.fillStyle = '#121212';
            g.fillRect(0, 0, sheet.width, sheet.height);
            g.drawImage(ia, 0, label);
            g.drawImage(ib, w + gap, label);
            g.putImageData(diff, (w + gap) * 2, label);
            if (excused) {
                g.strokeStyle = '#ffd000';
                g.strokeRect(
                    (w + gap) * 2 + excused[0] + 0.5,
                    label + excused[1] + 0.5,
                    excused[2] - excused[0],
                    excused[3] - excused[1]
                );
            }
            g.fillStyle = '#e6e6e6';
            g.font = '600 15px system-ui, sans-serif';
            g.fillText('Web Components original', 4, 19);
            g.fillText('React port', w + gap + 4, 19);
            g.fillText(
                excused ? 'Differing pixels in pink; expected inside the box' : 'Differing pixels in pink',
                (w + gap) * 2 + 4,
                19
            );
            const blank: 'original' | 'port' | null = oneColour(da) ? 'original' : oneColour(db) ? 'port' : null;
            return {
                changed: changed / (w * h),
                worstTile: worst(tiles),
                changedOutside: changedOutside / (w * h),
                worstTileOutside: worst(tilesOutside),
                blank,
                sheet: sheet.toDataURL('image/png')
            };
        },
        {
            original: `data:image/png;base64,${a.toString('base64')}`,
            port: `data:image/png;base64,${b.toString('base64')}`,
            tolerance: PIXEL_TOLERANCE,
            tile: TILE,
            excused
        }
    );
}

const within = (changed: number, worstTile: number) => changed <= MAX_CHANGED && worstTile <= MAX_TILE_CHANGED;

let failed = 0;
let known = 0;
try {
    const scratch = await (await browser.newContext()).newPage();
    for (const slug of slugs) {
        try {
            const [original, port] = await Promise.all([
                render(`${args.original}${slug}.html`),
                render(`http://localhost:${args.port}/${slug}.html`)
            ]);
            const expected = slug in KNOWN ? KNOWN[slug] : null;
            const d = await sideBySide(scratch, original.image, port.image, expected?.within ?? null);
            writeFileSync(join(outDir, `${slug}.png`), Buffer.from(d.sheet.split(',')[1], 'base64'));
            if (d.blank) throw new Error(`the ${d.blank} drew nothing: its picture is one colour all over`);
            const errors = port.log.length ? `; console: ${port.log[0]}` : '';
            const same = within(d.changed, d.worstTile);
            const excused = !same && expected !== null && within(d.changedOutside, d.worstTileOutside);
            const pass = (same || excused) && port.log.length === 0;
            if (!pass) failed++;
            else if (excused) known++;
            const verdict = !pass ? 'DIFFER' : excused ? 'known ' : 'match ';
            const why = pass && excused ? ` (${expected.why})` : '';
            console.log(
                `${verdict}  ${slug}  ${(d.changed * 100).toFixed(2)}% of pixels differ, worst ${TILE}px tile ${(d.worstTile * 100).toFixed(0)}%${errors}${why}  → .compare/${slug}.png`
            );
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
const matched = slugs.length - known;
console.log(`\n${matched} port(s) match their originals${known ? `; ${known} differ as expected` : ''}`);
