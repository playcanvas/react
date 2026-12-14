import {
    AnimTrack,
    Asset,
    BLEND_NORMAL,
    CULLFACE_NONE,
    Script as PcScript,
    ShaderMaterial as PcShaderMaterial,
    StandardMaterial as PcStandardMaterial,
    Texture
} from 'playcanvas';
import type {
    AnimComponent,
    CameraComponent,
    Entity as PcEntity,
    FogParams,
    Scene as PcScene,
    Sky as PcSky,
    SoundSlot,
    SpriteAnimationClip,
    SpriteComponent
} from 'playcanvas';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
    Anim,
    AudioListener,
    Button,
    Camera,
    Collision,
    Component,
    Element,
    Entity,
    Environment,
    Fog,
    GSplat,
    Joint,
    LayoutChild,
    LayoutGroup,
    Light,
    ParticleSystem,
    Render,
    RigidBody,
    Scene,
    Screen,
    Script,
    ScrollView,
    Scrollbar,
    ShaderMaterial,
    Sky,
    Sound,
    Sprite,
    StandardMaterial,
    useAdvance,
    useApp,
    useInvalidate,
    useLoadingProgress,
    useMaterial,
    usePhysics,
    useShaderMaterial
} from '../core.ts';
import { createTestRoot } from '../testing.ts';

