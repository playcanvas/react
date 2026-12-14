import { copyFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';

const root = import.meta.dirname;
const lib = resolve(root, '../lib/src');

/**
 * Gives every example its own page, <slug>.html, like the Web Components
 * example it was ported from. All of them are example.html, which reads the
 * slug off its own URL: the dev server answers each name with it, and a build
 * writes a copy under each name, so the site can be hosted as static files.
 */
function examplePages(): Plugin {
    const slugs = () =>
        readdirSync(resolve(root, 'src/examples'))
            .filter((file) => file.endsWith('.tsx'))
            .map((file) => file.replace(/\.tsx$/, ''));
    let outDir = '';
    return {
        name: 'example-pages',
        configResolved(config) {
            outDir = resolve(config.root, config.build.outDir);
        },
        configureServer(server) {
            server.middlewares.use((req, _res, next) => {
                const page = /^\/([\w-]+)\.html(\?.*)?$/.exec(req.url ?? '');
                if (page && slugs().includes(page[1])) req.url = `/example.html${page[2] ?? ''}`;
                next();
            });
        },
        writeBundle() {
            for (const slug of slugs()) copyFileSync(resolve(outDir, 'example.html'), resolve(outDir, `${slug}.html`));
        }
    };
}

// The examples import @playcanvas/react like any app would, but resolve it to
// the library's source in this repo: no build step, and an edit to the library
// hot-reloads the example that uses it.
export default defineConfig({
    base: './',
    plugins: [react(), examplePages()],
    resolve: {
        alias: [
            { find: /^@playcanvas\/react$/, replacement: `${lib}/index.ts` },
            { find: /^@playcanvas\/react\/core$/, replacement: `${lib}/core.ts` },
            { find: /^@playcanvas\/react\/testing$/, replacement: `${lib}/testing.ts` }
        ],
        dedupe: ['react', 'react-dom', 'playcanvas']
    },
    server: {
        watch: { ignored: ['**/.compare/**'] }
    },
    build: {
        chunkSizeWarningLimit: 3000,
        rollupOptions: {
            // Two pages: the browser, and the example it frames
            input: [resolve(root, 'index.html'), resolve(root, 'example.html')]
        }
    }
});
