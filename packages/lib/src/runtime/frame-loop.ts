import type { AppBase } from 'playcanvas';
import { useLayoutEffect, useRef } from 'react';

import { useStore } from './store.ts';
import type { AppStoreState } from './store.ts';
import type { FramePhase, UpdateCallback } from './types.ts';

export interface UpdateCallbackRef {
    current: UpdateCallback;
}

export interface UpdateEntry {
    readonly cbRef: UpdateCallbackRef;
    readonly priority: number;
    readonly order: number;
    active: boolean;
}

interface PhaseBucket {
    readonly eventName: string;
    readonly entries: UpdateEntry[];
    attached: boolean;
    dirtySort: boolean;
    needsCompact: boolean;
    iterating: number;
    readonly handler: (dt?: number) => void;
}

const PHASE_EVENTS: Record<FramePhase, string> = {
    preUpdate: 'frameupdate',
    update: 'update',
    preRender: 'prerender',
    postRender: 'postrender'
};

const ALL_PHASES: readonly FramePhase[] = ['preUpdate', 'update', 'preRender', 'postRender'];

function compareEntries(a: UpdateEntry, b: UpdateEntry): number {
    if (a.priority !== b.priority) {
        return a.priority - b.priority;
    }
    return a.order - b.order;
}

function compactEntries(entries: UpdateEntry[]): void {
    let write = 0;
    for (let read = 0; read < entries.length; read++) {
        const entry = entries[read];
        if (entry.active) {
            if (write !== read) {
                entries[write] = entry;
            }
            write++;
        }
    }
    entries.length = write;
}

const noop = (): void => undefined;

const managers = new WeakMap<AppBase, FrameLoopManager>();

export class FrameLoopManager {
    private readonly _app: AppBase;
    private readonly _buckets: Record<FramePhase, PhaseBucket>;
    private _nextOrder = 0;
    private _lastDt = 0;
    private _disposed = false;

    constructor(app: AppBase) {
        this._app = app;
        this._buckets = {
            preUpdate: this._createBucket('preUpdate'),
            update: this._createBucket('update'),
            preRender: this._createBucket('preRender'),
            postRender: this._createBucket('postRender')
        };

        if (typeof app.once === 'function') {
            app.once('destroy', this._onDestroy);
        }
    }

    subscribe(phase: FramePhase, cbRef: UpdateCallbackRef, priority = 0): () => void {
        if (this._disposed) {
            return noop;
        }

        const bucket = this._buckets[phase];
        const entry: UpdateEntry = {
            cbRef,
            priority,
            order: this._nextOrder++,
            active: true
        };

        const entries = bucket.entries;
        if (entries.length > 0 && entries[entries.length - 1].priority > priority) {
            bucket.dirtySort = true;
        }
        entries.push(entry);

        if (!bucket.attached) {
            bucket.attached = true;
            this._app.on(bucket.eventName, bucket.handler);
        }

        let removed = false;
        return () => {
            if (removed) {
                return;
            }
            removed = true;
            entry.active = false;
            if (bucket.iterating > 0) {
                bucket.needsCompact = true;
            } else {
                const idx = entries.indexOf(entry);
                if (idx !== -1) {
                    entries.splice(idx, 1);
                }
            }
        };
    }

    dispose(): void {
        if (this._disposed) {
            return;
        }
        this._disposed = true;

        if (typeof this._app.off === 'function') {
            this._app.off('destroy', this._onDestroy);
        }

        for (let i = 0; i < ALL_PHASES.length; i++) {
            const bucket = this._buckets[ALL_PHASES[i]];
            if (bucket.attached && typeof this._app.off === 'function') {
                this._app.off(bucket.eventName, bucket.handler);
            }
            bucket.attached = false;
            const entries = bucket.entries;
            for (let j = 0; j < entries.length; j++) {
                entries[j].active = false;
            }
            entries.length = 0;
            bucket.dirtySort = false;
            bucket.needsCompact = false;
        }

        if (managers.get(this._app) === this) {
            managers.delete(this._app);
        }
    }

    private _createBucket(phase: FramePhase): PhaseBucket {
        const bucket: PhaseBucket = {
            eventName: PHASE_EVENTS[phase],
            entries: [],
            attached: false,
            dirtySort: false,
            needsCompact: false,
            iterating: 0,
            handler: (arg?: number) => {
                let dt: number;
                if (phase === 'preUpdate') {
                    // PlayCanvas 'frameupdate' emits milliseconds; normalize to seconds.
                    dt = typeof arg === 'number' ? arg / 1000 : 0;
                    this._lastDt = dt;
                } else if (phase === 'update') {
                    dt = typeof arg === 'number' ? arg : 0;
                    this._lastDt = dt;
                } else {
                    // PlayCanvas 'prerender' and 'postrender' emit no arguments; pass last frame dt.
                    dt = typeof arg === 'number' ? arg : this._lastDt;
                }
                this._dispatch(bucket, dt);
            }
        };
        return bucket;
    }

    private _dispatch(bucket: PhaseBucket, dt: number): void {
        const entries = bucket.entries;
        if (entries.length === 0) {
            return;
        }

        if (bucket.dirtySort && bucket.iterating === 0) {
            entries.sort(compareEntries);
            bucket.dirtySort = false;
        }

        bucket.iterating++;
        try {
            const len = entries.length;
            for (let i = 0; i < len; i++) {
                const entry = entries[i];
                if (entry.active) {
                    entry.cbRef.current(dt);
                }
            }
        } finally {
            bucket.iterating--;
            if (bucket.iterating === 0) {
                if (bucket.needsCompact) {
                    compactEntries(entries);
                    bucket.needsCompact = false;
                }
                if (bucket.dirtySort) {
                    entries.sort(compareEntries);
                    bucket.dirtySort = false;
                }
            }
        }
    }

    private readonly _onDestroy = (): void => {
        this.dispose();
    };
}

export function getFrameLoopManager(app: AppBase): FrameLoopManager {
    let manager = managers.get(app);
    if (!manager) {
        manager = new FrameLoopManager(app);
        managers.set(app, manager);
    }
    return manager;
}

const selectApp = (state: AppStoreState): AppBase => state.app;

export function useUpdate(callback: UpdateCallback, priority = 0, phase: FramePhase = 'update'): void {
    const app = useStore(selectApp);
    const cbRef = useRef<UpdateCallback>(callback);

    useLayoutEffect(() => {
        cbRef.current = callback;
    }, [callback]);

    useLayoutEffect(() => {
        const manager = getFrameLoopManager(app);
        return manager.subscribe(phase, cbRef, priority);
    }, [app, phase, priority]);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function useAppEvent(event: string, callback: (...args: any[]) => void): void {
    const app = useStore(selectApp);
    const cbRef = useRef(callback);

    useLayoutEffect(() => {
        cbRef.current = callback;
    }, [callback]);

    useLayoutEffect(() => {
        function trampoline(): void {
            // eslint-disable-next-line prefer-rest-params -- Forward the engine arguments without a rest array per frame.
            Reflect.apply(cbRef.current, undefined, arguments);
        }

        app.on(event, trampoline);
        return () => {
            app.off(event, trampoline);
        };
    }, [app, event]);
}
