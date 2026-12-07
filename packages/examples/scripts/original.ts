/**
 * Fetches a Web Components example and everything of its own that it loads
 * (scripts, page modules, stylesheets) into .original/<slug>/, so you can read
 * what you are porting.
 *
 *   pnpm original solar-system
 *
 * Assets (models, textures, sounds) are not fetched: ports load those from the
 * Web Components site (src/assets.ts).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';

const slug = process.argv[2];
if (!slug) {
    console.error('usage: pnpm original <slug>');
    process.exit(2);
}

const RAW = 'https://raw.githubusercontent.com/playcanvas/web-components/main/examples/';
const outDir = join(import.meta.dirname, '..', '.original', slug);

async function save(path: string): Promise<string | null> {
    const res = await fetch(`${RAW}${path}`);
    if (!res.ok) {
        console.log(`  missing  ${path} (${res.status})`);
        return null;
    }
    const text = await res.text();
    const file = join(outDir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
    console.log(`  saved    .original/${slug}/${path}  (${text.split('\n').length} lines)`);
    return text;
}

const html = await save(`${slug}.html`);
if (!html) process.exit(1);

// The page's own code: its scripts, its page modules and its stylesheets. Scripts can import each
// other, so follow relative imports too.
const seen = new Set<string>();
const queue = [...html.matchAll(/(?:src|href)="((?:assets\/scripts|js|css)\/[\w./-]+\.(?:mjs|js|css))"/g)].map(
    (m) => m[1]
);
while (queue.length) {
    const path = queue.pop()!;
    if (seen.has(path)) continue;
    seen.add(path);
    const text = await save(path);
    if (!text || path.endsWith('.css')) continue;
    for (const m of text.matchAll(/from\s+['"](\.\.?\/[\w./-]+\.mjs)['"]/g)) {
        // These are URL paths, whatever the machine's own separator
        queue.push(posix.join(posix.dirname(path), m[1]));
    }
}