describe.each([
    { label: 'normal', strictMode: false },
    { label: 'StrictMode', strictMode: true }
])('Phase 2 Public Components, Singletons, Scripts & Materials ($label)', ({ strictMode }) => {
    it('mounts <Sound> + <Sound.Slot> in 1 commit with frame-1 ref and does not restart audio on unrelated re-renders', async () => {
        const t = createTestRoot({ strictMode });
        const slotRef = { current: null as SoundSlot | null };

        function AudioRig({ volume, extraTick }: { volume: number; extraTick: number }) {
            void extraTick;
            return createElement(
                Entity,
                { name: 'speaker' },
                createElement(
                    Sound,
                    { positional: true },
                    createElement(Sound.Slot, {
                        name: 'hum',
                        loop: true,
                        volume,
                        ref: slotRef
                    })
                )
            );
        }

        await t.render(createElement(AudioRig, { volume: 0.4, extraTick: 0 }));
        const speaker = t.app.root.findByName('speaker') as PcEntity;
        expect(speaker.sound).toBeDefined();
        expect(slotRef.current).toBe(speaker.sound?.slot('hum'));
        expect(slotRef.current?.volume).toBeCloseTo(0.4);
        expect(slotRef.current?.loop).toBe(true);

        const playSpy = vi.spyOn(slotRef.current!, 'play');
        const stopSpy = vi.spyOn(slotRef.current!, 'stop');

        // Unrelated re-render with identical slot props must NOT touch/restart audio
        await t.render(createElement(AudioRig, { volume: 0.4, extraTick: 1 }));
        expect(playSpy).not.toHaveBeenCalled();
        expect(stopSpy).not.toHaveBeenCalled();

        // Changing volume updates slot in place without restarting
        await t.render(createElement(AudioRig, { volume: 0.8, extraTick: 2 }));
        expect(slotRef.current?.volume).toBeCloseTo(0.8);
        expect(stopSpy).not.toHaveBeenCalled();

        // Unmount cleans up slot
        await t.render(null);
        expect(t.app.root.findByName('speaker')).toBeNull();

        await t.unmount();
    });

    it('<Script> placed before <Camera> sees this.entity.camera in its constructor and merges attributes', async () => {
        const t = createTestRoot({ strictMode });
        let cameraInConstructor: CameraComponent | undefined;

        class OrbitScript extends PcScript {
            static scriptName = 'orbitScript';
            speed = 1;
            damping = 0.5;
            constructor(args: { app: typeof t.app; entity: PcEntity }) {
                super(args);
                cameraInConstructor = this.entity.camera;
            }
        }

        const scriptRef = { current: null as OrbitScript | null };
        const camRef = { current: null as CameraComponent | null };

        await t.render(
            createElement(
                Entity,
                { name: 'cam-rig' },
                createElement(Script, {
                    script: OrbitScript,
                    attributes: { speed: 2, damping: 0.9 },
                    speed: 5, // explicit prop overrides attributes
                    ref: scriptRef
                }),
                createElement(Camera, { fov: 55, ref: camRef })
            )
        );

        expect(camRef.current).toBeDefined();
        expect(cameraInConstructor).toBe(camRef.current);
        expect(scriptRef.current).toBeInstanceOf(OrbitScript);
        expect(scriptRef.current?.speed).toBe(5);
        expect(scriptRef.current?.damping).toBe(0.9);

        await t.unmount();
    });

    it('<Component type="audiolistener" /> and all 19 ECS components mount cleanly', async () => {
        const t = createTestRoot({ strictMode });
        const spriteClipRef = { current: null as SpriteAnimationClip | null };
        const spriteRef = { current: null as SpriteComponent | null };
        const animRef = { current: null as AnimComponent | null };

        const track = new AnimTrack('walk', 1, [], [], []);

        await t.render(
            createElement(
                Entity,
                { name: 'ecs-showcase' },
                createElement(Component<'audiolistener'>, { type: 'audiolistener' }),
                createElement(Entity, { name: 'n-cam' }, createElement(Camera, { fov: 50 })),
                createElement(
                    Entity,
                    { name: 'n-light' },
                    createElement(Light, { type: 'directional', color: '#ffeecc' })
                ),
                createElement(Entity, { name: 'n-render' }, createElement(Render, { type: 'box' })),
                createElement(Entity, { name: 'n-gsplat' }, createElement(GSplat, { unified: true })),
                createElement(Entity, { name: 'n-listener' }, createElement(AudioListener, {})),
                createElement(Entity, { name: 'n-particles' }, createElement(ParticleSystem, { autoPlay: false })),
                createElement(
                    Entity,
                    { name: 'n-phys' },
                    createElement(Collision, { type: 'box', halfExtents: [1, 1, 1] }),
                    createElement(RigidBody, { type: 'static' }),
                    createElement(Joint, { enableCollision: false })
                ),
                createElement(
                    Entity,
                    { name: 'n-ui' },
                    createElement(Screen, { screenSpace: true, scaleMode: 'blend' }),
                    createElement(Element, { type: 'group', width: 200, height: 100 }),
                    createElement(Button, { hoverTint: '#aabbcc' }),
                    createElement(LayoutGroup, { orientation: 0 }),
                    createElement(LayoutChild, { minWidth: 10 }),
                    createElement(ScrollView, { horizontal: true }),
                    createElement(Scrollbar, { orientation: 0 })
                ),
                createElement(
                    Entity,
                    { name: 'n-sprite' },
                    createElement(
                        Sprite,
                        { type: 'animated', ref: spriteRef },
                        createElement(Sprite.Clip, { name: 'idle', fps: 12, loop: true, ref: spriteClipRef })
                    )
                ),
                createElement(
                    Entity,
                    { name: 'n-anim' },
                    createElement(
                        Anim,
                        { activate: false, ref: animRef },
                        createElement(Anim.Layer, { name: 'Base', weight: 1 }),
                        createElement(Anim.Clip, { name: 'Walk', track, layer: 'Base', speed: 1.5, loop: true })
                    )
                )
            )
        );

        const showcase = t.app.root.findByName('ecs-showcase') as PcEntity;
        expect(showcase.audiolistener).toBeDefined();
        expect((t.app.root.findByName('n-cam') as PcEntity).camera?.fov).toBe(50);
        expect((t.app.root.findByName('n-light') as PcEntity).light?.type).toBe('directional');
        expect((t.app.root.findByName('n-render') as PcEntity).render?.type).toBe('box');
        expect((t.app.root.findByName('n-gsplat') as PcEntity).gsplat?.unified).toBe(true);
        expect((t.app.root.findByName('n-listener') as PcEntity).audiolistener).toBeDefined();
        expect((t.app.root.findByName('n-particles') as PcEntity).particlesystem).toBeDefined();
        expect((t.app.root.findByName('n-phys') as PcEntity).joint).toBeDefined();
        expect((t.app.root.findByName('n-ui') as PcEntity).scrollview).toBeDefined();
        expect((t.app.root.findByName('n-ui') as PcEntity).scrollbar).toBeDefined();
        expect(spriteClipRef.current?.name).toBe('idle');
        expect(spriteRef.current?.clip('idle')).toBe(spriteClipRef.current);
        expect(animRef.current?.baseLayer).toBeDefined();

        await t.render(null);
        expect(t.app.root.findByName('ecs-showcase')).toBeNull();
        await t.unmount();
    });

    it('<Scene>, <Sky> (including sky.node transform), <Fog>, and <Environment> snapshot and restore on unmount', async () => {
        const t = createTestRoot({ strictMode });

        const origExposure = t.app.scene.exposure;
        const origFogType = t.app.scene.fog.type;
        const origSkyType = t.app.scene.sky.type;
        const origSkyScale = t.app.scene.sky.node.getLocalScale().clone();
        const origSkyboxIntensity = t.app.scene.skyboxIntensity;

        const envTex = new Texture(t.app.graphicsDevice, { width: 4, height: 4 });
        const envAsset = new Asset('env-atlas', 'texture', { url: 'env.png' });
        envAsset.resource = envTex;

        const sceneRef = { current: null as PcScene | null };
        const skyRef = { current: null as PcSky | null };
        const fogRef = { current: null as FogParams | null };

        await t.render(
            createElement(
                Entity,
                { name: 'env-host' },
                createElement(Scene, { exposure: 2.5, ref: sceneRef }),
                createElement(Sky, { type: 'dome', scale: [20, 20, 20], position: [0, 3, 0], ref: skyRef }),
                createElement(Fog, { type: 'exp2', color: '#112233', density: 0.05, ref: fogRef }),
                createElement(Environment, { envAtlas: envAsset, skyboxIntensity: 3.0 })
            )
        );

        expect(sceneRef.current).toBe(t.app.scene);
        expect(skyRef.current).toBe(t.app.scene.sky);
        expect(fogRef.current).toBe(t.app.scene.fog);
        expect(t.app.scene.exposure).toBe(2.5);
        expect(t.app.scene.sky.type).toBe('dome');
        expect(t.app.scene.sky.node.getLocalScale().x).toBe(20);
        expect(t.app.scene.sky.node.getLocalPosition().y).toBe(3);
        expect(t.app.scene.fog.type).toBe('exp2');
        expect(t.app.scene.fog.density).toBe(0.05);
        expect(t.app.scene.envAtlas).toBe(envTex);
        expect(t.app.scene.skyboxIntensity).toBe(3.0);

        // Unmount restores every singleton baseline cleanly
        await t.render(null);
        expect(t.app.scene.exposure).toBe(origExposure);
        expect(t.app.scene.sky.type).toBe(origSkyType);
        expect(t.app.scene.sky.node.getLocalScale().x).toBe(origSkyScale.x);
        expect(t.app.scene.fog.type).toBe(origFogType);
        expect(t.app.scene.envAtlas).toBeNull();
        expect(t.app.scene.skyboxIntensity).toBe(origSkyboxIntensity);

        envTex.destroy();
        await t.unmount();
    });

    it('<StandardMaterial>, <ShaderMaterial>, useMaterial, and useShaderMaterial apply base Material props, unwrap Assets, default useMetalness, and destroy safely under StrictMode', async () => {
        const t = createTestRoot({ strictMode });
        const diffuseTex = new Texture(t.app.graphicsDevice, { width: 2, height: 2 });
        const diffuseAsset = new Asset('diff', 'texture', { url: 'diff.png' });
        diffuseAsset.resource = diffuseTex;

        const declMatRef = { current: null as PcStandardMaterial | null };
        const shaderMatRef = { current: null as PcShaderMaterial | null };
        const hookMatDestroySpy = vi.fn();
        const captured = {
            hookMat: null as PcStandardMaterial | null,
            shaderHookMat: null as PcShaderMaterial | null
        };

        function MaterialShowcase({
            metalness,
            explicitNoMetal,
            onCapture
        }: {
            metalness?: number;
            explicitNoMetal?: boolean;
            onCapture: (mat: PcStandardMaterial, shader: PcShaderMaterial) => void;
        }) {
            const sharedMat = useMaterial({
                diffuse: '#ff8800',
                diffuseMap: diffuseAsset,
                metalness,
                useMetalness: explicitNoMetal ? false : undefined,
                blendType: BLEND_NORMAL,
                cull: CULLFACE_NONE,
                depthWrite: false,
                flatShading: true
            });
            const sharedShader = useShaderMaterial({
                depthTest: false,
                blendType: BLEND_NORMAL
            });

            return createElement(
                Entity,
                { name: 'mat-root' },
                createElement(
                    Entity,
                    { name: 'decl-box' },
                    createElement(
                        Render,
                        { type: 'box' },
                        createElement(StandardMaterial, {
                            diffuse: '#00ff88',
                            diffuseMap: diffuseAsset,
                            metalness: 0.9,
                            blendType: BLEND_NORMAL,
                            depthWrite: false,
                            flatShading: true,
                            ref: declMatRef
                        })
                    )
                ),
                createElement(
                    Entity,
                    { name: 'shader-box' },
                    createElement(
                        Render,
                        { type: 'box' },
                        createElement(ShaderMaterial, {
                            depthWrite: false,
                            cull: CULLFACE_NONE,
                            ref: shaderMatRef
                        })
                    )
                ),
                createElement(
                    Entity,
                    {
                        name: 'shared-box',
                        ref: () => {
                            onCapture(sharedMat, sharedShader);
                        }
                    },
                    createElement(Render, { type: 'box', material: sharedMat })
                )
            );
        }

        const handleCapture = (mat: PcStandardMaterial, shader: PcShaderMaterial) => {
            captured.hookMat = mat;
            captured.shaderHookMat = shader;
        };

        await t.render(createElement(MaterialShowcase, { metalness: 0.75, onCapture: handleCapture }));

        // Declarative StandardMaterial
        expect(declMatRef.current).toBeInstanceOf(PcStandardMaterial);
        expect(declMatRef.current!.diffuseMap).toBe(diffuseTex);
        expect(declMatRef.current!.useMetalness).toBe(true);
        expect(declMatRef.current!.metalness).toBe(0.9);
        expect(declMatRef.current!.blendType).toBe(BLEND_NORMAL);
        expect(declMatRef.current!.depthWrite).toBe(false);
        expect(declMatRef.current!.flatShading).toBe(true);

        // Declarative ShaderMaterial
        expect(shaderMatRef.current).toBeInstanceOf(PcShaderMaterial);
        expect(shaderMatRef.current!.depthWrite).toBe(false);
        expect(shaderMatRef.current!.cull).toBe(CULLFACE_NONE);

        // Hook useMaterial & useShaderMaterial
        expect(captured.hookMat).toBeInstanceOf(PcStandardMaterial);
        expect(captured.hookMat!.diffuseMap).toBe(diffuseTex);
        expect(captured.hookMat!.useMetalness).toBe(true);
        expect(captured.hookMat!.blendType).toBe(BLEND_NORMAL);
        expect(captured.hookMat!.cull).toBe(CULLFACE_NONE);
        expect(captured.hookMat!.depthWrite).toBe(false);
        expect(captured.hookMat!.flatShading).toBe(true);
        expect(captured.shaderHookMat).toBeInstanceOf(PcShaderMaterial);
        expect(captured.shaderHookMat!.depthTest).toBe(false);

        const origDestroy = captured.hookMat!.destroy.bind(captured.hookMat);
        captured.hookMat!.destroy = () => {
            hookMatDestroySpy();
            origDestroy();
        };

        // Explicit useMetalness={false} must win even when metalness is provided
        await t.render(
            createElement(MaterialShowcase, { metalness: 0.5, explicitNoMetal: true, onCapture: handleCapture })
        );
        expect(captured.hookMat!.useMetalness).toBe(false);

        // Unmount destroys materials cleanly (including deferred microtask cleanup) before graphicsDevice teardown
        await t.render(null);
        await Promise.resolve();
        expect(hookMatDestroySpy).toHaveBeenCalledTimes(1);

        diffuseTex.destroy();
        await t.unmount();
    });

    it('exposes useApp, useInvalidate, useAdvance, usePhysics, and useLoadingProgress hooks cleanly', async () => {
        const t = createTestRoot({ strictMode });
        const results: {
            hasApp: boolean;
            hasInvalidate: boolean;
            hasAdvance: boolean;
            physics: boolean;
            progress: number;
        }[] = [];

        function HookProbe({
            onSnapshot
        }: {
            onSnapshot: (s: {
                hasApp: boolean;
                hasInvalidate: boolean;
                hasAdvance: boolean;
                physics: boolean;
                progress: number;
            }) => void;
        }) {
            const app = useApp();
            const invalidate = useInvalidate();
            const advance = useAdvance();
            const physics = usePhysics();
            const progress = useLoadingProgress();
            return createElement(Entity, {
                name: 'probe',
                ref: () => {
                    onSnapshot({
                        hasApp: app === t.app,
                        hasInvalidate: typeof invalidate === 'function',
                        hasAdvance: typeof advance === 'function',
                        physics,
                        progress
                    });
                }
            });
        }

        await t.render(
            createElement(HookProbe, {
                onSnapshot: (s) => {
                    results.push(s);
                }
            })
        );
        expect(results.at(-1)).toEqual({
            hasApp: true,
            hasInvalidate: true,
            hasAdvance: true,
            physics: false,
            progress: 1
        });

        await t.unmount();
    });
});
