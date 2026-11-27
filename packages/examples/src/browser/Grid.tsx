import type { Example } from '../examples.ts';

import { byCategory } from './group.ts';
import { followsHere, hrefOf } from './routing.ts';
import { thumbnail, THUMBNAIL } from './thumbnails.ts';

interface GridProps {
    /** The examples the search leaves, in list order. */
    visible: Example[];
    active: Example;
    /** A link to an example was followed. */
    onFollow: () => void;
}

/** Every example as a picture of itself, under the sidebar's categories and narrowed by its search. */
export function Grid({ visible, active, onFollow }: GridProps) {
    return (
        <div className="view grid">
            {byCategory(visible).map(([category, examples]) => (
                <section key={category}>
                    <h3 className="category-title">{category}</h3>
                    <ul className="grid-list">
                        {examples.map((example) => (
                            <li key={example.slug}>
                                <a
                                    className="card"
                                    href={hrefOf(example)}
                                    aria-current={example === active ? 'page' : undefined}
                                    onClick={(e) => followsHere(e) && onFollow()}
                                >
                                    <img
                                        className="card-image"
                                        src={thumbnail(example.slug)}
                                        alt=""
                                        loading="lazy"
                                        {...THUMBNAIL}
                                    />
                                    <span className="card-name">{example.name}</span>
                                </a>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {visible.length === 0 && (
                <p className="no-results" role="status">
                    No examples found
                </p>
            )}
        </div>
    );
}
