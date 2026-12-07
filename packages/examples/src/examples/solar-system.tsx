// Ported from https://github.com/playcanvas/web-components/blob/main/examples/solar-system.html
import { Application, Entity } from '@playcanvas/react';
import { Camera, Light, Script } from '@playcanvas/react/components';
import { useApp, useModel } from '@playcanvas/react/hooks';
import { TONEMAP_NEUTRAL, Vec3 } from 'playcanvas';
import type { Entity as PcEntity } from 'playcanvas';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { createPortal } from 'react-dom';

import { asset } from '../assets.ts';
import { Model } from '../lib/Model.tsx';
import { Wasm } from '../lib/Wasm.tsx';
import { NormalizeScale, PlanetSpin, PlanetTour, SunGlow, TourStop } from '../scripts/solar-system.mjs';

// The original's <style> block, verbatim. Inlined rather than imported as a stylesheet so that it
// leaves the document with the page: it styles `body`, `*` and the scrollbars.
import css from './solar-system.css?inline';

/**
 * The original is a document of its own that scrolls. The gallery's frame (src/style.css) is
 * made for pages that fill the window and stay put, so this hands back what the browser gives
 * the original by default. It also lets the canvas out of the frame's stacking context, to sit
 * between the giant type and the copy as the original's CSS expects, and keeps the frame's bar
 * as it is on other pages: on top, in its own type and box.
 */
const FRAME = `
html, body, #root { height: auto; }
body { overflow-y: visible; font-size: medium; line-height: normal; }
.example { position: static; }
.bar { position: fixed; z-index: 11; box-sizing: content-box; font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
`;

/** The original's `pc-app` rule. There is no such element here, so the canvas carries it. */
const CANVAS = {
    display: 'block',
    position: 'fixed',
    inset: 0,
    width: '100%',
    height: '100%',
    zIndex: 1,
    pointerEvents: 'none'
};

/** The bodies, in tour order: one `<pc-asset>` and one `<pc-model>` each in the original. */
const BODIES = ['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune'];
const glb = (name: string) => asset(`models/planets/${name}.glb`);

const SUN_RADIUS = 9;
const OVERVIEW_POSITION = new Vec3(7, -250, 22);
const OVERVIEW_TARGET = new Vec3(-20, -150, 0);
const TILT = {
    venus: new Vec3(0, 0, -3),
    earth: new Vec3(0, 0, -23.4),
    mars: new Vec3(0, 0, -25.2),
    jupiter: new Vec3(0, 0, -3.1),
    saturn: new Vec3(18, 0, -26.7),
    uranus: new Vec3(0, 0, -97.8),
    neptune: new Vec3(0, 0, -28.3)
};

// <Entity> sets position, rotation and scale again whenever a render hands it a new array, which
// would undo the scale normalizeScale gives a body and the turn planetSpin has put on it. Held
// here, the arrays are the same on every render (notes/solar-system.md).
const AT = {
    mercury: [0, -30, 0],
    venus: [0, -60, 0],
    earth: [0, -90, 0],
    mars: [0, -120, 0],
    jupiter: [0, -150, 0],
    saturn: [0, -180, 0],
    uranus: [0, -210, 0],
    neptune: [0, -240, 0]
} satisfies Record<string, [number, number, number]>;

const accent = (color: string) => ({ '--accent': color }) as CSSProperties;

export default function SolarSystem() {
    return (
        <Application style={CANVAS}>
            <Wasm modules={['Basis']}>
                <Page />
            </Wasm>
        </Application>
    );
}

/** `<pc-asset>`: the original's app loads every asset before it builds the scene. */
function Preload({ src, onLoad }: { src: string; onLoad: () => void }) {
    const { asset: model } = useModel(src);
    useEffect(() => {
        if (model) onLoad();
    }, [model, onLoad]);
    return null;
}

