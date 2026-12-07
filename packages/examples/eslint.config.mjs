import baseConfig from '../../eslint.config.mjs';

/** @type {import('eslint').Linter.Config[]} */
export default [
    ...baseConfig,
    {
        files: ['src/**/*.{ts,tsx}'],
        rules: {
            // A port sets up the engine the way its original does: `app.scene.exposure = 0.38`, on the
            // app that `useApp()` returns, inside an effect. The rule reads that as changing a hook's
            // value, which is what driving an imperative engine from React is.
            'react-hooks/immutability': 'off'
        }
    },
    {
        // .compare is the compare script's working folder. src/scripts and public/example-assets
        // hold the originals' scripts and files, copied unchanged from playcanvas/web-components
        // so they can be diffed against it.
        ignores: ['dist/', 'node_modules/', '.compare/', 'src/scripts/', 'public/example-assets/']
    }
];
