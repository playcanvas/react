import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { EXAMPLES } from '../examples.ts';
import type { Example } from '../examples.ts';
import type { XrMode } from '../xr.ts';

import { Frame } from './Frame.tsx';
import type { XrOffer } from './Frame.tsx';
import { Grid } from './Grid.tsx';
import { QrDialog } from './QrDialog.tsx';
import { navigate, pageUrl, useActiveExample, useMediaQuery } from './routing.ts';
import { Sidebar } from './Sidebar.tsx';
import { Source } from './Source.tsx';
import { TitleBar } from './TitleBar.tsx';
import type { View } from './TitleBar.tsx';

/** Below this the sidebar is a drawer. */
const MOBILE = '(max-width: 768px)';

/** What the search reads: an example's name and its category. */
const matches = (example: Example, query: string) =>
    `${example.name} ${example.category}`.toLowerCase().includes(query);

/**
 * The examples browser: a sidebar to find an example, a title bar about the
 * one showing, and the example itself in a frame. Its structure and behavior
 * are the Web Components examples browser's.
 */
export function Browser({ embedded }: { embedded: boolean }) {
    const active = useActiveExample();
    const [query, setQuery] = useState('');
    const [view, setView] = useState<View>('example');
    const [drawerOpen, setDrawerOpen] = useState(false);
    const [qr, setQr] = useState<Example | null>(null);
    const [xr, setXr] = useState<XrOffer>({ page: '', modes: [] });
    const [visit, setVisit] = useState(0);

    const sidebar = useRef<HTMLElement>(null);
    const search = useRef<HTMLInputElement>(null);
    const frame = useRef<HTMLIFrameElement>(null);
    const menu = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        document.title = `${active.name} - PlayCanvas React Examples`;
    }, [active]);

    const visible = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q === '' ? EXAMPLES : EXAMPLES.filter((example) => matches(example, q));
    }, [query]);

    // Previous and next step through the visible examples, with no wrap-around. When the active
    // example is itself filtered out, forward enters the visible list at its start and backward
    // at its end.
    const index = visible.indexOf(active);
    const prev = index === -1 ? visible.at(-1) : visible[index - 1];
    const next = index === -1 ? visible[0] : visible[index + 1];

    // On a narrow screen the sidebar is a drawer. Shut, it is only translated off screen, so
    // without `inert` it would still be tabbable: keyboard and screen reader users would traverse
    // an invisible sidebar.
    const mobile = useMediaQuery(MOBILE);
    const drawer = mobile && drawerOpen;
    // Widening the screen shuts the drawer, so narrowing it again doesn't find it open
    useEffect(() => {
        const media = window.matchMedia(MOBILE);
        const onChange = () => !media.matches && setDrawerOpen(false);
        media.addEventListener('change', onChange);
        return () => media.removeEventListener('change', onChange);
    }, []);
    // Focus the open drawer itself rather than the search input, which would pop the soft keyboard
    useEffect(() => {
        if (drawer) sidebar.current?.focus();
    }, [drawer]);

    /** Following a link to an example brings the example itself forward. */
    const show = () => {
        setView('example');
        setDrawerOpen(false);
    };
    /** Opens an example from the list. Asked for again while it is showing, it starts over. */
    const open = (example: Example) => {
        if (example === active) setVisit(visit + 1);
        else navigate(example);
        show();
    };

    // These shortcuts live on the browser's document: once focus is inside the frame, keys go to
    // the example (which may legitimately consume them) until focus returns to the browser. An
    // embed has nothing to step through, and the page around it keeps its keys.
    useEffect(() => {
        if (embedded) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || qr) return;
            const typing = e.target instanceof Element && e.target.closest('input, textarea, select');

            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                // Deliberately active while the search input is focused: filter-then-arrow is the
                // established affordance. Elsewhere, an open view scrolls with the arrows instead.
                if (view !== 'example' && !typing) return;
                const target = e.key === 'ArrowUp' ? prev : next;
                e.preventDefault();
                if (target) navigate(target);
            } else if (e.key === '[' || e.key === ']') {
                if (typing) return;
                const target = e.key === '[' ? prev : next;
                e.preventDefault();
                if (target) navigate(target);
            } else if (e.key === '/' && document.activeElement !== search.current) {
                e.preventDefault();
                // A shut drawer is inert and can't take the focus: open it instead
                if (mobile && !drawer) return setDrawerOpen(true);
                search.current?.focus();
                search.current?.select();
            } else if (e.key === 'Escape' && drawer) {
                setDrawerOpen(false);
                menu.current?.focus();
            } else if (e.key === 'Escape') {
                setView('example');
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    });

    const onXr = useCallback((offer: XrOffer) => setXr(offer), []);
    // Entered from inside the click, so the session the example asks for carries the press: user
    // activation reaches a frame of the same origin
    const enterXr = (mode: XrMode) => frame.current?.contentWindow?.exampleXr?.enter(mode);

    return (
        <div className="browser">
            {!embedded && (
                <Sidebar
                    ref={sidebar}
                    searchRef={search}
                    visible={visible}
                    total={EXAMPLES.length}
                    active={active}
                    query={query}
                    onQuery={setQuery}
                    onOpen={open}
                    onQr={setQr}
                    open={drawer}
                    inert={mobile && !drawer}
                />
            )}
            <main className="main">
                <TitleBar
                    example={active}
                    embedded={embedded}
                    view={view}
                    onView={setView}
                    xr={xr.page === pageUrl(active) ? xr.modes : []}
                    onEnterXr={enterXr}
                    onPrev={prev && (() => navigate(prev))}
                    onNext={next && (() => navigate(next))}
                    onQr={() => setQr(active)}
                    onFullscreen={() => frame.current?.requestFullscreen()}
                    menuRef={menu}
                    menuOpen={drawer}
                    onMenu={() => setDrawerOpen(!drawer)}
                />
                {/* A search in progress keeps the keys: crossing the frame on the way somewhere
                    else must not swallow the rest of a query */}
                <Frame
                    ref={frame}
                    example={active}
                    visit={visit}
                    takesFocus={() => document.activeElement !== search.current}
                    onXr={onXr}
                >
                    {view === 'grid' && <Grid visible={visible} active={active} onFollow={show} />}
                    {view === 'source' && <Source example={active} />}
                </Frame>
            </main>
            {drawer && (
                <div className="sidebar-overlay open" role="presentation" onClick={() => setDrawerOpen(false)} />
            )}
            <QrDialog example={qr} onClose={() => setQr(null)} />
        </div>
    );
}