function Page() {
    const app = useApp();

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const halo = useRef<HTMLDivElement>(null);
    const starsFar = useRef<HTMLDivElement>(null);
    const starsNear = useRef<HTMLDivElement>(null);

    // What the original's script builds in the DOM (the rail's buttons, the bright stars) is
    // state here, drawn as JSX below
    const [sections, setSections] = useState<HTMLElement[]>([]);
    const [activeIndex, setActiveIndex] = useState(-1);
    const [brightStars, setBrightStars] = useState<CSSProperties[]>([]);

    // The scene. The original's app preloads its assets, builds the scene and only then starts,
    // which is when `whenReady('pc-app')` resolves: `preloaded` and `ready` are those two moments
    const camera = useRef<PcEntity>(null);
    const [planets, setPlanets] = useState<PcEntity | null>(null);
    const [loaded, setLoaded] = useState(0);
    const [bodies, setBodies] = useState<Record<string, PcEntity>>({});
    const preloaded = loaded >= BODIES.length;
    const ready = Object.keys(bodies).length === BODIES.length;
    const sunEntity = bodies.sun;
    const onAsset = useCallback(() => setLoaded((count) => count + 1), []);
    const onBody = (entity: PcEntity) => setBodies((found) => ({ ...found, [entity.name]: entity }));

    // What both halves of the script use, either side of its `await whenReady`
    const tourProgress = useRef(0);
    const remeasure = useRef<(() => void) | null>(null);

    useEffect(() => {
        const sections = Array.from(document.querySelectorAll<HTMLElement>('.section'));
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the sections are only in the document to find once it has mounted
        setSections(sections);
        const starLayers = [
            { element: starsFar.current!, factor: 0.05, density: 110, alpha: 0.5 },
            { element: starsNear.current!, factor: 0.12, density: 55, alpha: 0.85 }
        ];

        // ---- procedural starfield ----

        const buildStars = () => {
            const travel = document.documentElement.scrollHeight - window.innerHeight;
            const width = Math.max(window.innerWidth, 1024);
            for (const layer of starLayers) {
                const height = window.innerHeight + layer.factor * travel + 200;
                const count = Math.round((layer.density * height) / 900);
                const dots = [];
                for (let i = 0; i < count; i++) {
                    const x = Math.round(Math.random() * width);
                    const y = Math.round(Math.random() * height);
                    const alpha = (0.15 + Math.random() * layer.alpha).toFixed(2);
                    const spread = Math.random() < 0.08 ? 1 : 0;
                    dots.push(`${x}px ${y}px 0 ${spread}px rgba(255, 255, 255, ${alpha})`);
                }
                layer.element.style.boxShadow = dots.join(', ');
            }

            // a few brighter, twinkling stars on the near layer
            const near = starLayers[1];
            const height = window.innerHeight + near.factor * travel;
            const stars = [];
            for (let i = 0; i < 9; i++) {
                stars.push({
                    left: `${Math.round(Math.random() * width)}px`,
                    top: `${Math.round(Math.random() * height)}px`,
                    animationDelay: `${(Math.random() * 3).toFixed(2)}s`
                });
            }
            setBrightStars(stars);
        };

        // ---- scroll to tour progress ----

        let anchors: number[] = [];

        // The scroll offset at which each section's copy sits vertically centered in the
        // viewport. That is the moment the camera should reach the matching tour stop, so
        // the closest approach of each fly-by lands on the copy describing it
        const measure = () => {
            anchors = sections.map((section) => {
                const box = section.querySelector('.copy') || section;
                const rect = box.getBoundingClientRect();
                return rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2;
            });
        };

        // Piecewise map of scroll position to a fractional stop index, keyed on those
        // anchors: scrolling from one to the next drives one whole tour segment
        const computeT = () => {
            const y = window.scrollY;
            let i = anchors.length - 1;
            while (i > 0 && y < anchors[i]) i--;
            const start = anchors[i];
            const end = i + 1 < anchors.length ? anchors[i + 1] : start + 1;
            const f = end > start ? (y - start) / (end - start) : 0;
            return Math.max(0, Math.min(anchors.length - 1, i + f));
        };

        const onScroll = () => {
            const y = window.scrollY;
            const t = computeT();
            tourProgress.current = t;
            // Record the latest value on the app too, so the tour script can adopt
            // it if it initializes after this fires (see PlanetTour)
            (app as typeof app & { tourT: number }).tourT = t;
            app.fire('tour:t', t);
            if (!reducedMotion) {
                for (const layer of starLayers) {
                    layer.element.style.transform = `translate3d(0, ${(-y * layer.factor).toFixed(1)}px, 0)`;
                }
            }
            setActiveIndex(Math.round(t));
            document.body.classList.toggle('scrolled', y > 40);
        };

        window.addEventListener('scroll', onScroll, { passive: true });

        let resizeQueued = false;
        const onResize = () => {
            if (resizeQueued) return;
            resizeQueued = true;
            requestAnimationFrame(() => {
                resizeQueued = false;
                measure();
                buildStars();
                onScroll();
            });
        };
        window.addEventListener('resize', onResize);

        // ---- boot ----

        measure();
        buildStars();
        onScroll();
        remeasure.current = () => {
            measure();
            onScroll();
        };

        return () => {
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onResize);
            document.body.classList.remove('scrolled');
        };
    }, [app, reducedMotion]);

    // The rest of the script: what it does once `await whenReady('pc-app')` resolves
    useEffect(() => {
        if (!ready) return;

        document.body.classList.add('ready');
        remeasure.current?.();

        // ---- copy reveals ----

        const revealObserver = new IntersectionObserver(
            (entries) => {
                for (const entry of entries) {
                    if (entry.isIntersecting) {
                        entry.target.classList.add('visible');
                        revealObserver.unobserve(entry.target);
                    }
                }
            },
            { threshold: 0.3 }
        );
        sections.forEach((section) => {
            const copy = section.querySelector('.copy');
            if (copy) revealObserver.observe(copy);
        });

        // ---- sun glow ----

        // The halo is a DOM radial gradient layered behind the transparent canvas.
        // Projecting the sun into screen space every frame glues the glow to the sun
        // wherever the tour shows it - the hero, the transits and the family portrait.
        // It is strongest at the star, fades as the tour leaves it, and returns for
        // the closing overview.
        const sunRadius = SUN_RADIUS;
        const sunScreen = new Vec3();
        const toSun = new Vec3();
        let frame = 0;
        const glowLoop = () => {
            const cameraEntity = camera.current!;
            const cameraComponent = cameraEntity.camera;
            if (cameraComponent && halo.current) {
                const sunPos = sunEntity.getPosition();
                toSun.copy(sunPos).sub(cameraEntity.getPosition());
                const distance = toSun.length();
                const opacity = Math.max(
                    Math.min(1, Math.max(0, 1 - tourProgress.current)),
                    Math.min(1, Math.max(0, (tourProgress.current - 8.2) / 0.6))
                );
                if (distance > 0 && toSun.dot(cameraEntity.forward) > 0 && opacity > 0.001) {
                    cameraComponent.worldToScreen(sunPos, sunScreen);
                    const halfFov = (cameraComponent.fov * 0.5 * Math.PI) / 180;
                    const discRadius = (sunRadius / distance / Math.tan(halfFov)) * (window.innerHeight / 2);
                    const size = Math.round(discRadius * 5.3);
                    halo.current.style.left = `${Math.round(sunScreen.x)}px`;
                    halo.current.style.top = `${Math.round(sunScreen.y)}px`;
                    halo.current.style.width = `${size}px`;
                    halo.current.style.height = `${size}px`;
                    halo.current.style.opacity = opacity.toFixed(3);
                } else {
                    halo.current.style.opacity = '0';
                }
            }
            frame = requestAnimationFrame(glowLoop);
        };
        glowLoop();

        return () => {
            cancelAnimationFrame(frame);
            revealObserver.disconnect();
            document.body.classList.remove('ready');
        };
    }, [ready, sections, sunEntity]);

    return (
        <>
            {/* Assets */}
            {BODIES.map((name) => (
                <Preload key={name} src={glb(name)} onLoad={onAsset} />
            ))}
            {/* Camera */}
            <Entity name="camera" position={[0, 0, 63]} ref={camera}>
                <Camera clearColor="#00000000" fov={35} nearClip={0.5} farClip={1500} toneMapping={TONEMAP_NEUTRAL} />
                {/* Lock the camera to the scroll position and drop the idle drift under reduced motion */}
                <Script
                    script={PlanetTour}
                    planets={ready ? planets : null}
                    frame={7}
                    side={0.35}
                    rise={0.6}
                    smoothing={reducedMotion ? 0 : 0.04}
                    ease={1.4}
                    track={0.4}
                    drift={reducedMotion ? 0 : 1}
                    overviewPosition={OVERVIEW_POSITION}
                    overviewTarget={OVERVIEW_TARGET}
                />
            </Entity>
            {/* Lighting: warm key, faint cool fill */}
            <Entity name="key-light" rotation={[50, 30, 0]}>
                <Light type="directional" color="#fff2dd" intensity={2.2} />
            </Entity>
            <Entity name="fill-light" rotation={[-130, -40, 0]}>
                <Light type="directional" color="#5b74d9" intensity={0.15} />
            </Entity>
            {/* Bodies: the tour visits this group's children, in order */}
            <Entity name="planets" ref={setPlanets}>
                {preloaded && (
                    <>
                        <Model name="sun" src={glb('sun')} onReady={onBody}>
                            <Script script={NormalizeScale} radius={SUN_RADIUS} />
                            <Script script={PlanetSpin} speed={1.5} />
                            <Script script={SunGlow} intensity={6} />
                        </Model>
                        <Model name="mercury" src={glb('mercury')} position={AT.mercury} onReady={onBody}>
                            <Script script={NormalizeScale} radius={1.05} />
                            <Script script={PlanetSpin} speed={2} />
                        </Model>
                        <Model name="venus" src={glb('venus')} position={AT.venus} onReady={onBody}>
                            <Script script={NormalizeScale} radius={1.55} />
                            <Script script={PlanetSpin} speed={-1.5} tilt={TILT.venus} />
                        </Model>
                        <Model name="earth" src={glb('earth')} position={AT.earth} onReady={onBody}>
                            <Script script={NormalizeScale} radius={1.65} />
                            <Script script={PlanetSpin} speed={5} tilt={TILT.earth} />
                        </Model>
                        <Model name="mars" src={glb('mars')} position={AT.mars} onReady={onBody}>
                            <Script script={NormalizeScale} radius={1.3} />
                            <Script script={PlanetSpin} speed={5} tilt={TILT.mars} />
                        </Model>
                        <Model name="jupiter" src={glb('jupiter')} position={AT.jupiter} onReady={onBody}>
                            <Script script={NormalizeScale} radius={4.5} />
                            <Script script={PlanetSpin} speed={12} tilt={TILT.jupiter} />
                        </Model>
                        <Model name="saturn" src={glb('saturn')} position={AT.saturn} onReady={onBody}>
                            <Script script={NormalizeScale} radius={6.2} />
                            <Script script={PlanetSpin} speed={10} tilt={TILT.saturn} />
                            <Script script={TourStop} radius={4.6} />
                        </Model>
                        <Model name="uranus" src={glb('uranus')} position={AT.uranus} onReady={onBody}>
                            <Script script={NormalizeScale} radius={2.6} />
                            <Script script={PlanetSpin} speed={7} tilt={TILT.uranus} />
                        </Model>
                        <Model name="neptune" src={glb('neptune')} position={AT.neptune} onReady={onBody}>
                            <Script script={NormalizeScale} radius={2.5} />
                            <Script script={PlanetSpin} speed={7} tilt={TILT.neptune} />
                        </Model>
                    </>
                )}
            </Entity>
            {createPortal(
                <>
                    <style>{css}</style>
                    <style>{FRAME}</style>

                    {/* Starfield (procedural - no texture assets) */}
                    <div id="stars" aria-hidden="true">
                        <div className="star-layer" id="stars-far" ref={starsFar}></div>
                        <div className="star-layer" id="stars-near" ref={starsNear}>
                            {brightStars.map((star, index) => (
                                <div key={index} className="bright-star" style={star}></div>
                            ))}
                        </div>
                        <div id="sun-halo" ref={halo}></div>
                    </div>

                    {NARRATIVE}

                    {/* Chrome */}
                    <header className="brand">
                        <strong>PlayCanvas</strong> &middot; Web Components
                    </header>
                    <nav className="rail" aria-label="Tour stops">
                        {sections.map((section, index) => (
                            <button
                                key={section.dataset.label}
                                type="button"
                                aria-label={section.dataset.label}
                                className={index === activeIndex ? 'active' : undefined}
                                style={accent(section.style.getPropertyValue('--accent'))}
                                onClick={() => section.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' })}
                            >
                                <span className="label">{section.dataset.label}</span>
                            </button>
                        ))}
                    </nav>
                    <div className="cue">Scroll</div>

                    {/* Loader */}
                    <div id="loader" role="status" aria-label="Loading">
                        <p className="loader-title">The Solar System</p>
                        <div className="loader-bar">
                            <div id="loader-fill" style={{ transform: `scaleX(${loaded / BODIES.length})` }}></div>
                        </div>
                    </div>
                </>,
                document.body
            )}
        </>
    );
}

