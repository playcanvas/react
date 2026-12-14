import {
    Application,
    Camera,
    DomPortal,
    Entity,
    Sprite,
    getDeviceTracker,
    useApp,
    useAppEvent,
    useTextureAtlas
} from '@playcanvas/react';
import {
    PROJECTION_ORTHOGRAPHIC,
    Sprite as PcSprite,
    SPRITE_RENDERMODE_SIMPLE,
    SPRITE_RENDERMODE_TILED,
    Vec3
} from 'playcanvas';
import type {
    Asset,
    CameraComponent,
    Entity as PcEntity,
    SpriteAnimationClip,
    SpriteComponent,
    TextureAtlas
} from 'playcanvas';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

import { asset } from '../assets.ts';

import './sprites.css';

const PIXELS_PER_UNIT = 16;
const MIN_VIEW_HEIGHT = 160;
const MIN_VIEW_WIDTH = 160;
const WORLD_EDGE = 23;
const RUN_SPEED = 6;
const GRAVITY = 38;
const JUMP_SPEED = 14;
const JUMP_BUFFER = 0.12;
const COYOTE_TIME = 0.08;
const LAND_TIME = 2 / 12;
const FOOT = 0.3;
const RESPAWN_TIME = 1.5;

const ATLAS_OPTIONS = {
    data: {
        srgb: true,
        mipmaps: false,
        minfilter: 'nearest',
        magfilter: 'nearest'
    }
};

interface SpriteSpec {
    frameKeys: string[];
    renderMode?: number;
}

const SPRITE_SPECS = {
    slimeIdle: {
        frameKeys: [
            'slime-idle-0',
            'slime-idle-1',
            'slime-idle-2',
            'slime-idle-3',
            'slime-idle-4',
            'slime-idle-5',
            'slime-idle-6',
            'slime-idle-7'
        ]
    },
    slimeHop: {
        frameKeys: ['slime-hop-0', 'slime-hop-1', 'slime-hop-2', 'slime-hop-3', 'slime-hop-4', 'slime-hop-5']
    },
    slimeJump: { frameKeys: ['slime-jump-0', 'slime-jump-1', 'slime-jump-2'] },
    slimeFall: { frameKeys: ['slime-fall-0', 'slime-fall-1'] },
    slimeLand: { frameKeys: ['slime-land-0', 'slime-land-1'] },
    coinSpin: {
        frameKeys: ['coin-spin-0', 'coin-spin-1', 'coin-spin-2', 'coin-spin-3', 'coin-spin-4', 'coin-spin-5']
    },
    coinCollect: {
        frameKeys: ['coin-collect-0', 'coin-collect-1', 'coin-collect-2', 'coin-collect-3', 'coin-collect-4']
    },
    platform: { frameKeys: ['platform'], renderMode: SPRITE_RENDERMODE_TILED },
    grass: { frameKeys: ['grass'], renderMode: SPRITE_RENDERMODE_TILED },
    dirt: { frameKeys: ['dirt'], renderMode: SPRITE_RENDERMODE_TILED },
    sky: { frameKeys: ['sky'], renderMode: SPRITE_RENDERMODE_TILED },
    night: { frameKeys: ['night'], renderMode: SPRITE_RENDERMODE_TILED },
    stars: { frameKeys: ['stars'], renderMode: SPRITE_RENDERMODE_TILED },
    mountains: { frameKeys: ['mountains'], renderMode: SPRITE_RENDERMODE_TILED },
    hills: { frameKeys: ['hills'], renderMode: SPRITE_RENDERMODE_TILED },
    moon: { frameKeys: ['moon'] },
    clouds: { frameKeys: ['cloud-0', 'cloud-1'] },
    decor: { frameKeys: ['tuft', 'flower-red', 'flower-yellow', 'flower-blue', 'mushroom', 'rock'] },
    shadow: { frameKeys: ['shadow'] }
} satisfies Record<string, SpriteSpec>;

type SpriteKey = keyof typeof SPRITE_SPECS;

interface BackdropLayerSpec {
    id: string;
    name: string;
    position: [number, number, number];
    parallax: number;
    drift: number;
    spriteKey: SpriteKey;
    width?: number;
    height?: number;
    frame?: number;
    opacity?: number;
}

