import { lazy, StrictMode, Suspense } from 'react';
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
const Page = example && lazy(example.load);

if (example) document.title = `PlayCanvas React - ${example.name}`;

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        {Page ? (
            <>
                <Example slug={slug}>
                    <Suspense fallback={null}>
                        <Page />
                    </Suspense>
                </Example>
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
