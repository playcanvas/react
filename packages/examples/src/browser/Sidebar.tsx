import { useEffect, useRef } from 'react';
import type { KeyboardEvent, RefObject } from 'react';

import { pagePath } from '../examples.ts';
import type { Example } from '../examples.ts';

import { byCategory } from './group.ts';
import { CloseIcon, GitHubIcon, OpenIcon, QrIcon, SearchIcon } from './icons.tsx';
import { followsHere, hrefOf } from './routing.ts';

const GITHUB_URL = 'https://github.com/playcanvas/react';

interface SidebarProps {
    ref: RefObject<HTMLElement | null>;
    searchRef: RefObject<HTMLInputElement | null>;
    /** The examples the search leaves, in list order. */
    visible: Example[];
    total: number;
    active: Example;
    query: string;
    onQuery: (query: string) => void;
    /** An example was picked: by its link, or by Enter in the search, which takes the first found. */
    onOpen: (example: Example) => void;
    onQr: (example: Example) => void;
    /** On a narrow screen the sidebar is a drawer, open or shut. */
    open: boolean;
    /** Shut and off screen: out of the tab order too. */
    inert: boolean;
}

export function Sidebar({
    ref,
    searchRef,
    visible,
    total,
    active,
    query,
    onQuery,
    onOpen,
    onQr,
    open,
    inert
}: SidebarProps) {
    return (
        <aside className={open ? 'sidebar open' : 'sidebar'} id="sidebar" tabIndex={-1} inert={inert} ref={ref}>
            <header className="header">
                <img src="img/playcanvas-192.png" alt="PlayCanvas Logo" className="logo" width="32" height="32" />
                <h2>
                    PlayCanvas <span>React</span>
                </h2>
                <a
                    className="github-link"
                    href={GITHUB_URL}
                    target="_blank"
                    rel="noreferrer"
                    aria-label="View on GitHub"
                >
                    <GitHubIcon />
                </a>
            </header>
            <Search
                ref={searchRef}
                query={query}
                onQuery={onQuery}
                count={`${visible.length}/${total}`}
                onEnter={() => visible[0] && onOpen(visible[0])}
            />
            <nav className="example-list" aria-label="Examples">
                {byCategory(visible).map(([category, examples]) => (
                    <section className="category" key={category}>
                        <h3 className="category-title">{category}</h3>
                        <ul className="category-list">
                            {examples.map((example) => (
                                <Row
                                    key={example.slug}
                                    example={example}
                                    active={example === active}
                                    onOpen={onOpen}
                                    onQr={onQr}
                                />
                            ))}
                        </ul>
                    </section>
                ))}
                {visible.length === 0 && (
                    <p className="no-results" role="status">
                        No examples found
                    </p>
                )}
            </nav>
        </aside>
    );
}

interface SearchProps {
    ref: RefObject<HTMLInputElement | null>;
    query: string;
    onQuery: (query: string) => void;
    count: string;
    onEnter: () => void;
}

function Search({ ref, query, onQuery, count, onEnter }: SearchProps) {
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Escape') {
            // preventDefault marks the key as handled, so the browser's own handler does not also
            // close the drawer or the open view: dismissal is layered, innermost first
            e.preventDefault();
            if (query) onQuery('');
            else e.currentTarget.blur();
        } else if (e.key === 'Enter') {
            onEnter();
        }
    };

    return (
        <div className="search">
            <SearchIcon />
            <input
                type="search"
                className="search-input"
                placeholder="Search examples"
                autoComplete="off"
                spellCheck={false}
                aria-label="Search examples"
                value={query}
                onChange={(e) => onQuery(e.target.value)}
                onKeyDown={onKeyDown}
                ref={ref}
            />
            <kbd className="search-kbd" aria-hidden="true">
                /
            </kbd>
            <span className="search-count" aria-hidden="true">
                {count}
            </span>
            <button
                type="button"
                className="search-clear"
                aria-label="Clear search"
                onClick={() => {
                    onQuery('');
                    ref.current?.focus();
                }}
            >
                <CloseIcon />
            </button>
        </div>
    );
}

interface RowProps {
    example: Example;
    active: boolean;
    onOpen: (example: Example) => void;
    onQr: (example: Example) => void;
}

function Row({ example, active, onOpen, onQr }: RowProps) {
    const link = useRef<HTMLAnchorElement>(null);

    // The active row is kept in view however it became active: a key, the grid, back and forward
    useEffect(() => {
        if (active) link.current?.scrollIntoView({ block: 'nearest' });
    }, [active]);

    // The row's actions are siblings of the anchor, never children: interactive elements must not
    // nest. The anchor stretches over the whole row via CSS.
    return (
        <li className={active ? 'example-row active' : 'example-row'}>
            <a
                className="example-link"
                href={hrefOf(example)}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                    if (!followsHere(e)) return;
                    e.preventDefault();
                    onOpen(example);
                }}
                ref={link}
            >
                {example.name}
            </a>
            <div className="row-actions">
                <button
                    type="button"
                    className="row-action"
                    aria-label={`Show QR code for ${example.name}`}
                    title="View QR code for mobile"
                    onClick={() => onQr(example)}
                >
                    <QrIcon />
                </button>
                <a
                    className="row-action"
                    href={pagePath(example)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${example.name} in a new tab`}
                    title="Open in new tab"
                >
                    <OpenIcon />
                </a>
            </div>
        </li>
    );
}