const BACKDROP_LAYERS: readonly BackdropLayerSpec[] = [
    { id: 'sky', name: 'sky', position: [0, 1, -10], parallax: 1, drift: 0, spriteKey: 'sky', width: 96, height: 10 },
    {
        id: 'night',
        name: 'night',
        position: [0, 11, -10],
        parallax: 1,
        drift: 0,
        spriteKey: 'night',
        width: 96,
        height: 30
    },
    {
        id: 'stars',
        name: 'stars',
        position: [0, 5, -9.5],
        parallax: 0.92,
        drift: 0,
        spriteKey: 'stars',
        width: 96,
        height: 30
    },
    { id: 'moon', name: 'moon', position: [5.5, 6.25, -9], parallax: 0.94, drift: 0, spriteKey: 'moon' },
    {
        id: 'mountains',
        name: 'mountains',
        position: [0, 0.75, -8],
        parallax: 0.75,
        drift: 0,
        spriteKey: 'mountains',
        width: 96,
        height: 3
    },
    {
        id: 'cloud-0',
        name: 'cloud',
        position: [-14, 5.5, -7],
        parallax: 0.6,
        drift: 0.35,
        spriteKey: 'clouds',
        opacity: 0.9
    },
    {
        id: 'cloud-1',
        name: 'cloud',
        position: [-3, 6.5, -7],
        parallax: 0.6,
        drift: 0.25,
        spriteKey: 'clouds',
        frame: 1,
        opacity: 0.8
    },
    {
        id: 'cloud-2',
        name: 'cloud',
        position: [9, 5, -7],
        parallax: 0.6,
        drift: 0.3,
        spriteKey: 'clouds',
        opacity: 0.9
    },
    {
        id: 'cloud-3',
        name: 'cloud',
        position: [21, 6.75, -7],
        parallax: 0.6,
        drift: 0.2,
        spriteKey: 'clouds',
        frame: 1,
        opacity: 0.8
    },
    {
        id: 'hills',
        name: 'hills',
        position: [0, -0.25, -6],
        parallax: 0.45,
        drift: 0,
        spriteKey: 'hills',
        width: 96,
        height: 2.5
    }
];

const PLATFORMS: readonly { position: [number, number, number]; width: number }[] = [
    { position: [-14, 2, -1], width: 3.75 },
    { position: [-9.5, 4, -1], width: 2.75 },
    { position: [-3.5, 2.25, -1], width: 4.75 },
    { position: [2, 4.25, -1], width: 3.75 },
    { position: [7, 6, -1], width: 2.75 },
    { position: [12.5, 2.5, -1], width: 4.75 },
    { position: [19, 2, -1], width: 2.75 }
];

const DECORS: readonly { position: [number, number, number]; frame: number }[] = [
    { position: [-22, 0, -0.5], frame: 0 },
    { position: [-20.5, 0, -0.5], frame: 1 },
    { position: [-17, 0, -0.5], frame: 5 },
    { position: [-14.9, 2, -0.5], frame: 0 },
    { position: [-11.5, 0, -0.5], frame: 4 },
    { position: [-8, 0, -0.5], frame: 3 },
    { position: [-7.4, 0, -0.5], frame: 0 },
    { position: [-1, 0, -0.5], frame: 2 },
    { position: [2.9, 4.25, -0.5], frame: 3 },
    { position: [3.5, 0, -0.5], frame: 5 },
    { position: [6, 0, -0.5], frame: 1 },
    { position: [9.5, 0, -0.5], frame: 0 },
    { position: [10.2, 0, -0.5], frame: 2 },
    { position: [14.4, 2.5, -0.5], frame: 4 },
    { position: [16.5, 0, -0.5], frame: 0 },
    { position: [21.5, 0, -0.5], frame: 3 },
    { position: [22.5, 0, -0.5], frame: 5 }
];

const COIN_POSITIONS: readonly [number, number, number][] = [
    [-19, 0.75, 0.5],
    [-14, 2.75, 0.5],
    [-9.5, 4.75, 0.5],
    [-6.5, 0.75, 0.5],
    [-4.5, 3, 0.5],
    [-2.5, 3, 0.5],
    [2, 5, 0.5],
    [4.75, 0.75, 0.5],
    [7, 6.75, 0.5],
    [11.5, 3.25, 0.5],
    [13.5, 3.25, 0.5],
    [19, 2.75, 0.5]
];

