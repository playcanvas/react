import {
    Application,
    Button,
    Camera,
    Element,
    Entity,
    LayoutChild,
    LayoutGroup,
    Screen,
    ScrollView,
    Scrollbar,
    getDeviceTracker,
    useApp,
    useFont,
    useTextureAtlas
} from '@playcanvas/react';
import {
    BUTTON_TRANSITION_MODE_TINT,
    ORIENTATION_VERTICAL,
    SCROLLBAR_VISIBILITY_SHOW_WHEN_REQUIRED,
    SCROLL_MODE_BOUNCE,
    Sprite as PcSprite,
    SPRITE_RENDERMODE_SIMPLE,
    SPRITE_RENDERMODE_SLICED
} from 'playcanvas';
import type { Asset, ButtonComponent, Entity as PcEntity, TextureAtlas } from 'playcanvas';
import { useCallback, useEffect, useRef, useState } from 'react';

import { asset } from '../assets.ts';

const INITIAL_ENTRY_COUNT = 15;
const ENTRY_HEIGHT = 45;
const LAYOUT_PADDING_Y = 20;
const LAYOUT_SPACING_Y = 5;

const ENTRY_KINDS = ['blueButton', 'greenButton', 'yellowButton'] as const;
type EntryKind = (typeof ENTRY_KINDS)[number];

interface ListEntry {
    id: number;
    kind: EntryKind;
    label: string;
}

const UI_ATLAS_OPTIONS = {
    data: {
        addressu: 'repeat',
        addressv: 'repeat',
        minfilter: 'linear_mip_linear',
        magfilter: 'linear',
        anisotropy: 1,
        mipmaps: true,
        srgb: true,
        rgbm: false,
        frames: {
            '0': { name: 'blue_button03', border: [0, 0, 0, 0], rect: [1, 150, 190, 45], pivot: [0.5, 0.5] },
            '1': { name: 'green_button03', border: [0, 0, 0, 0], rect: [1, 103, 190, 45], pivot: [0.5, 0.5] },
            '2': { name: 'grey_boxCross', border: [0, 0, 0, 0], rect: [1, 65, 38, 36], pivot: [0.5, 0.5] },
            '3': { name: 'grey_panel', border: [10, 10, 10, 10], rect: [41, 1, 100, 100], pivot: [0.5, 0.5] },
            '5': { name: 'yellow_button03', border: [0, 0, 0, 0], rect: [193, 103, 190, 45], pivot: [0.5, 0.5] }
        }
    }
};

function createInitialEntries(): ListEntry[] {
    // Pick kinds first, then labels, matching the original's Math.random() order.
    const kinds = Array.from(
        { length: INITIAL_ENTRY_COUNT },
        () => ENTRY_KINDS[Math.floor(Math.random() * ENTRY_KINDS.length)]
    );
    return kinds.map((kind, i) => ({
        id: i + 1,
        kind,
        label: Math.floor(Math.random() * 100000).toString()
    }));
}

interface UiSprites {
    blueButton: PcSprite;
    greenButton: PcSprite;
    greyCross: PcSprite;
    greyPanel: PcSprite;
    yellowButton: PcSprite;
}

function useScrollSprites(atlasAsset: Asset): UiSprites {
    const app = useApp();
    const atlas = atlasAsset.resource as TextureAtlas;
    const [sprites] = useState<UiSprites>(() => ({
        blueButton: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['0'],
            pixelsPerUnit: 100,
            renderMode: SPRITE_RENDERMODE_SIMPLE
        }),
        greenButton: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['1'],
            pixelsPerUnit: 100,
            renderMode: SPRITE_RENDERMODE_SIMPLE
        }),
        greyCross: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['2'],
            pixelsPerUnit: 100,
            renderMode: SPRITE_RENDERMODE_SIMPLE
        }),
        greyPanel: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['3'],
            pixelsPerUnit: 1,
            renderMode: SPRITE_RENDERMODE_SLICED
        }),
        yellowButton: new PcSprite(app.graphicsDevice, {
            atlas,
            frameKeys: ['5'],
            pixelsPerUnit: 100,
            renderMode: SPRITE_RENDERMODE_SIMPLE
        })
    }));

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

interface ScrollEntryProps {
    entry: ListEntry;
    bgSprite: PcSprite;
    crossSprite: PcSprite;
    fontAsset: Asset;
    onRemove: (id: number) => void;
}

