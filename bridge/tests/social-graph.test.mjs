import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSocialGraph } from '../src/character/social-graph.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-social-'));
const file = path.join(dir, 'social.json');
const graph = createSocialGraph({ file, ownerId: 'owner' });

graph.observe({ id: 'u1', name: '只群聊的人', key: 'group:1', text: '群里冒个泡' });
const groupOnly = graph.list().find((x) => x.id === 'u1');
assert.equal(groupOnly.groupCount, 1);
assert.equal(groupOnly.directCount, 0);
assert.match(graph.describe({ id: 'u1' }), /只在群里见过/);

graph.observe({ id: 'u1', name: '只群聊的人', key: 'private:u1', text: '单独说句话' });
const mixed = graph.list().find((x) => x.id === 'u1');
assert.equal(mixed.directCount, 1);

const empty = { id: 'ghost', name: '没说过话', count: 0, keys: [] };
fs.writeFileSync(file, JSON.stringify({ ghost: empty }, null, 2));
const reloaded = createSocialGraph({ file, ownerId: 'owner' });
assert.equal(reloaded.list().some((x) => x.id === 'ghost'), false);

fs.rmSync(dir, { recursive: true, force: true });
console.log('social-graph.test: assertions passed');
