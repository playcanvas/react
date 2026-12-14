import {
    Application,
    Button,
    Camera,
    Element,
    Entity,
    LayoutChild,
    LayoutGroup,
    Screen,
    Script,
    getDeviceTracker,
    useApp,
    useAppEvent,
    useFont,
    useTextureAtlas
} from '@playcanvas/react';
import {
    BUTTON_TRANSITION_MODE_TINT,
    FITTING_BOTH,
    FITTING_STRETCH,
    ORIENTATION_HORIZONTAL,
    ORIENTATION_VERTICAL,
    Sprite as PcSprite,
    SPRITE_RENDERMODE_SLICED,
    Vec2,
    Vec3
} from 'playcanvas';
import type { Asset, ButtonComponent, ElementComponent, Entity as PcEntity, TextureAtlas } from 'playcanvas';
import { CameraControls } from 'playcanvas/scripts/esm/camera-controls.mjs';
import { useEffect, useRef, useState } from 'react';

import { asset } from '../assets.ts';

const FOCUS_POINT = new Vec3(0, 1.6, 0);
const PITCH_RANGE = new Vec2(-35, 35);
const ZOOM_RANGE = new Vec2(3.5, 11);

const INITIAL_TILE_COUNT = 12;
const MIN_TILE_COUNT = 1;
const MAX_TILE_COUNT = 16;
const MIN_PANEL_WIDTH = 600;
const MAX_PANEL_WIDTH = 940;
const WIDTH_STEP = 85;
const TILE_WIDTH = 128;
const TILE_HEIGHT = 86;
const TILE_SPACING = 12;
const FIELD_INSET = 48;
const CHROME_HEIGHT = 210;
const VERTICAL_ROWS = 3;
const TRANSITION_DURATION = 0.3;

const PALETTE: readonly [number, number, number][] = [
    [0.19, 0.6, 0.85],
    [0.4, 0.76, 0.35],
    [0.97, 0.75, 0.1],
    [0.88, 0.4, 0.14],
    [0.6, 0.44, 0.85]
];

const UI_ATLAS_OPTIONS = {
    data: {
        minfilter: 'linear_mip_linear',
        magfilter: 'linear',
        anisotropy: 1,
        mipmaps: true,
        srgb: true,
        rgbm: false,
        frames: {
            '0': { name: 'blue_button', border: [8, 10, 8, 7], rect: [1, 150, 190, 45], pivot: [0.5, 0.5] },
            '3': { name: 'grey_panel', border: [10, 10, 10, 10], rect: [41, 1, 100, 100], pivot: [0.5, 0.5] }
        }
    }
};

function computeRowsAt(panelWidth: number, horizontal: boolean, wrap: boolean, tileCount: number): number {
    if (!horizontal) return VERTICAL_ROWS;
    if (!wrap) return 1;
    const usable = panelWidth - FIELD_INSET;
    const stride = TILE_WIDTH + TILE_SPACING;
    const perRow = Math.max(1, Math.floor((usable + TILE_SPACING) / stride));
    return Math.max(1, Math.ceil(tileCount / perRow));
}

function computeTargetHeight(panelWidth: number, horizontal: boolean, wrap: boolean, tileCount: number): number {
    const rows = computeRowsAt(panelWidth, horizontal, wrap, tileCount);
    return CHROME_HEIGHT + rows * TILE_HEIGHT + (rows - 1) * TILE_SPACING;
}

const INITIAL_WIDTH = MAX_PANEL_WIDTH;
const INITIAL_HEIGHT = computeTargetHeight(INITIAL_WIDTH, true, true, INITIAL_TILE_COUNT);

function useUiSprites(atlasAsset: Asset): { panel: PcSprite; button: PcSprite } {
    const app = useApp();
    const atlas = atlasAsset.resource as TextureAtlas;
    const [sprites] = useState(() => ({
        panel: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['3'],
            pixelsPerUnit: 1,
            renderMode: SPRITE_RENDERMODE_SLICED
        }),
        button: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['0'],
            pixelsPerUnit: 1,
            renderMode: SPRITE_RENDERMODE_SLICED
        })
    }));

    const disposedRef = useRef(false);
    useEffect(() => {
        disposedRef.current = false;
        const tracker = getDeviceTracker(app);
        const untrackPanel = tracker.track(sprites.panel);
        const untrackButton = tracker.track(sprites.button);
        return () => {
            disposedRef.current = true;
            untrackPanel();
            untrackButton();
            queueMicrotask(() => {
                if (!disposedRef.current) return;
                sprites.panel.destroy();
                sprites.button.destroy();
            });
        };
    }, [app, sprites]);

    return sprites;
}

