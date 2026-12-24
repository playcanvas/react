import { render, waitFor } from '@testing-library/react';
import { NullGraphicsDevice, Script, ScriptComponent } from 'playcanvas';
import type { AppBase } from 'playcanvas';
import { Component } from 'react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Application, Entity, Script as SceneScript, useTexture } from '../index.ts';

const noop = (): void => undefined;
const createDevice = async (canvas: HTMLCanvasElement) => new NullGraphicsDevice(canvas);

class Boundary extends Component<{ onCatch: (error: unknown) => void; children: ReactNode }, { failed: boolean }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    componentDidCatch(error: unknown) {
        this.props.onCatch(error);
    }
    render() {
        return this.state.failed ? <p>scene failed</p> : this.props.children;
    }
}

function Broken(): ReactNode {
    throw new Error('scene boom');
}

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('<Application> sizing', () => {
    it('keeps the canvas at the size of its container, not of the window', async () => {
        let notify: ResizeObserverCallback = noop;
        vi.stubGlobal(
            'ResizeObserver',
            class {
                constructor(cb: ResizeObserverCallback) {
                    notify = cb;
                }
                observe = noop;
                unobserve = noop;
                disconnect = noop;
            }
        );
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
        vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
        const onReady = vi.fn();
        const { container } = render(<Application frameloop="manual" createDevice={createDevice} onReady={onReady} />);
        await waitFor(() => expect(onReady).toHaveBeenCalled());

        const app = onReady.mock.calls[0][0] as AppBase;
        const resize = vi.spyOn(app.graphicsDevice, 'resizeCanvas');
        notify([{ contentRect: { width: 400, height: 300 } } as ResizeObserverEntry], {} as ResizeObserver);

        const { style } = container.querySelector('canvas')!;
        expect([style.width, style.height]).toEqual(['100%', '100%']);
        expect(resize).toHaveBeenLastCalledWith(400, 300);
    });
});

describe('<Application> scene errors', () => {
    it('calls onError once when a component in the scene throws', async () => {
        vi.spyOn(console, 'error').mockImplementation(noop);
        const onError = vi.fn();
        render(
            <Application frameloop="manual" createDevice={createDevice} onError={onError}>
                <Broken />
            </Application>
        );
        await waitFor(() => expect(onError).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(onError.mock.calls.map(([e]) => (e as Error).message)).toEqual(['scene boom']);
    });

    it('reaches an error boundary around <Application> when there is no onError', async () => {
        vi.spyOn(console, 'error').mockImplementation(noop);
        const onCatch = vi.fn();
        const { findByText } = render(
            <Boundary onCatch={onCatch}>
                <Application frameloop="manual" createDevice={createDevice}>
                    <Broken />
                </Application>
            </Boundary>
        );
        await findByText('scene failed');
        expect((onCatch.mock.calls[0][0] as Error).message).toBe('scene boom');
    });

    it('reports a script that throws in initialize() and leaves other scenes working', async () => {
        vi.spyOn(console, 'error').mockImplementation(noop);
        // The engine's debug build, which tests load, catches this; its release build does not
        const internals = ScriptComponent.prototype as unknown as {
            _scriptMethod: (script: Record<string, (arg: unknown) => void>, method: string, arg: unknown) => void;
        };
        vi.spyOn(internals, '_scriptMethod').mockImplementation((script, method, arg) => {
            script[method](arg);
        });
        class Throws extends Script {
            static scriptName = 'throws';
            initialize() {
                throw new Error('init boom');
            }
        }
        const onError = vi.fn();
        let app: AppBase | undefined;
        render(
            <Application frameloop="manual" createDevice={createDevice} onError={onError} onReady={(a) => (app = a)}>
                <Entity name="first">
                    <SceneScript script={Throws} />
                </Entity>
            </Application>
        );
        await waitFor(() => expect(onError).toHaveBeenCalled());
        expect((onError.mock.calls[0][0] as Error).message).toBe('init boom');
        expect(app).toBeDefined();

        let other: AppBase | undefined;
        render(
            <Application frameloop="manual" createDevice={createDevice} onReady={(a) => (other = a)}>
                <Entity name="second" />
            </Application>
        );
        await waitFor(() => expect(other?.root.findByName('second')).toBeTruthy());
    });
});

describe('<Application> loading progress', () => {
    it('streams onLoadingProgress while the scene is suspended behind fallback', async () => {
        const progressUpdates: number[] = [];
        let loadedAsset: { fire: (event: string, ...args: unknown[]) => void } | null = null;
        const origLoad = (await import('playcanvas')).AssetRegistry.prototype.load;
        vi.spyOn((await import('playcanvas')).AssetRegistry.prototype, 'load').mockImplementation(function (
            this: unknown,
            asset: unknown
        ) {
            loadedAsset = asset as { fire: (event: string, ...args: unknown[]) => void };
            void origLoad;
        });

        function SuspendedScene() {
            useTexture('/hero.png');
            return <Entity name="loaded" />;
        }

        const { queryByText } = render(
            <Application
                frameloop="manual"
                createDevice={createDevice}
                fallback={<div>loading...</div>}
                onLoadingProgress={(p) => progressUpdates.push(p)}
            >
                <SuspendedScene />
            </Application>
        );

        await waitFor(() => {
            expect(queryByText('loading...')).toBeTruthy();
            expect(loadedAsset).not.toBeNull();
        });
        expect(progressUpdates).toContain(0);

        loadedAsset!.fire('progress', 50, 100);
        await waitFor(() => expect(progressUpdates).toContain(0.5));

        loadedAsset!.fire('load');
        await waitFor(() => {
            expect(queryByText('loading...')).toBeNull();
            expect(progressUpdates.at(-1)).toBe(1);
        });
    });
});
