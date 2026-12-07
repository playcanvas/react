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
 * KNOWN can't match; they are reported as `known` and don't fail the run.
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
 * Ports whose picture can't match, and why. They are rendered and reported like the rest, but a
 * difference in the picture doesn't fail the run, so a failing run always means something changed.
 */
const KNOWN: Record<string, string> = {
    gizmos: 'its markup panel prints JSX where the original prints HTML',
    'video-texture': 'it plays a live video, which the held frame loop does not hold'
};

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
        if (msg.type() === 'error' && !msg.text().includes('GL Driver Message') && !msg.text().includes('favicon'))
            log.push(msg.text());
    });
    page.on('pageerror', (err) => log.push(err.message));

    await holdFrames(page);

    await page.goto(url);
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
                const d =
                    Math.abs(da.data[i] - db.data[i]) +
                    Math.abs(da.data[i + 1] - db.data[i + 1]) +
                    Math.abs(da.data[i + 2] - db.data[i + 2]);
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
            return {
                changed: changed / (w * h),
                worstTile: Math.max(...tiles) / (size * size),
                sheet: sheet.toDataURL('image/png')
            };
        },
        [
            `data:image/png;base64,${a.toString('base64')}`,
            `data:image/png;base64,${b.toString('base64')}`,
            PIXEL_TOLERANCE,
            TILE
        ] as const
    );
}

let failed = 0;
let known = 0;
try {
    for (const slug of slugs) {
        try {
            const [original, port] = await Promise.all([
                render(`${args.original}${slug}.html`),
                render(`http://localhost:${args.port}/${slug}.html`)
            ]);
            const { changed, worstTile, sheet } = await sideBySide(original.image, port.image);
            writeFileSync(join(outDir, `${slug}.png`), Buffer.from(sheet.split(',')[1], 'base64'));
            const errors = port.log.length ? `; console: ${port.log[0]}` : '';
            const same = changed <= MAX_CHANGED && worstTile <= MAX_TILE_CHANGED;
            const expected = !same && slug in KNOWN && port.log.length === 0;
            const pass = same && port.log.length === 0;
            if (expected) known++;
            else if (!pass) failed++;
            const verdict = pass ? 'match ' : expected ? 'known ' : 'DIFFER';
            const why = expected ? ` (${KNOWN[slug]})` : '';
            console.log(
                `${verdict}  ${slug}  ${(changed * 100).toFixed(2)}% of pixels differ, worst ${TILE}px tile ${(worstTile * 100).toFixed(0)}%${errors}${why}  → .compare/${slug}.png`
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
