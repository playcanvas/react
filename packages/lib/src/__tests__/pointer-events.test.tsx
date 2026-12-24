import { Application as PcApplication, ElementInput, NullGraphicsDevice } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Entity, createPortal } from '../index.ts';
import type { PlayCanvasRoot } from '../index.ts';
import { createInternalRoot } from '../reconciler/create-root.ts';
import { PointerManager } from '../runtime/pointer.ts';
import { act } from '../testing.ts';

let app: PcApplication;
let canvas: HTMLCanvasElement;
let root: PlayCanvasRoot;
let elementInput: ElementInput;
let picks: number;
let pickDelay: number;
let log: string[];

/** What is where: the entity named after the first range that holds x. */
let layout: [name: string, from: number, to: number][];
const at = (x: number) => app.root.findByName(layout.find(([, from, to]) => x >= from && x < to)?.[0] ?? '');

const pick = async (x: number) => {
    picks++;
    const entity = at(x) as PcEntity | null;
    if (pickDelay) await new Promise((resolve) => setTimeout(resolve, pickDelay));
    return entity && { entity };
};

const wait = (ms: number) =>
    act(async () => {
        await vi.advanceTimersByTimeAsync(ms);
    });
const fire = (type: string, x: number, init: PointerEventInit = {}, target: EventTarget = canvas) => {
    target.dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: 10, pointerId: 1, ...init }));
};
const send = async (...args: Parameters<typeof fire>) => {
    fire(...args);
    await wait(pickDelay);
};
const on = (name: string, ...types: string[]) =>
    Object.fromEntries(types.map((type) => [`on${type}`, () => log.push(`${name} ${type}`)]));
const render = (scene: ReactNode) =>
    act(async () => {
        root.render(scene);
    });

beforeEach(() => {
    vi.useFakeTimers();
    canvas = document.createElement('canvas');
    document.body.append(canvas);
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 }) as DOMRect;
    elementInput = new ElementInput(canvas);
    app = new PcApplication(canvas, { graphicsDevice: new NullGraphicsDevice(canvas), elementInput });
    root = createInternalRoot(app, { frameloop: 'manual', pointer: new PointerManager(app, canvas, { pick }) });
    picks = 0;
    pickDelay = 0;
    log = [];
    layout = [
        ['a', 0, 100],
        ['b', 100, 200]
    ];
});

