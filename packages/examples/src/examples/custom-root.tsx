// Demonstrates mounting a React 3D scene onto a hand-built `AppBase` via `createRoot()`,
// registering only the PlayCanvas component systems this scene uses (tree-shakeable custom app).
import {
    Camera,
    Collision,
    Entity,
    Light,
    Render,
    RigidBody,
    StandardMaterial,
    createRoot,
    loadAmmo
} from '@playcanvas/react';
import type { PlayCanvasRoot } from '@playcanvas/react';
import {
    AppBase,
    AppOptions,
    CameraComponentSystem,
    CollisionComponentSystem,
    DEVICETYPE_WEBGL2,
    DEVICETYPE_WEBGPU,
    LightComponentSystem,
    RESOLUTION_AUTO,
    RenderComponentSystem,
    RigidBodyComponentSystem,
    createGraphicsDevice
} from 'playcanvas';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';

const COLORS = ['#f97316', '#38bdf8', '#a3e635', '#f472b6', '#facc15'];

interface BoxItem {
    id: number;
    x: number;
    z: number;
    color: string;
}

function Scene({ boxes, onDrop }: { boxes: readonly BoxItem[]; onDrop: () => void }) {
    return (
        <>
            <Entity name="camera" position={[0, 4.5, 9]} rotation={[-22, 0, 0]}>
                <Camera clearColor="#111827" />
            </Entity>
            <Entity name="light" rotation={[45, 35, 0]}>
                <Light type="directional" castShadows intensity={1.4} />
            </Entity>
            <Entity name="floor" position={[0, -0.25, 0]} onClick={onDrop}>
                <Entity scale={[10, 0.5, 10]}>
                    <Render type="box">
                        <StandardMaterial diffuse="#1f2937" metalness={0.1} gloss={0.35} />
                    </Render>
                </Entity>
                <Collision type="box" halfExtents={[5, 0.25, 5]} />
                <RigidBody type="static" restitution={0.4} friction={0.6} />
            </Entity>
            {boxes.map((box) => (
                <Entity key={box.id} name={`box-${box.id}`} position={[box.x, 4.5, box.z]} onClick={onDrop}>
                    <Render type="box">
                        <StandardMaterial diffuse={box.color} metalness={0.2} gloss={0.6} />
                    </Render>
                    <Collision type="box" halfExtents={[0.5, 0.5, 0.5]} />
                    <RigidBody type="dynamic" mass={1} restitution={0.4} friction={0.5} />
                </Entity>
            ))}
        </>
    );
}

export default function CustomRootExample() {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rootRef = useRef<PlayCanvasRoot | null>(null);
    const [boxes, setBoxes] = useState<BoxItem[]>([{ id: 1, x: 0, z: 0, color: COLORS[0] }]);

    const dropBox = useCallback(() => {
        setBoxes((prev) => {
            const id = prev.length + 1;
            const angle = id * 1.1;
            return [
                ...prev.slice(-14),
                {
                    id,
                    x: Math.cos(angle) * 1.2,
                    z: Math.sin(angle) * 1.2,
                    color: COLORS[id % COLORS.length]
                }
            ];
        });
    }, []);

    const renderCurrentScene = useEffectEvent((root: PlayCanvasRoot) => {
        root.render(<Scene boxes={boxes} onDrop={dropBox} />);
    });

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;

        let cancelled = false;
        let app: AppBase | null = null;
        let root: PlayCanvasRoot | null = null;
        let resizeObserver: ResizeObserver | null = null;

        void (async () => {
            const [graphicsDevice] = await Promise.all([
                createGraphicsDevice(canvas, { deviceTypes: [DEVICETYPE_WEBGPU, DEVICETYPE_WEBGL2] }),
                loadAmmo()
            ]);

            if (cancelled) {
                graphicsDevice.destroy();
                return;
            }

            const customApp = new AppBase(canvas);
            const appOptions = new AppOptions();
            appOptions.graphicsDevice = graphicsDevice;
            appOptions.componentSystems = [
                CameraComponentSystem,
                LightComponentSystem,
                RenderComponentSystem,
                CollisionComponentSystem,
                RigidBodyComponentSystem
            ];
            customApp.init(appOptions);
            customApp.setCanvasResolution(RESOLUTION_AUTO);
            customApp.start();

            const createdRoot = createRoot(customApp, {
                frameloop: 'always',
                pointer: { canvas },
                physics: { gravity: [0, -9.81, 0] }
            });

            resizeObserver = new ResizeObserver(() => customApp.updateCanvasSize());
            resizeObserver.observe(canvas);

            app = customApp;
            root = createdRoot;
            rootRef.current = createdRoot;
            renderCurrentScene(createdRoot);
        })();

        return () => {
            cancelled = true;
            rootRef.current = null;
            resizeObserver?.disconnect();
            root?.unmount();
            app?.destroy();
        };
    }, []);

    useEffect(() => {
        rootRef.current?.render(<Scene boxes={boxes} onDrop={dropBox} />);
    }, [boxes, dropBox]);

    return (
        <div style={{ position: 'relative', width: '100%', height: '100%' }}>
            <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />
            <div className="example-button-container top-right">
                <button className="example-button" onClick={dropBox}>
                    Drop Box
                </button>
            </div>
        </div>
    );
}
