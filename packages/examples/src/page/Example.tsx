import type { AppBase } from 'playcanvas';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';

import { currentApp } from './engine.ts';

/**
 * Originals that turn the bar off (`<pc-app loading-bar="false">`) to show a loader of their own.
 * Their ports bring that loader along, so the page leaves them alone.
 */
const OWN_LOADER = ['solar-system', 'scroll-story'];

/**
 * Ports with physics (`<Application usePhysics>`, where the original has `<pc-wasm name="Ammo">`).
 * Their scene is not whole until the physics library has arrived, and the library loads it as a
 * module, which nothing in the application says is on its way. So they are named here.
 */
const PHYSICS = ['basic-physics', 'first-person-controller', 'physics-cluster', 'physics-joints', 'vehicle-physics'];

/**
 * How often the scene's assets are counted, in milliseconds. Often enough that the application
 * is found, and its clock held, within a frame or two of being made.
 */
const EVERY_MS = 20;

/**
 * How many counts in a row must find nothing loading before the scene is shown. One is not
 * enough: an asset that has just arrived may be about to mount something that loads another.
 */
const SETTLED = 5;

/** Covers the bar's 0.2s fade, as in the original. */
const REMOVAL_DELAY_MS = 250;

/**
 * Holds an application's clock still: every frame it runs meanwhile is given no time. Returns
 * what lets it go.
 *
 * Setting `timeScale` to 0 would not last. `<Application>` writes its props onto the application
 * each time it renders, `timeScale` among them, at its default when the port gives none. So the
 * property is stood in for while the hold is on: it reads 0, and what is written to it is kept
 * and becomes its value when the hold is released.
 *
 * Sound does not run on that clock, so it is held too. A sound that is played meanwhile, such as
 * an `autoPlay` slot whose file has arrived, waits and starts with the scene, as in the original.
 */
function holdClock(app: AppBase): () => void {
    let timeScale = app.timeScale;
    Object.defineProperty(app, 'timeScale', {
        configurable: true,
        enumerable: true,
        get: () => 0,
        set: (value: number) => {
            timeScale = value;
        }
    });
    const sound = app.soundManager;
    sound?.suspend();
    return () => {
        Object.defineProperty(app, 'timeScale', {
            configurable: true,
            enumerable: true,
            writable: true,
            value: timeScale
        });
        sound?.resume();
        // A waiting sound starts on the manager's `resume` event, which `resume()` only fires when
        // it had to wake the audio context. One that was never asleep needs telling. Only asked of
        // a scene with sound, because reading `context` creates one.
        if (app.root?.findComponents('sound').length && sound?.context?.state === 'running') {
            sound.fire('resume');
        }
    };
}

interface Loading {
    /** False once every asset the scene asked for has arrived. */
    loading: boolean;
    /** How far along, from 0 to 1. `null` until it can be told, which leaves the bar sweeping. */
    progress: number | null;
}

/**
 * Watches the scene load, and holds its clock still until it has.
 *
 * `<pc-app>` loads every asset before it builds the scene and starts the application, so an
 * original's first frame is the whole scene at time zero. `<Application>` has no such step: it
 * starts at once and the scene arrives piece by piece (a library gap, see STATUS.md). So the
 * page does the waiting from outside. Everything a port loads goes through the application's
 * asset registry, which is counted here (and the physics library, for a port that has it), and
 * time stands still meanwhile so that nothing falls, spins or plays before it can be seen.
 *
 * It counts on a timer, not on the frame or the clock: `pnpm compare` holds both.
 */
function useLoading(enabled: boolean, physics: boolean): Loading {
    const [state, setState] = useState<Loading>({ loading: enabled, progress: null });

    useEffect(() => {
        if (!enabled) return;
        let held: AppBase | null = null;
        let release: (() => void) | null = null;
        let settled = 0;
        let furthest = 0;

        const timer = setInterval(() => {
            // Strict mode and a hot reload both replace the application
            const app = currentApp();
            if (app !== held) {
                release?.();
                release = app ? holdClock(app) : null;
                held = app;
            }
            // An application with nothing under its root has not been given its scene yet.
            if (!app || app.root.children.length === 0) {
                settled = 0;
                return;
            }

            const assets = app.assets.list();
            const pending = assets.filter((asset) => asset.loading).length;
            // The rigid body system has a world once the physics library is in.
            const whole = pending === 0 && (!physics || Boolean(app.systems.rigidbody?.dynamicsWorld));
            settled = whole ? settled + 1 : 0;
            if (settled === SETTLED) {
                clearInterval(timer);
                release?.();
                release = null;
                setState({ loading: false, progress: 1 });
                return;
            }

            // More may be asked for as assets arrive, so the fraction can fall: the bar keeps to
            // the furthest it has been, and is only filled once everything has settled.
            const loaded = assets.filter((asset) => asset.loaded).length;
            if (pending === 0 || loaded === 0) return;
            furthest = Math.max(furthest, loaded / (loaded + pending));
            setState((last) => (last.progress === furthest ? last : { loading: true, progress: furthest }));
        }, EVERY_MS);

        return () => {
            clearInterval(timer);
            release?.();
        };
    }, [enabled, physics]);

    return state;
}

/** The slim bar `<pc-app>` shows while it loads (web-components `src/loading-bar.ts`). */
function LoadingBar({ loading, progress }: Loading) {
    const [removed, setRemoved] = useState(false);
    useEffect(() => {
        if (loading) return;
        const timer = setTimeout(() => setRemoved(true), REMOVAL_DELAY_MS);
        return () => clearTimeout(timer);
    }, [loading]);

    if (removed) return null;
    return (
        <div
            className="loading-bar"
            role="progressbar"
            aria-label="Loading"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress === null ? undefined : Math.round(progress * 100)}
            data-done={loading ? undefined : ''}
        >
            <div
                className={progress === null ? 'sweep' : undefined}
                style={progress === null ? undefined : { transform: `scaleX(${progress})` }}
            />
        </div>
    );
}

/**
 * An example's place on its page. Like `<pc-app>`, it keeps the scene out of sight under a
 * loading bar until all of it has loaded, so that no half-loaded scene is ever shown.
 */
export function Example({ slug, children }: { slug: string; children: ReactNode }) {
    const enabled = !OWN_LOADER.includes(slug);
    const state = useLoading(enabled, PHYSICS.includes(slug));
    return (
        <>
            <div className="example" data-loading={state.loading ? '' : undefined}>
                {children}
            </div>
            {enabled && <LoadingBar {...state} />}
        </>
    );
}
