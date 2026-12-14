import type { AppBase, GraphicsDevice } from 'playcanvas';

import type { DeviceTrackerLike, DisposableResource } from './types.ts';

interface TrackedEntry {
    readonly resource: DisposableResource;
    readonly originalDestroy: () => void;
    owner: DeviceResourceTracker | null;
    disposed: boolean;
}

const noop = (): void => undefined;
const guardedEntries = new WeakMap<DisposableResource, TrackedEntry>();
const trackers = new WeakMap<AppBase, DeviceResourceTracker>();

export class DeviceResourceTracker implements DeviceTrackerLike {
    private readonly _app: AppBase;
    private readonly _graphicsDevice: GraphicsDevice | null;
    private readonly _entries = new Map<DisposableResource, TrackedEntry>();
    private _disposed = false;

    constructor(app: AppBase) {
        this._app = app;
        this._graphicsDevice = app.graphicsDevice ?? null;

        if (this._graphicsDevice && typeof this._graphicsDevice.once === 'function') {
            this._graphicsDevice.once('destroy', this._onDeviceDestroy);
        }
    }

    get size(): number {
        return this._entries.size;
    }

    track = (resource: DisposableResource): (() => void) => {
        let entry = guardedEntries.get(resource);

        if (entry) {
            if (entry.disposed) {
                return noop;
            }
        } else {
            const originalDestroy = resource.destroy;
            const createdEntry: TrackedEntry = {
                resource,
                originalDestroy,
                owner: null,
                disposed: false
            };

            resource.destroy = () => {
                if (createdEntry.disposed) {
                    return;
                }
                createdEntry.disposed = true;
                if (createdEntry.owner) {
                    createdEntry.owner._entries.delete(resource);
                    createdEntry.owner = null;
                }
                originalDestroy.call(resource);
            };

            guardedEntries.set(resource, createdEntry);
            entry = createdEntry;
        }

        if (!this._disposed) {
            if (entry.owner && entry.owner !== this) {
                entry.owner._entries.delete(resource);
            }
            entry.owner = this;
            this._entries.set(resource, entry);
        }

        let untracked = false;
        return () => {
            if (untracked) {
                return;
            }
            untracked = true;
            this._entries.delete(resource);
            if (entry.owner === this) {
                entry.owner = null;
            }
        };
    };

    flush = (): void => {
        if (this._entries.size === 0) {
            return;
        }

        const snapshot = Array.from(this._entries.values());
        this._entries.clear();

        for (let i = snapshot.length - 1; i >= 0; i--) {
            const entry = snapshot[i];
            if (entry.owner === this) {
                entry.owner = null;
            }
            if (entry.disposed) {
                continue;
            }
            entry.disposed = true;
            try {
                entry.originalDestroy.call(entry.resource);
            } catch {
                // Isolate individual resource teardown failures so all remaining GPU resources still flush.
            }
        }
    };

    dispose = (flushResources = false): void => {
        if (this._disposed) {
            return;
        }
        this._disposed = true;

        if (this._graphicsDevice && typeof this._graphicsDevice.off === 'function') {
            this._graphicsDevice.off('destroy', this._onDeviceDestroy);
        }

        if (flushResources) {
            this.flush();
        } else {
            this._entries.forEach((entry) => {
                if (entry.owner === this) {
                    entry.owner = null;
                }
            });
            this._entries.clear();
        }

        if (trackers.get(this._app) === this) {
            trackers.delete(this._app);
        }
    };

    private readonly _onDeviceDestroy = (): void => {
        this.flush();
    };
}

export function getDeviceTracker(app: AppBase): DeviceResourceTracker {
    let tracker = trackers.get(app);
    if (!tracker) {
        tracker = new DeviceResourceTracker(app);
        trackers.set(app, tracker);
    }
    return tracker;
}
