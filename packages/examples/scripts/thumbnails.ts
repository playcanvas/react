/**
 * Makes the examples browser's pictures: one of each example, taken from the
 * running page.
 *
 *   pnpm dev --port 5300 &
 *   pnpm thumbnails glb-loader         # one
 *   pnpm thumbnails                    # all
 *
 * Each page is rendered the way `pnpm compare` renders it, with its frame
 * loop held (scripts/frames.ts), so the picture is the same every time and an
 * unchanged example doesn't show up as a changed file. A page that fetches
 * more once its frames are running, as a streamed splat does, is given rounds
 * of frames until the network has gone quiet.
 *
 * Writes src/browser/thumbnails/<slug>.webp.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';

import { holdFrames, stepFrames, waitForScene } from './frames.ts';

const { values: args, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        port: { type: 'string', default: '5300' },
        software: { type: 'boolean', default: false }
    }
});

const outDir = join(import.meta.dirname, '..', 'src', 'browser', 'thumbnails');
mkdirSync(outDir, { recursive: true });

/** The page is rendered at the size compare uses, then scaled down to the picture's. */
const VIEWPORT = { width: 960, height: 600 };
const SIZE = { width: 640, height: 400 };
const QUALITY = 0.82;
const STEP_MS = 50;
/** Frames per round, and how many rounds a page that keeps fetching is given. */
const FRAMES = 40;
const MAX_ROUNDS = 6;
/** Frames to run first, for an example whose scene takes its time to arrive. */
const LEAD_IN: Record<string, number> = {
    // The crawl starts below the screen
    text: 120
};

const all = readdirSync(join(import.meta.dirname, '..', 'src', 'examples'))
    .filter((f) => f.endsWith('.tsx'))
    .map((f) => f.replace(/\.tsx$/, ''))
    .sort();
const slugs = positionals.length ? positionals : all;

const browser = await chromium.launch({
    channel: 'chrome',
    args: args.software
        ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
        : ['--ignore-gpu-blocklist', '--enable-gpu']
});

const idle = (page: Page) => page.waitForLoadState('networkidle', { timeout: 60_000 }).catch(() => undefined);

async function capture(slug: string): Promise<Buffer> {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
    const page = await context.newPage();
    let requests = 0;
    page.on('request', () => requests++);
    await holdFrames(page);

    const url = `http://localhost:${args.port}/${slug}.html`;
    const response = await page.goto(url);
    if (!response?.ok()) throw new Error(`${url} answered ${response?.status() ?? 'nothing'}`);
    await page.waitForSelector('canvas', { timeout: 30_000 });
    await idle(page);
    await waitForScene(page);
    await new Promise((r) => setTimeout(r, 1500));
    await stepFrames(page, LEAD_IN[slug] ?? 0, STEP_MS);
    for (let round = 0; round < MAX_ROUNDS; round++) {
        const before = requests;
        await stepFrames(page, FRAMES, STEP_MS);
        await new Promise((r) => setTimeout(r, 500));
        if (requests === before) break;
        await idle(page);
    }
    const image = await page.screenshot({ animations: 'disabled' });
    await context.close();
    return image;
}

/** Scales a screenshot down to the picture's size and encodes it. */
async function shrink(scratch: Page, image: Buffer): Promise<Buffer> {
    const url = await scratch.evaluate(
        async ({ src, width, height, quality }) => {
            const img = new Image();
            img.src = src;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const g = canvas.getContext('2d');
            if (!g) throw new Error('No 2d canvas to scale the picture on');
            g.imageSmoothingQuality = 'high';
            g.drawImage(img, 0, 0, width, height);
            return canvas.toDataURL('image/webp', quality);
        },
        { src: `data:image/png;base64,${image.toString('base64')}`, ...SIZE, quality: QUALITY }
    );
    return Buffer.from(url.split(',')[1], 'base64');
}

let failed = 0;
try {
    const scratch = await (await browser.newContext()).newPage();
    for (const slug of slugs) {
        try {
            const picture = await shrink(scratch, await capture(slug));
            writeFileSync(join(outDir, `${slug}.webp`), picture);
            console.log(
                `wrote   ${slug}  ${(picture.length / 1024).toFixed(0)} KB  → src/browser/thumbnails/${slug}.webp`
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
    console.error(`\n${failed} of ${slugs.length} picture(s) could not be made`);
    process.exit(1);
}
