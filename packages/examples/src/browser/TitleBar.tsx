import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { original } from '../assets.ts';
import { pagePath } from '../examples.ts';
import type { Example } from '../examples.ts';
import type { XrMode } from '../xr.ts';

import {
    FullscreenIcon,
    GridIcon,
    MenuIcon,
    MoreIcon,
    NextIcon,
    OpenIcon,
    OriginalIcon,
    PrevIcon,
    QrIcon,
    SourceIcon
} from './icons.tsx';
import { hrefOf, useMediaQuery } from './routing.ts';

/** The view over the frame: the example itself, the grid of all of them, or its source. */
export type View = 'example' | 'grid' | 'source';

interface TitleBarProps {
    example: Example;
    /** Framed by another page: one example, with nothing to browse to. */
    embedded: boolean;
    view: View;
    onView: (view: View) => void;
    /** The ways into XR the example offers on this device. */
    xr: XrMode[];
    onEnterXr: (mode: XrMode) => void;
    /** Steps to the previous or next example; undefined at either end of the list. */
    onPrev?: () => void;
    onNext?: () => void;
    onQr: () => void;
    onFullscreen: () => void;
    /** The button that opens the sidebar on a narrow screen. */
    menuRef: RefObject<HTMLButtonElement | null>;
    menuOpen: boolean;
    onMenu: () => void;
}

export function TitleBar({
    example,
    embedded,
    view,
    onView,
    xr,
    onEnterXr,
    onPrev,
    onNext,
    onQr,
    onFullscreen,
    menuRef,
    menuOpen,
    onMenu
}: TitleBarProps) {
    const title = useRef<HTMLHeadingElement>(null);
    const prev = useRef<HTMLButtonElement>(null);
    const next = useRef<HTMLButtonElement>(null);
    const actions = useRef<HTMLDivElement>(null);

    // Never strand keyboard focus on a control that just disabled itself
    const canPrev = !!onPrev;
    const canNext = !!onNext;
    useEffect(() => {
        const focused = document.activeElement;
        if (!canPrev && focused === prev.current) (canNext ? next : title).current?.focus();
        else if (!canNext && focused === next.current) (canPrev ? prev : title).current?.focus();
    }, [canPrev, canNext]);

    // On a narrow screen the actions are a menu, which an action taken should close, and so
    // should the screen widening, which puts them back in the bar
    const closeMenu = () => {
        // Without popovers there is no menu, and :popover-open would not even parse
        const menu = actions.current;
        if (menu && typeof menu.hidePopover === 'function' && menu.matches(':popover-open')) menu.hidePopover();
    };
    const narrow = useMediaQuery('(max-width: 540px)');
    useEffect(closeMenu, [narrow]);
    const act = (action?: () => void) => () => {
        closeMenu();
        action?.();
    };

    const toggle = (target: View) => () => onView(view === target ? 'example' : target);
    // An embed opens the whole browser at its example, rather than the example on its own
    const openLabel = embedded ? 'Open in the examples browser' : 'Open in new tab';

    return (
        <header className="title-bar">
            {!embedded && (
                <button
                    type="button"
                    className="menu-toggle title-bar-button"
                    aria-label="Menu"
                    aria-expanded={menuOpen}
                    aria-controls="sidebar"
                    onClick={onMenu}
                    ref={menuRef}
                >
                    <MenuIcon />
                </button>
            )}
            <h1 className="example-title" aria-live="polite" tabIndex={-1} ref={title}>
                <span className="example-category">{example.category}</span>
                <span className="example-separator" aria-hidden="true">
                    /
                </span>
                <span className="example-name">{example.name}</span>
            </h1>
            {/* The example's ways into XR, each shown only while this device can enter it */}
            {xr.map((mode) => (
                <button
                    key={mode}
                    type="button"
                    className="title-bar-xr-button"
                    aria-label={`Enter ${mode}`}
                    title={`Enter ${mode}`}
                    onClick={() => onEnterXr(mode)}
                >
                    <span className={`xr-icon icon-${mode.toLowerCase()}`} aria-hidden="true" />
                    {mode}
                </button>
            ))}
            {!embedded && (
                <>
                    <div className="title-bar-nav">
                        <button
                            type="button"
                            className="title-bar-button"
                            aria-label="Previous example"
                            aria-keyshortcuts="["
                            title="Previous example"
                            disabled={!onPrev}
                            onClick={onPrev}
                            ref={prev}
                        >
                            <PrevIcon />
                        </button>
                        <button
                            type="button"
                            className="title-bar-button"
                            aria-label="Next example"
                            aria-keyshortcuts="]"
                            title="Next example"
                            disabled={!onNext}
                            onClick={onNext}
                            ref={next}
                        >
                            <NextIcon />
                        </button>
                        <button
                            type="button"
                            className="title-bar-button"
                            aria-label="All examples"
                            aria-pressed={view === 'grid'}
                            title="All examples"
                            onClick={toggle('grid')}
                        >
                            <GridIcon />
                        </button>
                    </div>
                    <div className="title-bar-divider" role="presentation" />
                </>
            )}
            {/* The example's actions: a row of icons, or on a narrow screen a menu behind this
                button, where each action shows its name */}
            <button
                type="button"
                className="more-toggle title-bar-button"
                popoverTarget="title-bar-actions"
                aria-label="More actions"
                title="More actions"
            >
                <MoreIcon />
            </button>
            <div className="title-bar-actions" id="title-bar-actions" popover="auto" ref={actions}>
                <button
                    type="button"
                    className="title-bar-button"
                    aria-pressed={view === 'source'}
                    title="View source"
                    onClick={act(toggle('source'))}
                >
                    <SourceIcon />
                    <span className="title-bar-label">View source</span>
                </button>
                <a
                    className="title-bar-button"
                    href={original(example.slug)}
                    target="_blank"
                    rel="noreferrer"
                    title="Open the Web Components original"
                    onClick={act()}
                >
                    <OriginalIcon />
                    <span className="title-bar-label">Web Components original</span>
                </a>
                <div className="title-bar-divider" role="presentation" />
                <button type="button" className="title-bar-button" title="View QR code for mobile" onClick={act(onQr)}>
                    <QrIcon />
                    <span className="title-bar-label">Show QR code</span>
                </button>
                <a
                    className="title-bar-button"
                    href={embedded ? hrefOf(example) : pagePath(example)}
                    target="_blank"
                    rel="noreferrer"
                    title={openLabel}
                    onClick={act()}
                >
                    <OpenIcon />
                    <span className="title-bar-label">{openLabel}</span>
                </a>
                {/* The frame fills the screen rather than the browser: the example on its own, until Esc */}
                {document.fullscreenEnabled && (
                    <button type="button" className="title-bar-button" title="Fullscreen" onClick={act(onFullscreen)}>
                        <FullscreenIcon />
                        <span className="title-bar-label">Fullscreen</span>
                    </button>
                )}
            </div>
        </header>
    );
}