interface ControlButtonProps {
    name: string;
    color: [number, number, number];
    hoverTint: [number, number, number, number];
    fitWidthProportion: number;
    minWidth: number;
    buttonSprite: PcSprite;
    fontAsset: Asset;
    label: string;
    labelColor: [number, number, number];
    compactLabel?: boolean;
    onClick: () => void;
}

function ControlButton({
    name,
    color,
    hoverTint,
    fitWidthProportion,
    minWidth,
    buttonSprite,
    fontAsset,
    label,
    labelColor,
    compactLabel = false,
    onClick
}: ControlButtonProps) {
    const [entity, setEntity] = useState<PcEntity | null>(null);
    const buttonRef = useRef<ButtonComponent | null>(null);
    const onClickRef = useRef(onClick);

    useEffect(() => {
        onClickRef.current = onClick;
    }, [onClick]);

    useEffect(() => {
        const btn = buttonRef.current;
        if (!btn) return;
        const handler = () => onClickRef.current();
        btn.on('click', handler);
        return () => {
            btn.off('click', handler);
        };
    }, [entity]);

    return (
        <Entity ref={setEntity} name={name}>
            <Element
                type="image"
                anchor={[0, 0, 0, 0]}
                pivot={[0, 0]}
                width={90}
                height={56}
                color={color}
                sprite={buttonSprite}
                useInput
            />
            <LayoutChild fitWidthProportion={fitWidthProportion} minWidth={minWidth} />
            <Button
                ref={buttonRef}
                imageEntity={entity}
                transitionMode={BUTTON_TRANSITION_MODE_TINT}
                hoverTint={hoverTint}
                pressedTint={[0.65, 0.65, 0.65, 1]}
                fadeDuration={80}
            />
            <Entity name="label">
                {compactLabel ? (
                    <Element
                        type="text"
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        fontAsset={fontAsset}
                        fontSize={26}
                        color={labelColor}
                        text={label}
                    />
                ) : (
                    <Element
                        type="text"
                        anchor={[0, 0.5, 1, 0.5]}
                        pivot={[0.5, 0.5]}
                        margin={[10, 0, 10, 0]}
                        autoWidth={false}
                        autoHeight={false}
                        autoFitWidth
                        fontAsset={fontAsset}
                        fontSize={18}
                        minFontSize={9}
                        maxFontSize={18}
                        height={24}
                        color={labelColor}
                        text={label}
                    />
                )}
            </Entity>
        </Entity>
    );
}

export default function UiLayout() {
    return (
        <Application>
            <UiLayoutScene />
        </Application>
    );
}