afterEach(async () => {
    await act(async () => root.unmount());
    app.destroy();
    canvas.remove();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('hover', () => {
    it.each([8, 16])('works while the pointer keeps moving every %i ms and a pick takes 20 ms', async (interval) => {
        pickDelay = 20;
        await render(<Entity name="a" {...on('a', 'PointerEnter', 'PointerMove')} />);
        for (let i = 0; i < 40; i++) {
            fire('pointermove', i);
            await wait(interval);
        }
        expect(log.filter((e) => e === 'a PointerEnter')).toHaveLength(1);
        expect(log.filter((e) => e === 'a PointerMove').length).toBeGreaterThan(5);
        expect(picks).toBeLessThan(40);
    });

    it('goes from one entity to the next in order', async () => {
        await render(
            <Entity name="parent" {...on('parent', 'PointerEnter', 'PointerLeave')}>
                <Entity name="a" {...on('a', 'PointerEnter', 'PointerLeave')} />
                <Entity name="b" {...on('b', 'PointerEnter', 'PointerLeave')} />
            </Entity>
        );
        await send('pointermove', 50);
        await send('pointermove', 150);
        await send('pointerleave', 900);
        expect(log).toEqual([
            'parent PointerEnter',
            'a PointerEnter',
            'a PointerLeave',
            'b PointerEnter',
            'b PointerLeave',
            'parent PointerLeave'
        ]);
    });

    it('enters and leaves for a tap on a touch screen', async () => {
        await render(<Entity name="a" {...on('a', 'PointerEnter', 'PointerDown', 'Click', 'PointerLeave')} />);
        await send('pointerdown', 50, { pointerType: 'touch' });
        await send('pointerup', 50, { pointerType: 'touch' });
        await send('pointerleave', 50, { pointerType: 'touch' });
        expect(log).toEqual(['a PointerEnter', 'a PointerDown', 'a Click', 'a PointerLeave']);
    });

    it('does not pick when nothing listens for it', async () => {
        await render(<Entity name="a" {...on('a', 'Click')} />);
        await send('pointermove', 50);
        await send('wheel', 50);
        expect(picks).toBe(0);
    });
});

describe('click', () => {
    it.each(['stopPropagation', 'stopImmediatePropagation'] as const)(
        'is kept from the parent by %s()',
        async (stop) => {
            await render(
                <Entity name="parent" {...on('parent', 'Click')}>
                    <Entity name="a" onClick={(e) => e[stop]()} />
                </Entity>
            );
            await send('pointerdown', 50);
            await send('pointerup', 50);
            expect(log).toEqual([]);
        }
    );

    it('is for the main button only', async () => {
        await render(<Entity name="a" {...on('a', 'Click', 'PointerDown')} />);
        for (const button of [2, 1, 0]) {
            await send('pointerdown', 50, { button });
            await send('pointerup', 50, { button });
        }
        expect(log).toEqual(['a PointerDown', 'a PointerDown', 'a PointerDown', 'a Click']);
    });

    it('is not fired after a drag, nor is a double click', async () => {
        await render(<Entity name="a" {...on('a', 'Click', 'DoubleClick')} />);
        await send('pointerdown', 10);
        await send('pointerup', 60);
        await send('dblclick', 60);
        expect(log).toEqual([]);

        for (let i = 0; i < 2; i++) {
            await send('pointerdown', 50);
            await send('pointerup', 50);
        }
        await send('dblclick', 50);
        expect(log).toEqual(['a Click', 'a Click', 'a DoubleClick']);
    });

    it('is not fired when the pointer was released outside the canvas', async () => {
        await render(<Entity name="a" {...on('a', 'Click', 'PointerUp')} />);
        await send('pointerdown', 50);
        await send('pointerup', 900, {}, document.body);
        await send('pointerup', 50);
        expect(log).toEqual(['a PointerUp']);
    });

    it('bubbles out of a portal', async () => {
        await render(<Entity name="host" {...on('host', 'Click')} />);
        const host = app.root.findByName('host') as PcEntity;
        layout = [['inner', 0, 100]];
        await render(
            <>
                <Entity name="host" {...on('host', 'Click')} />
                {createPortal(<Entity name="inner" {...on('inner', 'Click')} />, host)}
            </>
        );
        await send('pointerdown', 50);
        await send('pointerup', 50);
        expect(log).toEqual(['inner Click', 'host Click']);
    });
});

describe('UI elements', () => {
    beforeEach(() => {
        // The hit test needs a rendered screen. Here, the element called "button" covers x from 0 to 100
        const input = elementInput as unknown as { _getTargetElement: (...args: unknown[]) => unknown };
        const byCoords = elementInput as unknown as {
            _getTargetElementByCoords: (camera: unknown, x: number, y: number) => unknown;
        };
        vi.spyOn(byCoords, '_getTargetElementByCoords').mockImplementation((_camera, x) => {
            const entity = x < 100 && app.root.findByName('button');
            return entity ? { entity, fire: () => undefined } : null;
        });
        vi.spyOn(input, '_getTargetElement').mockReturnValue(null);
        const camera = app.root.findByName('camera') as PcEntity | null;
        if (!camera) {
            const entity = new (app.root.constructor as new (name: string) => PcEntity)('camera');
            entity.addComponent('camera');
            app.root.addChild(entity);
        }
    });

    it('hide what is behind them, from the first event on', async () => {
        await render(
            <>
                <Entity name="button" />
                <Entity name="a" {...on('a', 'PointerEnter', 'Click')} />
            </>
        );
        await send('pointermove', 50);
        await send('pointerdown', 50, { pointerType: 'touch', pointerId: 2 });
        await send('pointerup', 50, { pointerType: 'touch', pointerId: 2 });
        expect(log).toEqual([]);
    });

    it('do not swallow the next tap beside them', async () => {
        await render(
            <>
                <Entity name="button" />
                <Entity name="b" {...on('b', 'Click')} />
            </>
        );
        for (const x of [50, 150]) {
            await send('pointerdown', x);
            await send('pointerup', x);
            canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: 10 }));
        }
        expect(log).toEqual(['b Click']);
    });

    it('get events themselves', async () => {
        await render(<Entity name="button" {...on('button', 'Click')} />);
        await send('pointermove', 50);
        canvas.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 50, clientY: 10 }));
        await send('pointerdown', 50);
        await send('pointerup', 50);
        expect(log).toEqual(['button Click']);
    });
});

describe('capture', () => {
    const drag = {
        onPointerDown: (e: { setPointerCapture: () => void }) => {
            log.push('a down');
            e.setPointerCapture();
        }
    };

    it('ends on release, even if nothing listens for presses any more', async () => {
        await render(<Entity name="a" {...drag} {...on('a', 'PointerMove')} />);
        await send('pointerdown', 50);
        await render(
            <>
                <Entity name="a" {...on('a', 'PointerMove')} />
                <Entity name="b" {...on('b', 'PointerEnter')} />
            </>
        );
        await send('pointermove', 150);
        await send('pointerup', 150);
        await send('pointermove', 151);
        expect(log).toEqual(['a down', 'a PointerMove', 'b PointerEnter']);
    });

    it('ends when the pointer is released outside the canvas during a slow pick', async () => {
        pickDelay = 20;
        await render(
            <>
                <Entity name="a" {...drag} {...on('a', 'PointerMove', 'PointerUp')} />
                <Entity name="b" {...on('b', 'PointerEnter')} />
            </>
        );
        fire('pointermove', 50);
        fire('pointerdown', 50);
        fire('pointerup', 900, {}, document.body);
        await wait(100);
        await send('pointermove', 150);
        expect(log).toEqual(['a PointerMove', 'a down', 'a PointerUp', 'b PointerEnter']);
    });
});