/* Narrative */
const NARRATIVE = (
    <main className="content">
        <section className="section" data-label="Sun" style={accent('#ffb45e')}>
            <span className="giant" aria-hidden="true">
                The Sun
            </span>
            <div className="copy">
                <p className="overline">A scroll through the solar system</p>
                <h1>The Sun</h1>
                <p className="lede">
                    Every story here begins with a star. Scroll to fall away from it &mdash; past eight worlds, out to
                    the edge of the map.
                </p>
                <dl className="stats">
                    <div>
                        <dt>Type</dt>
                        <dd>G2V yellow dwarf</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>1,392,700 km</dd>
                    </div>
                    <div>
                        <dt>Surface</dt>
                        <dd>5,505 &deg;C</dd>
                    </div>
                    <div>
                        <dt>Age</dt>
                        <dd>4.6 billion years</dd>
                    </div>
                </dl>
                <p className="fact">
                    The Sun holds 99.86% of the solar system&apos;s mass and fuses about 600 million tonnes of hydrogen
                    every second.
                </p>
            </div>
        </section>

        <section className="section" data-label="Mercury" style={accent('#c8b8a6')}>
            <span className="giant" aria-hidden="true">
                Mercury
            </span>
            <div className="copy">
                <p className="overline">01 &middot; The messenger</p>
                <h2>Mercury</h2>
                <p className="lede">Small, scorched, and in a hurry.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>57.9M km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>4,879 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>88 days</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>0</dd>
                    </div>
                </dl>
                <p className="fact">
                    A single sunrise-to-sunrise day lasts 176 Earth days &mdash; twice as long as Mercury&apos;s year.
                </p>
            </div>
        </section>

        <section className="section" data-label="Venus" style={accent('#eac77c')}>
            <span className="giant" aria-hidden="true">
                Venus
            </span>
            <div className="copy">
                <p className="overline">02 &middot; The morning star</p>
                <h2>Venus</h2>
                <p className="lede">Beauty with a crushing secret.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>108.2M km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>12,104 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>225 days</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>0</dd>
                    </div>
                </dl>
                <p className="fact">
                    Beneath 90 atmospheres of carbon dioxide, the surface is hot enough to melt lead &mdash; and the Sun
                    rises in the west.
                </p>
            </div>
        </section>

        <section className="section" data-label="Earth" style={accent('#6ea8ff')}>
            <span className="giant" aria-hidden="true">
                Earth
            </span>
            <div className="copy">
                <p className="overline">03 &middot; The blue marble</p>
                <h2>Earth</h2>
                <p className="lede">The only address we&apos;ve ever had.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>149.6M km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>12,742 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>365.25 days</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>1</dd>
                    </div>
                </dl>
                <p className="fact">
                    Seventy-one percent ocean, one magnetic shield, and the only known life in the universe.
                </p>
            </div>
        </section>

        <section className="section" data-label="Mars" style={accent('#e0765a')}>
            <span className="giant" aria-hidden="true">
                Mars
            </span>
            <div className="copy">
                <p className="overline">04 &middot; The red planet</p>
                <h2>Mars</h2>
                <p className="lede">Rust, dust, and our next footprints.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>227.9M km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>6,779 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>687 days</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>2</dd>
                    </div>
                </dl>
                <p className="fact">
                    Olympus Mons rises 22 km above the plains &mdash; two and a half times the height of Everest.
                </p>
            </div>
        </section>

        <section className="section" data-label="Jupiter" style={accent('#d9a26a')}>
            <span className="giant" aria-hidden="true">
                Jupiter
            </span>
            <div className="copy">
                <p className="overline">05 &middot; The giant</p>
                <h2>Jupiter</h2>
                <p className="lede">The heavyweight that shields us all.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>778.5M km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>139,820 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>11.9 years</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>95</dd>
                    </div>
                </dl>
                <p className="fact">
                    The Great Red Spot is a storm wider than Earth that has raged for at least three centuries.
                </p>
            </div>
        </section>

        <section className="section" data-label="Saturn" style={accent('#e8cf94')}>
            <span className="giant" aria-hidden="true">
                Saturn
            </span>
            <div className="copy">
                <p className="overline">06 &middot; The ringed one</p>
                <h2>Saturn</h2>
                <p className="lede">The showpiece of the solar system.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>1.43B km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>116,460 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>29.4 years</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>274</dd>
                    </div>
                </dl>
                <p className="fact">The rings span 280,000 km, yet in places they are barely ten meters thick.</p>
            </div>
        </section>

        <section className="section" data-label="Uranus" style={accent('#82d7d7')}>
            <span className="giant" aria-hidden="true">
                Uranus
            </span>
            <div className="copy">
                <p className="overline">07 &middot; The sideways world</p>
                <h2>Uranus</h2>
                <p className="lede">The planet that rolls through its year.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>2.87B km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>50,724 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>84 years</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>28</dd>
                    </div>
                </dl>
                <p className="fact">
                    Knocked onto its side long ago, each pole gets 42 years of daylight followed by 42 years of night.
                </p>
            </div>
        </section>

        <section className="section" data-label="Neptune" style={accent('#6b83e8')}>
            <span className="giant" aria-hidden="true">
                Neptune
            </span>
            <div className="copy">
                <p className="overline">08 &middot; The last giant</p>
                <h2>Neptune</h2>
                <p className="lede">Far, dark, and furiously windy.</p>
                <dl className="stats">
                    <div>
                        <dt>Distance</dt>
                        <dd>4.50B km</dd>
                    </div>
                    <div>
                        <dt>Diameter</dt>
                        <dd>49,244 km</dd>
                    </div>
                    <div>
                        <dt>Year</dt>
                        <dd>164.8 years</dd>
                    </div>
                    <div>
                        <dt>Moons</dt>
                        <dd>16</dd>
                    </div>
                </dl>
                <p className="fact">
                    Predicted by mathematics before any telescope found it, with winds that top 2,000 km/h.
                </p>
            </div>
        </section>

        <section className="section section-outro" data-label="Overview" style={accent('#9aa4c0')}>
            <div className="copy">
                <p className="overline">One star &middot; Eight worlds</p>
                <h2>The family portrait</h2>
                <p className="lede">
                    From a scorched rock 58 million kilometers out, to an ice giant 4.5 billion kilometers from home
                    &mdash; one line of light around an ordinary star.
                </p>
                <p className="credits">
                    Built with{' '}
                    <a href="https://github.com/playcanvas/web-components" target="_blank" rel="noopener noreferrer">
                        PlayCanvas Web Components
                    </a>{' '}
                    &middot;{' '}
                    <a
                        href="https://github.com/playcanvas/web-components/blob/main/examples/solar-system.html"
                        target="_blank"
                        rel="noopener noreferrer"
                    >
                        View source
                    </a>
                </p>
            </div>
        </section>
    </main>
);