const CAMERA_START: [number, number, number] = [0, 3, 10];
const SHADOW_START: [number, number, number] = [-18, 0, 0.9];
const SLIME_START: [number, number, number] = [-18, 0, 1];

type Action = 'left' | 'right' | 'jump';

const KEY_ACTIONS: Record<string, Action> = {
    ArrowLeft: 'left',
    KeyA: 'left',
    ArrowRight: 'right',
    KeyD: 'right',
    Space: 'jump',
    ArrowUp: 'jump',
    KeyW: 'jump'
};

function useAtlasSprites(atlasAsset: Asset): Record<SpriteKey, PcSprite> {
    const app = useApp();
    const atlas = atlasAsset.resource as TextureAtlas;
    const [sprites] = useState<Record<SpriteKey, PcSprite>>(() => {
        const result = {} as Record<SpriteKey, PcSprite>;
        for (const key of Object.keys(SPRITE_SPECS) as SpriteKey[]) {
            const spec: SpriteSpec = SPRITE_SPECS[key];
            result[key] = new PcSprite(app.graphicsDevice, {
                atlas,
                frameKeys: spec.frameKeys,
                pixelsPerUnit: PIXELS_PER_UNIT,
                renderMode: spec.renderMode ?? SPRITE_RENDERMODE_SIMPLE
            });
        }
        return result;
    });

    const disposedRef = useRef(false);
    useEffect(() => {
        disposedRef.current = false;
        const tracker = getDeviceTracker(app);
        const untracks = Object.values(sprites).map((s) => tracker.track(s));
        return () => {
            disposedRef.current = true;
            for (const untrack of untracks) {
                untrack();
            }
            queueMicrotask(() => {
                if (!disposedRef.current) return;
                for (const s of Object.values(sprites)) {
                    s.destroy();
                }
            });
        };
    }, [app, sprites]);

    return sprites;
}

function supportBelow(x: number, y: number): number {
    let support = 0;
    for (const platform of PLATFORMS) {
        const half = platform.width / 2;
        if (Math.abs(x - platform.position[0]) <= half + FOOT && platform.position[1] <= y + 1e-3) {
            if (platform.position[1] > support) {
                support = platform.position[1];
            }
        }
    }
    return support;
}

export default function Sprites() {
    return (
        <Application>
            <SpritesScene />
        </Application>
    );
}

