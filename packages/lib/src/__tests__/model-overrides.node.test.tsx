import { Entity, StandardMaterial } from 'playcanvas';
import { expect, it } from 'vitest';

import { Node } from '../components/Model.ts';
import { createTestRoot } from '../testing.ts';

it('keeps index, name and wildcard precedence and restores each mesh when Node changes targets', async () => {
    const t = createTestRoot({ strictMode: true });
    const authored = new StandardMaterial();
    authored.name = 'Paint';
    const byIndex = new StandardMaterial();
    const byName = new StandardMaterial();
    const fallback = new StandardMaterial();

    const body = new Entity('Body', t.app);
    const door = new Entity('Door', t.app);
    for (const entity of [body, door]) {
        t.app.root.addChild(entity);
        entity.addComponent('render', { type: 'box' })!.meshInstances[0].material = authored;
    }
    const bodyMesh = body.render!.meshInstances[0];
    const doorMesh = door.render!.meshInstances[0];
    const overrides = { 'index:0': byIndex, Paint: fallback, 'name:Paint': byName, '*': fallback };
    try {
        await t.render(<Node entity={body} materialOverrides={overrides} />);
        expect(bodyMesh.material).toBe(byIndex);
        await t.rerender(<Node entity={body} materialOverrides={{ ...overrides, 'index:0': null }} />);
        expect(bodyMesh.material).toBe(byName);
        await t.rerender(<Node entity={door} materialOverrides={{ '*': fallback }} />);
        expect(bodyMesh.material).toBe(authored);
        expect(doorMesh.material).toBe(fallback);
        await t.render(null);
        expect(doorMesh.material).toBe(authored);
    } finally {
        await t.unmount();
        for (const material of [authored, byIndex, byName, fallback]) {
            material.destroy();
        }
    }
});