function ScrollEntry({ entry, bgSprite, crossSprite, fontAsset, onRemove }: ScrollEntryProps) {
    const [removeEntity, setRemoveEntity] = useState<PcEntity | null>(null);
    const removeButtonRef = useRef<ButtonComponent | null>(null);

    useEffect(() => {
        const btn = removeButtonRef.current;
        if (!btn) return;
        const handler = () => onRemove(entry.id);
        btn.on('click', handler);
        return () => {
            btn.off('click', handler);
        };
    }, [removeEntity, entry.id, onRemove]);

    return (
        <Entity name="entry">
            <Element type="group" anchor={[0, 1, 0, 1]} pivot={[0, 1]} width={190} height={ENTRY_HEIGHT} />
            <LayoutChild />
            <Entity name="background">
                <Element
                    type="image"
                    anchor={[0, 1, 0, 1]}
                    pivot={[0, 1]}
                    width={190}
                    height={ENTRY_HEIGHT}
                    sprite={bgSprite}
                />
            </Entity>
            <Entity ref={setRemoveEntity} name="remove-button" position={[-3.976, 0, 0]}>
                <Element
                    type="image"
                    anchor={[1, 0.5, 1, 0.5]}
                    pivot={[1, 0.5]}
                    width={38}
                    height={36}
                    sprite={crossSprite}
                    useInput
                />
                <Button
                    ref={removeButtonRef}
                    imageEntity={removeEntity}
                    transitionMode={BUTTON_TRANSITION_MODE_TINT}
                    hoverTint={[0.82, 0.82, 0.82, 1]}
                    pressedTint={[0.361, 0.361, 0.361, 1]}
                />
            </Entity>
            <Entity name="text" position={[12.888, 0, 0]}>
                <Element
                    type="text"
                    anchor={[0, 0.5, 0, 0.5]}
                    pivot={[0, 0.5]}
                    fontAsset={fontAsset}
                    fontSize={32}
                    color={[1, 1, 1]}
                    text={entry.label}
                />
            </Entity>
        </Entity>
    );
}

export default function ScrollViewExample() {
    return (
        <Application>
            <ScrollViewScene />
        </Application>
    );
}

