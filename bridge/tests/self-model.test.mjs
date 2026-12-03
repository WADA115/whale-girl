import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSelfModel } from '../src/character/self-model.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-self-model-'));
const file = path.join(dir, 'self-model.json');
const model = createSelfModel({ file });

model.ingestReflection([
  '[信] 他反复说再看看，可能不是没时间，是不想拍板',
  '[值] 我可以陪他想，但不替他做决定',
  '[叙事] 这段时间一直在弄 BLUE-47，模型却迟迟没定',
  '[牵挂] BLUE-47 最后到底能不能落地',
  '[冲突] 想催他，又怕催了反而让他更躲'
], 'private:local');

const text = model.describe({ query: 'BLUE-47 模型还没定', key: 'private:local' });
assert.match(text, /不想拍板/);
assert.match(text, /不替他做决定/);
assert.match(text, /迟迟没定/);
assert.match(text, /能不能落地/);
assert.match(text, /想催他/);

model.recordBelief('他会直接把想法说出来', { key: 'private:local' });
model.recordBelief('他不会直接把想法说出来', { key: 'private:local' });
assert.match(model.describe({ query: '想法', key: 'private:local' }), /新看法|旧看法/);
assert.equal(model.chapters().length >= 1, true);
const concern = model.hotConcerns({ key: 'private:local', limit: 5 })[0];
assert.ok(concern?.effectiveHeat > 0);
assert.equal(model.markConcernRaised(concern.id), true);
assert.ok(model.hotConcerns({ key: 'private:local', limit: 5 }).find((x) => x.id === concern.id).effectiveHeat < concern.effectiveHeat);
model.noteConcernAddressed({ query: 'BLUE-47 能不能落地', key: 'private:local' });
assert.equal(model.resolveConcern(concern.id), true);
assert.equal(model.hotConcerns({ key: 'private:local', limit: 5 }).some((x) => x.id === concern.id), false);

assert.equal(model.versions().length >= 1, true);
const versionId = model.versions().at(-1).id;
assert.equal(model.revert(versionId), true);
assert.equal(model.describe({ query: '项目', key: 'private:local' }), '');
model.ingestReflection(['[叙事] 这段时间一直在弄 BLUE-47'], 'private:local');

const reloaded = createSelfModel({ file });
assert.match(reloaded.describe({ query: '项目', key: 'private:local' }), /BLUE-47/);
assert.equal(reloaded.describe({ query: '项目', key: 'group:other' }), '');

fs.rmSync(dir, { recursive: true, force: true });
console.log('self-model.test: assertions passed');