function UiLayoutScene() {
    const kenney = useFont(asset('fonts/kenney-future.json'));
    const uiSheet = useTextureAtlas(asset('textures/ui-spritesheet.webp'), UI_ATLAS_OPTIONS);
    const sprites = useUiSprites(uiSheet);

    const [horizontal, setHorizontal] = useState(true);
    const [wrap, setWrap] = useState(true);
    const [tileCount, setTileCount] = useState(INITIAL_TILE_COUNT);
    const [targetWidth, setTargetWidth] = useState(INITIAL_WIDTH);

    const panelElRef = useRef<ElementComponent | null>(null);
    const shadowElRef = useRef<ElementComponent | null>(null);

    const targetHeight = computeTargetHeight(targetWidth, horizontal, wrap, tileCount);

    const animRef = useRef({
        width: INITIAL_WIDTH,
        height: INITIAL_HEIGHT,
        targetWidth: INITIAL_WIDTH,
        targetHeight: INITIAL_HEIGHT
    });

    useEffect(() => {
        animRef.current.targetWidth = targetWidth;
        animRef.current.targetHeight = targetHeight;
    }, [targetWidth, targetHeight]);

    useAppEvent('update', (dt: number) => {
        const s = animRef.current;
        if (Math.abs(s.targetWidth - s.width) < 0.5 && Math.abs(s.targetHeight - s.height) < 0.5) {
            return;
        }
        const t = 1 - Math.exp(-dt / (TRANSITION_DURATION / 3));
        s.width += (s.targetWidth - s.width) * t;
        s.height += (s.targetHeight - s.height) * t;

        const w = Math.round(s.width);
        const h = Math.round(s.height);
        if (panelElRef.current) {
            panelElRef.current.width = w;
            panelElRef.current.height = h;
        }
        if (shadowElRef.current) {
            shadowElRef.current.width = w;
            shadowElRef.current.height = h;
        }
    });

    const nudgeWidth = (delta: number) => {
        setTargetWidth((w) => Math.max(MIN_PANEL_WIDTH, Math.min(MAX_PANEL_WIDTH, w + delta)));
    };

    const readoutText = [
        horizontal ? 'horizontal' : 'vertical',
        wrap ? 'wrap on' : 'wrap off',
        `${tileCount} tiles`,
        `${Math.round(targetWidth)} wide`
    ].join('   ');

    return (
        <>
            {/* Camera */}
            <Entity name="camera-root">
                <Entity name="camera" position={[1.65, 2.15, 5.7]}>
                    <Camera clearColor="#11151c" fov={42} />
                    <Script
                        script={CameraControls}
                        enableFly={false}
                        enablePan={false}
                        focusPoint={FOCUS_POINT}
                        pitchRange={PITCH_RANGE}
                        zoomRange={ZOOM_RANGE}
                    />
                </Entity>
            </Entity>

            {/* World-space UI board */}
            <Entity name="board" position={[0, 1.6, 0]} scale={[0.0052, 0.0052, 0.0052]}>
                <Screen resolution={[1000, 640]} referenceResolution={[1000, 640]} />

                {/* Drop shadow */}
                <Entity name="panel-shadow" position={[7, -11, -1]}>
                    <Element
                        ref={shadowElRef}
                        type="image"
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        width={INITIAL_WIDTH}
                        height={INITIAL_HEIGHT}
                        color={[0, 0, 0]}
                        opacity={0.5}
                        sprite={sprites.panel}
                    />
                </Entity>

                {/* Panel */}
                <Entity name="panel">
                    <Element
                        ref={panelElRef}
                        type="image"
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        width={INITIAL_WIDTH}
                        height={INITIAL_HEIGHT}
                        color={[0.15, 0.18, 0.24]}
                        sprite={sprites.panel}
                    />

                    {/* Header bar */}
                    <Entity name="header">
                        <Element
                            type="image"
                            anchor={[0, 1, 1, 1]}
                            pivot={[0.5, 1]}
                            margin={[14, 0, 14, 14]}
                            height={66}
                            color={[0.11, 0.13, 0.18]}
                            sprite={sprites.panel}
                        />
                        <Entity name="title">
                            <Element
                                type="text"
                                anchor={[0, 0.5, 0, 0.5]}
                                pivot={[0, 0.5]}
                                margin={[20, 0, 0, 0]}
                                fontAsset={kenney}
                                fontSize={26}
                                color={[0.93, 0.96, 1]}
                                text="UI Layout"
                            />
                        </Entity>
                        <Entity name="readout">
                            <Element
                                type="text"
                                anchor={[1, 0.5, 1, 0.5]}
                                pivot={[1, 0.5]}
                                margin={[0, 0, 20, 0]}
                                autoWidth={false}
                                autoHeight={false}
                                autoFitWidth
                                width={330}
                                height={20}
                                fontAsset={kenney}
                                fontSize={16}
                                minFontSize={8}
                                maxFontSize={16}
                                color={[0.42, 0.54, 0.68]}
                                text={readoutText}
                            />
                        </Entity>
                    </Entity>

                    {/* Tile field */}
                    <Entity name="field">
                        <Element
                            type="image"
                            anchor={[0, 0, 1, 1]}
                            pivot={[0.5, 0.5]}
                            margin={[14, 84, 14, 92]}
                            color={[0.09, 0.11, 0.15]}
                            sprite={sprites.panel}
                            mask
                        />
                        <Entity name="tiles">
                            <Element type="group" anchor={[0, 0, 1, 1]} pivot={[0.5, 0.5]} margin={[10, 10, 10, 10]} />
                            <LayoutGroup
                                orientation={horizontal ? ORIENTATION_HORIZONTAL : ORIENTATION_VERTICAL}
                                wrap={wrap}
                                reverseY
                                alignment={[0, 1]}
                                spacing={[12, 12]}
                            />
                            {Array.from({ length: tileCount }, (_, i) => (
                                <Entity key={i + 1} name="tile">
                                    <Element
                                        type="image"
                                        anchor={[0, 1, 0, 1]}
                                        pivot={[0, 1]}
                                        width={TILE_WIDTH}
                                        height={TILE_HEIGHT}
                                        color={PALETTE[i % PALETTE.length]}
                                        sprite={sprites.panel}
                                    />
                                    <LayoutChild minWidth={TILE_WIDTH} minHeight={TILE_HEIGHT} />
                                    <Entity name="tile-label">
                                        <Element
                                            type="text"
                                            anchor={[0.5, 0.5, 0.5, 0.5]}
                                            pivot={[0.5, 0.5]}
                                            fontAsset={kenney}
                                            fontSize={30}
                                            color={[1, 1, 1]}
                                            text={String(i + 1)}
                                        />
                                    </Entity>
                                </Entity>
                            ))}
                        </Entity>
                    </Entity>

                    {/* Control row */}
                    <Entity name="controls">
                        <Element
                            type="group"
                            anchor={[0, 0, 1, 0]}
                            pivot={[0.5, 0]}
                            margin={[14, 14, 14, 0]}
                            height={56}
                        />
                        <LayoutGroup
                            orientation={ORIENTATION_HORIZONTAL}
                            alignment={[0, 0.5]}
                            spacing={[10, 0]}
                            widthFitting={FITTING_BOTH}
                            heightFitting={FITTING_STRETCH}
                        />
                        <ControlButton
                            name="control-narrower"
                            color={[0.26, 0.31, 0.4]}
                            hoverTint={[1.3, 1.3, 1.3, 1]}
                            fitWidthProportion={0.55}
                            minWidth={56}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label="-"
                            labelColor={[0.93, 0.96, 1]}
                            compactLabel
                            onClick={() => nudgeWidth(-WIDTH_STEP)}
                        />
                        <ControlButton
                            name="control-wider"
                            color={[0.26, 0.31, 0.4]}
                            hoverTint={[1.3, 1.3, 1.3, 1]}
                            fitWidthProportion={0.55}
                            minWidth={56}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label="+"
                            labelColor={[0.93, 0.96, 1]}
                            compactLabel
                            onClick={() => nudgeWidth(WIDTH_STEP)}
                        />
                        <ControlButton
                            name="control-orientation"
                            color={[0.19, 0.6, 0.85]}
                            hoverTint={[1.25, 1.25, 1.25, 1]}
                            fitWidthProportion={1.5}
                            minWidth={104}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label={horizontal ? 'Row' : 'Column'}
                            labelColor={[1, 1, 1]}
                            onClick={() => setHorizontal((h) => !h)}
                        />
                        <ControlButton
                            name="control-wrap"
                            color={[0.4, 0.76, 0.35]}
                            hoverTint={[1.25, 1.25, 1.25, 1]}
                            fitWidthProportion={1.5}
                            minWidth={104}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label={wrap ? 'Wrap on' : 'Wrap off'}
                            labelColor={[0.06, 0.16, 0.05]}
                            onClick={() => setWrap((w) => !w)}
                        />
                        <ControlButton
                            name="control-remove"
                            color={[0.88, 0.4, 0.14]}
                            hoverTint={[1.25, 1.25, 1.25, 1]}
                            fitWidthProportion={1.2}
                            minWidth={92}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label="Remove"
                            labelColor={[1, 1, 1]}
                            onClick={() => setTileCount((n) => Math.max(MIN_TILE_COUNT, n - 1))}
                        />
                        <ControlButton
                            name="control-add"
                            color={[0.97, 0.75, 0.1]}
                            hoverTint={[1.25, 1.25, 1.25, 1]}
                            fitWidthProportion={1.2}
                            minWidth={92}
                            buttonSprite={sprites.button}
                            fontAsset={kenney}
                            label="Add tile"
                            labelColor={[0.16, 0.13, 0.03]}
                            onClick={() => setTileCount((n) => Math.min(MAX_TILE_COUNT, n + 1))}
                        />
                    </Entity>
                </Entity>
            </Entity>
        </>
    );
}
