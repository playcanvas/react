import { resolve } from 'node:path';

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const lib = resolve(import.meta.dirname, '../lib/src');

// The examples import @playcanvas/react like any app would, but resolve it to
// the library's source in this repo: no build step, and an edit to the library
// hot-reloads the example that uses it.
export default defineConfig({
    base: './',
    plugins: [react()],
    resolve: {
        alias: [
            { find: /^@playcanvas\/react$/, replacement: `${lib}/index.ts` },
            { find: /^@playcanvas\/react\/(\w+)$/, replacement: `${lib}/$1/index.ts` }
        ],
        dedupe: ['react', 'react-dom', 'playcanvas']
    },
    server: {
        fs: { allow: ['..'] },
        watch: { ignored: ['**/.compare/**'] }
    },
    build: { chunkSizeWarningLimit: 3000 }
});
