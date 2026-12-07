import { Suspense, use, useEffect, useState } from 'react';

import type { Example } from '../examples.ts';

import { CopyIcon, OpenIcon } from './icons.tsx';

const SOURCE_URL = 'https://github.com/playcanvas/react/blob/main/packages/examples/';

const files = import.meta.glob<string>('../examples/*.tsx', { query: '?raw', import: 'default' });

/** Each example's source, fetched the first time it is shown. */
const fetched = new Map<string, Promise<string>>();
function source(slug: string) {
    let text = fetched.get(slug);
    if (!text) {
        text = files[`../examples/${slug}.tsx`]();
        fetched.set(slug, text);
        // A fetch that failed is tried again the next time the source is asked for
        text.catch(() => fetched.delete(slug));
    }
    return text;
}

/** The example's own TSX: the file a reader would copy from. */
export function Source({ example }: { example: Example }) {
    const path = `src/examples/${example.slug}.tsx`;
    return (
        <div className="view source">
            <div className="source-bar">
                <span className="source-path">{path}</span>
                {/* Only a secure page may write to the clipboard */}
                {navigator.clipboard && <Copy key={example.slug} text={source(example.slug)} />}
                <a className="source-action" href={`${SOURCE_URL}${path}`} target="_blank" rel="noreferrer">
                    <OpenIcon />
                    GitHub
                </a>
            </div>
            <Suspense fallback={null}>
                <Code text={source(example.slug)} />
            </Suspense>
        </div>
    );
}

function Code({ text }: { text: Promise<string> }) {
    const lines = use(text).replace(/\n$/, '').split('\n');
    return (
        <pre className="source-code">
            <code>
                {lines.map((line, i) => (
                    <span className="source-line" key={i}>
                        {line}
                        {'\n'}
                    </span>
                ))}
            </code>
        </pre>
    );
}

function Copy({ text }: { text: Promise<string> }) {
    const [copied, setCopied] = useState(false);
    useEffect(() => {
        if (!copied) return;
        const timer = setTimeout(() => setCopied(false), 1500);
        return () => clearTimeout(timer);
    }, [copied]);

    return (
        <button
            type="button"
            className="source-action"
            onClick={() => {
                text.then((code) => navigator.clipboard.writeText(code)).then(
                    () => setCopied(true),
                    // Refused, or the source never arrived: the label stays as it is
                    () => undefined
                );
            }}
        >
            <CopyIcon />
            <span aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
        </button>
    );
}