function SpritesScene() {
    const app = useApp();
    const atlasAsset = useTextureAtlas(asset('sprites/platformer.json'), ATLAS_OPTIONS);
    const sprites = useAtlasSprites(atlasAsset);

    const cameraEntityRef = useRef<PcEntity | null>(null);
    const cameraCompRef = useRef<CameraComponent | null>(null);
    const slimeEntityRef = useRef<PcEntity | null>(null);
    const slimeSpriteRef = useRef<SpriteComponent | null>(null);
    const shadowEntityRef = useRef<PcEntity | null>(null);
    const shadowSpriteRef = useRef<SpriteComponent | null>(null);
    const backdropRefs = useRef<(PcEntity | null)[]>([]);
    const coinEntityRefs = useRef<(PcEntity | null)[]>([]);
    const coinSpriteRefs = useRef<(SpriteComponent | null)[]>([]);
    const coinCollectedRef = useRef<boolean[]>(COIN_POSITIONS.map(() => false));

    const [coinCount, setCoinCount] = useState(0);
    const [bumping, setBumping] = useState(false);
    const [pressedTouch, setPressedTouch] = useState<Record<Action, boolean>>({
        left: false,
        right: false,
        jump: false
    });
    const bumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const gameRef = useRef({
        held: { left: false, right: false },
        jumpRequested: -Infinity,
        time: 0,
        count: 0,
        respawnAt: Infinity,
        position: new Vec3(SLIME_START[0], SLIME_START[1], SLIME_START[2]),
        vy: 0,
        grounded: true,
        lastGrounded: 0,
        landTimer: 0,
        facingLeft: false,
        currentClip: 'idle',
        cameraX: SLIME_START[0],
        viewWidth: 0,
        viewHeight: 0
    });

    const bumpCount = useCallback((nextCount: number) => {
        setCoinCount(nextCount);
        setBumping(true);
        if (bumpTimerRef.current !== null) {
            clearTimeout(bumpTimerRef.current);
        }
        bumpTimerRef.current = setTimeout(() => {
            setBumping(false);
            bumpTimerRef.current = null;
        }, 150);
    }, []);

    useEffect(() => {
        return () => {
            if (bumpTimerRef.current !== null) {
                clearTimeout(bumpTimerRef.current);
            }
        };
    }, []);

    // Wire one-shot collect end handlers on each coin sprite component
    useEffect(() => {
        const cleanups: (() => void)[] = [];
        for (let i = 0; i < COIN_POSITIONS.length; i++) {
            const comp = coinSpriteRefs.current[i];
            const ent = coinEntityRefs.current[i];
            if (!comp || !ent) continue;
            const onEnd = (clip: SpriteAnimationClip) => {
                if (clip.name === 'collect') {
                    ent.enabled = false;
                }
            };
            comp.on('end', onEnd);
            cleanups.push(() => comp.off('end', onEnd));
        }
        return () => {
            for (const fn of cleanups) fn();
        };
    }, []);

    // Keyboard input
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            const action = KEY_ACTIONS[event.code];
            if (!action) return;
            event.preventDefault();
            const g = gameRef.current;
            if (action === 'jump') {
                if (!event.repeat) g.jumpRequested = g.time;
            } else {
                g.held[action] = true;
            }
        };
        const onKeyUp = (event: KeyboardEvent) => {
            const action = KEY_ACTIONS[event.code];
            if (action && action !== 'jump') {
                gameRef.current.held[action] = false;
            }
        };
        const onBlur = () => {
            gameRef.current.held.left = false;
            gameRef.current.held.right = false;
        };

        window.addEventListener('keydown', onKeyDown);
        window.addEventListener('keyup', onKeyUp);
        window.addEventListener('blur', onBlur);
        return () => {
            window.removeEventListener('keydown', onKeyDown);
            window.removeEventListener('keyup', onKeyUp);
            window.removeEventListener('blur', onBlur);
        };
    }, []);

    const setTouchAction = useCallback((action: Action, pressed: boolean) => {
        setPressedTouch((prev) => (prev[action] === pressed ? prev : { ...prev, [action]: pressed }));
        const g = gameRef.current;
        if (action === 'jump') {
            if (pressed) g.jumpRequested = g.time;
        } else {
            g.held[action] = pressed;
        }
    }, []);

    useAppEvent('update', (frameDt: number) => {
        const camera = cameraCompRef.current;
        const cameraEntity = cameraEntityRef.current;
        const slimeEntity = slimeEntityRef.current;
        const slimeSprite = slimeSpriteRef.current;
        const shadowEntity = shadowEntityRef.current;
        const shadowSprite = shadowSpriteRef.current;
        if (!camera || !cameraEntity || !slimeEntity || !slimeSprite || !shadowEntity || !shadowSprite) {
            return;
        }

        const g = gameRef.current;
        const dt = Math.min(frameDt, 1 / 30);
        g.time += dt;

        // Size orthographic view to an integer number of screen pixels per atlas pixel
        const { width, height } = app.graphicsDevice;
        if (width !== g.viewWidth || height !== g.viewHeight) {
            g.viewWidth = width;
            g.viewHeight = height;
            const zoom = Math.max(1, Math.floor(Math.min(height / MIN_VIEW_HEIGHT, width / MIN_VIEW_WIDTH)));
            camera.orthoHeight = height / (2 * PIXELS_PER_UNIT * zoom);
        }

        // Run
        const direction = (g.held.right ? 1 : 0) - (g.held.left ? 1 : 0);
        if (direction !== 0) {
            g.facingLeft = direction < 0;
        }
        g.position.x = Math.max(-WORLD_EDGE, Math.min(WORLD_EDGE, g.position.x + direction * RUN_SPEED * dt));

        // Jump with buffer and coyote time
        if (g.grounded) g.lastGrounded = g.time;
        if (g.time - g.jumpRequested <= JUMP_BUFFER && g.time - g.lastGrounded <= COYOTE_TIME) {
            g.vy = JUMP_SPEED;
            g.grounded = false;
            g.jumpRequested = -Infinity;
            g.lastGrounded = -Infinity;
        }

        // Fall and land on platforms from above
        const wasGrounded = g.grounded;
        const previousY = g.position.y;
        g.vy -= GRAVITY * dt;
        g.position.y += g.vy * dt;
        const support = supportBelow(g.position.x, previousY);
        g.grounded = g.vy <= 0 && g.position.y <= support;
        if (g.grounded) {
            g.position.y = support;
            g.vy = 0;
        }
        if (g.grounded && !wasGrounded) {
            g.landTimer = LAND_TIME;
        }
        g.landTimer = Math.max(0, g.landTimer - dt);
        slimeEntity.setPosition(g.position);

        // Slime clip & facing
        let clip: string;
        if (!g.grounded) {
            clip = g.vy > 0 ? 'jump' : 'fall';
        } else if (g.landTimer > 0) {
            clip = 'land';
        } else {
            clip = direction !== 0 ? 'hop' : 'idle';
        }
        if (g.currentClip !== clip) {
            g.currentClip = clip;
            slimeSprite.play(clip);
        }
        if (slimeSprite.flipX !== g.facingLeft) {
            slimeSprite.flipX = g.facingLeft;
        }

        // Shadow
        const ground = supportBelow(g.position.x, g.position.y);
        const lift = Math.min(1, (g.position.y - ground) / 4);
        shadowEntity.setPosition(g.position.x, ground, shadowEntity.getPosition().z);
        shadowEntity.setLocalScale(1 - 0.5 * lift, 1 - 0.5 * lift, 1);
        shadowSprite.opacity = 0.35 * (1 - 0.7 * lift);

        // Coins
        for (let i = 0; i < COIN_POSITIONS.length; i++) {
            if (coinCollectedRef.current[i]) continue;
            const [cx, cy] = COIN_POSITIONS[i];
            if (Math.abs(cx - g.position.x) < 0.65 && Math.abs(cy - (g.position.y + 0.5)) < 0.8) {
                coinCollectedRef.current[i] = true;
                coinSpriteRefs.current[i]?.play('collect');
                g.count++;
                bumpCount(g.count);
                if (g.count === COIN_POSITIONS.length) {
                    g.respawnAt = g.time + RESPAWN_TIME;
                }
            }
        }
        if (g.time >= g.respawnAt) {
            for (let i = 0; i < COIN_POSITIONS.length; i++) {
                coinCollectedRef.current[i] = false;
                const ent = coinEntityRefs.current[i];
                const comp = coinSpriteRefs.current[i];
                if (ent) ent.enabled = true;
                comp?.play('spin');
            }
            g.count = 0;
            g.respawnAt = Infinity;
            bumpCount(0);
        }

        // Camera follow clamped to world ends
        const halfWidth = (camera.orthoHeight * g.viewWidth) / g.viewHeight;
        const reach = Math.max(0, WORLD_EDGE + 1 - halfWidth);
        g.cameraX += (g.position.x - g.cameraX) * (1 - Math.exp(-6 * dt));
        g.cameraX = Math.max(-reach, Math.min(reach, g.cameraX));
        cameraEntity.setPosition(g.cameraX, camera.orthoHeight * 0.5, cameraEntity.getPosition().z);

        // Backdrop parallax and drifting clouds
        for (let i = 0; i < BACKDROP_LAYERS.length; i++) {
            const ent = backdropRefs.current[i];
            if (!ent) continue;
            const layer = BACKDROP_LAYERS[i];
            let x = layer.position[0];
            if (layer.drift) {
                x = ((((x + layer.drift * g.time + 30) % 60) + 60) % 60) - 30;
            }
            ent.setPosition(x + g.cameraX * layer.parallax, layer.position[1], layer.position[2]);
        }
    });

    const handleTouchDown = (action: Action) => (event: PointerEvent<HTMLButtonElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId);
        setTouchAction(action, true);
    };
    const handleTouchUp = (action: Action) => () => {
        setTouchAction(action, false);
    };

    return (
        <>
            {/* Camera */}
            <Entity ref={cameraEntityRef} name="camera" position={CAMERA_START}>
                <Camera ref={cameraCompRef} projection={PROJECTION_ORTHOGRAPHIC} orthoHeight={5} clearColor="#161a3c" />
            </Entity>

            {/* Backdrop layers */}
            {BACKDROP_LAYERS.map((layer, index) => (
                <Entity
                    key={layer.id}
                    ref={(el) => {
                        backdropRefs.current[index] = el;
                    }}
                    name={layer.name}
                    position={layer.position}
                >
                    <Sprite
                        type="simple"
                        sprite={sprites[layer.spriteKey]}
                        width={layer.width}
                        height={layer.height}
                        frame={layer.frame}
                        opacity={layer.opacity}
                    />
                </Entity>
            ))}

            {/* Ground */}
            <Entity name="grass" position={[0, 0, 0]}>
                <Sprite type="simple" sprite={sprites.grass} width={96} height={1} />
            </Entity>
            <Entity name="dirt" position={[0, -1, 0]}>
                <Sprite type="simple" sprite={sprites.dirt} width={96} height={12} />
            </Entity>

            {/* Platforms */}
            {PLATFORMS.map((platform, index) => (
                <Entity key={index} name="platform" position={platform.position}>
                    <Sprite type="simple" sprite={sprites.platform} width={platform.width} />
                </Entity>
            ))}

            {/* Decorations */}
            {DECORS.map((decor, index) => (
                <Entity key={index} name="decor" position={decor.position}>
                    <Sprite type="simple" sprite={sprites.decor} frame={decor.frame} />
                </Entity>
            ))}

            {/* Coins */}
            {COIN_POSITIONS.map((pos, index) => (
                <Entity
                    key={index}
                    ref={(el) => {
                        coinEntityRefs.current[index] = el;
                    }}
                    name="coin"
                    position={pos}
                >
                    <Sprite
                        ref={(comp) => {
                            coinSpriteRefs.current[index] = comp;
                        }}
                        type="animated"
                        autoPlayClip="spin"
                    >
                        <Sprite.Clip name="spin" sprite={sprites.coinSpin} fps={10} loop />
                        <Sprite.Clip name="collect" sprite={sprites.coinCollect} fps={15} />
                    </Sprite>
                </Entity>
            ))}

            {/* Slime shadow */}
            <Entity ref={shadowEntityRef} name="shadow" position={SHADOW_START}>
                <Sprite ref={shadowSpriteRef} type="simple" sprite={sprites.shadow} opacity={0.35} />
            </Entity>

            {/* Slime */}
            <Entity ref={slimeEntityRef} name="slime" position={SLIME_START}>
                <Sprite ref={slimeSpriteRef} type="animated" autoPlayClip="idle">
                    <Sprite.Clip name="idle" sprite={sprites.slimeIdle} fps={8} loop />
                    <Sprite.Clip name="hop" sprite={sprites.slimeHop} fps={12} loop />
                    <Sprite.Clip name="jump" sprite={sprites.slimeJump} fps={12} />
                    <Sprite.Clip name="fall" sprite={sprites.slimeFall} fps={8} loop />
                    <Sprite.Clip name="land" sprite={sprites.slimeLand} fps={12} />
                </Sprite>
            </Entity>

            <DomPortal target={document.body}>
                <output className={bumping ? 'coin-count bump' : 'coin-count'} id="coin-count" aria-live="polite">
                    {coinCount} / {COIN_POSITIONS.length}
                </output>
                <p className="controls-hint">
                    <kbd>&larr;</kbd> <kbd>&rarr;</kbd> to hop, <kbd>Space</kbd> to jump
                </p>
                <div className="touch-controls">
                    <button
                        type="button"
                        className="touch-button"
                        id="touch-left"
                        aria-label="Move left"
                        aria-pressed={pressedTouch.left}
                        onPointerDown={handleTouchDown('left')}
                        onPointerUp={handleTouchUp('left')}
                        onPointerCancel={handleTouchUp('left')}
                        onLostPointerCapture={handleTouchUp('left')}
                    >
                        &#9664;
                    </button>
                    <button
                        type="button"
                        className="touch-button"
                        id="touch-right"
                        aria-label="Move right"
                        aria-pressed={pressedTouch.right}
                        onPointerDown={handleTouchDown('right')}
                        onPointerUp={handleTouchUp('right')}
                        onPointerCancel={handleTouchUp('right')}
                        onLostPointerCapture={handleTouchUp('right')}
                    >
                        &#9654;
                    </button>
                    <button
                        type="button"
                        className="touch-button"
                        id="touch-jump"
                        aria-label="Jump"
                        aria-pressed={pressedTouch.jump}
                        onPointerDown={handleTouchDown('jump')}
                        onPointerUp={handleTouchUp('jump')}
                        onPointerCancel={handleTouchUp('jump')}
                        onLostPointerCapture={handleTouchUp('jump')}
                    >
                        &#9650;
                    </button>
                </div>
            </DomPortal>
        </>
    );
}
