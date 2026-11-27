import { lazy, StrictMode, Suspense, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

import { original } from './assets.ts';
import { EXAMPLES, label } from './examples.ts';
import './style.css';
import './example.css';

const pages = new Map(EXAMPLES.map((e) => [e.slug, lazy(e.load)]));

const subscribe = (cb: () => void) => {
    window.addEventListener('hashchange', cb);
    return () => window.removeEventListener('hashchange', cb);
};
const route = () => window.location.hash.replace(/^#\/?/, '').split('?')[0];
/** `?bare` hides the frame's bar, so a page can be compared with its original. */
const bare = () => new URLSearchParams(window.location.hash.split('?')[1] ?? '').has('bare');

function App() {
    const slug = useSyncExternalStore(subscribe, route);
    const example = EXAMPLES.find((e) => e.slug === slug);
    const Page = pages.get(slug);

    if (!example || !Page) {
        return (
            <main className="gallery">
                <h1>PlayCanvas React examples</h1>
                <p>Ported from the PlayCanvas Web Components examples. Each runs against the library source in this repo.</p>
                <ul>
                    {EXAMPLES.map((e) => (
                        <li key={e.slug}>
                            <a href={`#/${e.slug}`}>{label(e.slug)}</a>
                        </li>
                    ))}
                </ul>
            </main>
        );
    }

    return (
        // Keyed so moving between examples fully unmounts the previous <Application>.
        <div className="example" key={slug}>
            {!bare() && (
                <header className="bar">
                    <a href="#/">← Examples</a>
                    <span>{label(example.slug)}</span>
                    <a href={original(slug)} target="_blank" rel="noreferrer">
                        Web Components original
                    </a>
                </header>
            )}
            <Suspense fallback={null}>
                <Page />
            </Suspense>
        </div>
    );
}

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <App />
    </StrictMode>
);
