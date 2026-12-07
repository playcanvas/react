import { StrictMode } from 'react';
import type { ComponentType } from 'react';
import { createRoot } from 'react-dom/client';

import { findExample } from '../examples.ts';

import { Example } from './Example.tsx';
import { Site } from './Site.tsx';
import '../style.css';
import '../example.css';

/**
 * An example's own page: the example and nothing else, as a whole document.
 * The browser shows it in a frame, a QR code or "open in a new tab" opens it
 * by itself, and `pnpm compare` holds it against its original. It is served
 * as <slug>.html (see vite.config.ts), like the Web Components example it was
 * ported from.
 */
const slug = window.location.pathname
    .split('/')
    .pop()!
    .replace(/\.html$/, '');
const example = findExample(slug);
const root = createRoot(document.getElementById('root')!);

function show(Page?: ComponentType) {
    root.render(
        <StrictMode>
            {example ? (
                <>
                    <Example slug={slug}>{Page && <Page />}</Example>
                    <Site />
                </>
            ) : (
                <main className="missing">
                    <h1>No such example</h1>
                    <a href="./">Browse the examples</a>
                </main>
            )}
        </StrictMode>
    );
}

// The page and its loading bar first, then the example once its code has arrived. Not `lazy`
// under `<Suspense>`: React keeps a boundary's content back until its fallback has been up for
// 300 ms, which every example would spend on an empty page.
show();
if (example) {
    document.title = `PlayCanvas React - ${example.name}`;
    void example.load().then((module) => show(module.default));
}
