'use client';

import type { AudioListenerComponent } from 'playcanvas';
import { Entity } from 'playcanvas';
import type { FC } from 'react';

import { useComponent } from '../hooks/index.ts';
import type { PublicProps, Serializable } from '../utils/types-utils.ts';
import { validatePropsPartial, createComponentDefinition, getStaticNullApplication } from '../utils/validation.ts';

/**
 * The AudioListener component makes its entity the point that positional sounds are heard from.
 * It usually goes on the entity that holds the `<Camera>`. Only one listener is heard at a time.
 *
 * @param {AudioListenerProps} props - The props to pass to the audio listener component.
 * @see https://api.playcanvas.com/engine/classes/AudioListenerComponent.html
 *
 * @example
 * <Entity>
 *   <Camera />
 *   <AudioListener />
 * </Entity>
 */
export const AudioListener: FC<AudioListenerProps> = (props) => {
    const safeProps = validatePropsPartial(props, componentDefinition);

    useComponent('audiolistener', safeProps, componentDefinition.schema);
    return null;
};

type AudioListenerProps = Partial<Serializable<PublicProps<AudioListenerComponent>>>;

const componentDefinition = createComponentDefinition<AudioListenerProps, AudioListenerComponent>(
    'AudioListener',
    () =>
        new Entity('mock-audiolistener', getStaticNullApplication()).addComponent(
            'audiolistener'
        ) as AudioListenerComponent,
    (component) => (component as AudioListenerComponent).system.destroy(),
    { apiName: 'AudioListenerComponent' }
);

export { componentDefinition as audioListenerComponentDefinition };