describe('presses released outside the canvas', () => {
    const press = {
        onPointerDown: (e: { type: string; setPointerCapture: () => void }) => {
            e.setPointerCapture();
            log.push(e.type);
        },
        onPointerUp: (e: { type: string }) => log.push(e.type),
        onPointerCancel: (e: { type: string }) => log.push(e.type)
    };

    it.each(['pointerup', 'pointercancel'])(
        'get %s after a pointerdown that is still being picked',
        async (release) => {
            pickDelay = 20;
            await render(<Entity name="a" {...press} {...on('a', 'Click')} />);
            fire('pointerdown', 50);
            fire(release, 900, {}, window);
            expect(log).toEqual([]);
            await wait(50);
            expect(log).toEqual(['pointerdown', release]);
            expect(picks).toBe(1);
            await send('pointerup', 50);
            expect(log).toEqual(['pointerdown', release, 'pointerup']);
        }
    );

    it('stay in order when two of the same pointer wait behind hover picks', async () => {
        pickDelay = 20;
        await render(<Entity name="a" {...press} onPointerMove={() => undefined} />);
        for (const release of ['pointerup', 'pointercancel']) {
            fire('pointermove', 50);
            fire('pointerdown', 50);
            fire(release, 900, {}, window);
        }
        await wait(200);
        expect(log).toEqual(['pointerdown', 'pointerup', 'pointerdown', 'pointercancel']);
    });
});

describe('handlers', () => {
    it('change without touching the listeners, and stop picking for what they no longer need', async () => {
        const [first, second, move] = [vi.fn(), vi.fn(), vi.fn()];
        const scene = (wheel?: () => void, hover?: () => void) => (
            <Entity name="a" onWheel={wheel} onPointerMove={hover} />
        );
        await render(scene(first, move));
        const add = vi.spyOn(canvas, 'addEventListener');
        const remove = vi.spyOn(canvas, 'removeEventListener');
        const wheel = async () => {
            canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 4, clientX: 50 }));
            await wait(0);
        };
        await render(scene(second, move));
        await wheel();
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ deltaY: 4 }));

        await render(scene(undefined, move));
        await wheel();
        await send('pointermove', 50);
        expect(move).toHaveBeenCalledOnce();
        expect(picks).toBe(2);
        expect(add).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();

        await render(scene());
        expect(remove).toHaveBeenCalled();
        await send('pointermove', 50);
        expect(picks).toBe(2);
    });
});

describe('robustness', () => {
    it('runs the other handlers when one throws', async () => {
        const report = vi.fn();
        vi.stubGlobal('reportError', report);
        const fail = () => {
            throw new Error('handler boom');
        };
        await render(
            <>
                <Entity name="a" {...on('a', 'Click')} onPointerLeave={fail} onPointerUp={fail} />
                <Entity name="b" {...on('b', 'PointerEnter')} />
            </>
        );
        await send('pointerdown', 50);
        await send('pointerup', 50);
        await send('pointermove', 50);
        await send('pointermove', 150);
        expect(log).toEqual(['a Click', 'b PointerEnter']);
        expect(report).toHaveBeenCalledTimes(2);
        vi.unstubAllGlobals();
    });

    it('keeps one waiting move per pointer', async () => {
        pickDelay = 20;
        await render(<Entity name="a" {...on('a', 'PointerMove')} />);
        for (let i = 0; i < 100; i++) fire('pointermove', 50, { pointerId: 1 + (i % 2) });
        await wait(1000);
        expect(picks).toBeLessThanOrEqual(3);
    });

    it('drops a pick that finishes after the app is gone', async () => {
        pickDelay = 20;
        await render(<Entity name="a" {...on('a', 'PointerEnter')} />);
        fire('pointermove', 50);
        await act(async () => root.unmount());
        await wait(50);
        expect(log).toEqual([]);
    });

    it('clears hover when a captured pointer is released outside the canvas', async () => {
        await render(
            <Entity
                name="a"
                onPointerDown={(e) => {
                    e.setPointerCapture();
                    log.push('a down');
                }}
                {...on('a', 'PointerEnter', 'PointerLeave', 'PointerUp')}
            />
        );
        await send('pointermove', 50);
        await send('pointerdown', 50);
        await send('pointerleave', 900);
        // Captured pointer stays hovered while dragged outside until released
        expect(log).toEqual(['a PointerEnter', 'a down']);

        await send('pointerup', 900, {}, document.body);
        expect(log).toEqual(['a PointerEnter', 'a down', 'a PointerUp', 'a PointerLeave']);
    });

    it('skips GPU picks on press events when only onWheel is registered', async () => {
        await render(<Entity name="a" onWheel={() => log.push('a wheel')} />);
        await send('pointerdown', 50);
        await send('pointerup', 50);
        expect(picks).toBe(0);
    });

    it('ignores unrelated outside pointerup events and skips picking on a zero-size canvas', async () => {
        await render(<Entity name="a" {...on('a', 'Click')} />);
        // Unrelated clicks outside canvas must not enqueue or trigger picks
        await send('pointerup', 900, { pointerId: 99 }, document.body);
        expect(picks).toBe(0);

        canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 0, height: 0 }) as DOMRect;
        await send('pointerdown', 50);
        await send('pointerup', 50);
        expect(picks).toBe(0);
    });
});