function ScrollViewScene() {
    const kenney = useFont(asset('fonts/kenney-future.json'));
    const uiSheet = useTextureAtlas(asset('textures/ui-spritesheet.webp'), UI_ATLAS_OPTIONS);
    const sprites = useScrollSprites(uiSheet);

    const [entries, setEntries] = useState<ListEntry[]>(createInitialEntries);
    const nextIdRef = useRef(INITIAL_ENTRY_COUNT + 1);

    const [viewportEntity, setViewportEntity] = useState<PcEntity | null>(null);
    const [contentEntity, setContentEntity] = useState<PcEntity | null>(null);
    const [scrollbarEntity, setScrollbarEntity] = useState<PcEntity | null>(null);
    const [handleEntity, setHandleEntity] = useState<PcEntity | null>(null);
    const [addEntryBg, setAddEntryBg] = useState<PcEntity | null>(null);
    const addButtonRef = useRef<ButtonComponent | null>(null);

    const handleAdd = useCallback(() => {
        const id = nextIdRef.current++;
        const kind = ENTRY_KINDS[Math.floor(Math.random() * ENTRY_KINDS.length)];
        const label = Math.floor(Math.random() * 100000).toString();
        setEntries((prev) => [...prev, { id, kind, label }]);
    }, []);

    const handleRemove = useCallback((id: number) => {
        setEntries((prev) => prev.filter((entry) => entry.id !== id));
    }, []);

    useEffect(() => {
        const btn = addButtonRef.current;
        if (!btn) return;
        btn.on('click', handleAdd);
        return () => {
            btn.off('click', handleAdd);
        };
    }, [handleAdd, addEntryBg]);

    const contentHeight =
        LAYOUT_PADDING_Y + entries.length * ENTRY_HEIGHT + Math.max(0, entries.length - 1) * LAYOUT_SPACING_Y;

    return (
        <>
            {/* Camera */}
            <Entity name="camera" position={[4, 3.5, 4]} rotation={[-30, 45, 0]}>
                <Camera clearColor={[0.204, 0.286, 0.369]} />
            </Entity>

            {/* 2D screen-space UI */}
            <Entity name="2d-screen">
                <Screen
                    screenSpace
                    scaleMode="blend"
                    scaleBlend={1}
                    resolution={[1280, 720]}
                    referenceResolution={[1280, 720]}
                />

                {/* Scroll view */}
                <Entity name="scroll-view">
                    <Element type="group" anchor={[0.5, 0.5, 0.5, 0.5]} pivot={[0.5, 0.5]} width={230} height={400} />
                    <ScrollView
                        horizontal={false}
                        vertical
                        scrollMode={SCROLL_MODE_BOUNCE}
                        bounceAmount={0.1}
                        friction={0.05}
                        verticalScrollbarVisibility={SCROLLBAR_VISIBILITY_SHOW_WHEN_REQUIRED}
                        viewportEntity={viewportEntity}
                        contentEntity={contentEntity}
                        verticalScrollbarEntity={scrollbarEntity}
                    />

                    {/* Background panel (9-sliced) */}
                    <Entity name="background">
                        <Element
                            type="image"
                            anchor={[0, 0, 1, 1]}
                            pivot={[0.5, 0.5]}
                            margin={[0, 0, 20, 0]}
                            sprite={sprites.greyPanel}
                        />
                    </Entity>

                    {/* Viewport */}
                    <Entity ref={setViewportEntity} name="viewport">
                        <Element
                            type="image"
                            anchor={[0, 0, 1, 1]}
                            pivot={[0, 1]}
                            margin={[0, 0, 20, 0]}
                            color={[0.2, 0.2, 0.2]}
                            mask
                        />

                        {/* Content */}
                        <Entity ref={setContentEntity} name="content">
                            <Element
                                type="group"
                                anchor={[0, 1, 0, 1]}
                                pivot={[0, 1]}
                                width={220}
                                height={contentHeight}
                                useInput
                            />
                            <LayoutGroup
                                orientation={ORIENTATION_VERTICAL}
                                reverseY
                                alignment={[0, 1]}
                                padding={[10, 10, 10, 10]}
                                spacing={[0, LAYOUT_SPACING_Y]}
                            />
                            {entries.map((entry) => (
                                <ScrollEntry
                                    key={entry.id}
                                    entry={entry}
                                    bgSprite={sprites[entry.kind]}
                                    crossSprite={sprites.greyCross}
                                    fontAsset={kenney}
                                    onRemove={handleRemove}
                                />
                            ))}
                        </Entity>
                    </Entity>

                    {/* Vertical scrollbar */}
                    <Entity ref={setScrollbarEntity} name="vertical-scrollbar" position={[4.536, 400, 0]}>
                        <Element
                            type="image"
                            anchor={[1, 0, 1, 1]}
                            pivot={[1, 1]}
                            width={20}
                            margin={[-15.464, 0, -4.536, 0]}
                            color={[0.5, 0.5, 0.5]}
                            sprite={sprites.greyPanel}
                        />
                        <Scrollbar
                            orientation={ORIENTATION_VERTICAL}
                            value={0}
                            handleSize={0.5}
                            handleEntity={handleEntity}
                        />

                        {/* Draggable handle */}
                        <Entity ref={setHandleEntity} name="handle">
                            <Element
                                type="image"
                                anchor={[0, 1, 1, 1]}
                                pivot={[1, 1]}
                                height={32}
                                margin={[0, 0, 0, 0]}
                                sprite={sprites.greyPanel}
                                useInput
                            />
                            <Button imageEntity={handleEntity} />
                        </Entity>
                    </Entity>
                </Entity>

                {/* Add entry button */}
                <Entity name="add-entry-button" position={[-10.094, 231.047, 0]}>
                    <Element
                        type="group"
                        anchor={[0.5, 0.5, 0.5, 0.5]}
                        pivot={[0.5, 0.5]}
                        width={190}
                        height={45}
                        useInput
                    />
                    <Button
                        ref={addButtonRef}
                        imageEntity={addEntryBg}
                        transitionMode={BUTTON_TRANSITION_MODE_TINT}
                        hoverTint={[0.82, 0.82, 0.82, 1]}
                        pressedTint={[0.361, 0.361, 0.361, 1]}
                    />
                    <Entity ref={setAddEntryBg} name="background">
                        <Element
                            type="image"
                            anchor={[0, 1, 0, 1]}
                            pivot={[0, 1]}
                            width={190}
                            height={45}
                            sprite={sprites.blueButton}
                        />
                        <Entity name="text">
                            <Element
                                type="text"
                                anchor={[0.1, 0.1, 0.9, 0.9]}
                                pivot={[0.5, 0.5]}
                                margin={[0, 0, 0, 0]}
                                fontAsset={kenney}
                                fontSize={32}
                                minFontSize={8}
                                maxFontSize={32}
                                autoFitWidth
                                autoFitHeight
                                autoWidth={false}
                                color={[1, 1, 1]}
                                text="Add entry"
                            />
                        </Entity>
                    </Entity>
                </Entity>
            </Entity>
        </>
    );
}
