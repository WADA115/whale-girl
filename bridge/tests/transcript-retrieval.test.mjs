import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTranscriptRetriever } from '../src/runtime/transcript-retrieval.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-transcript-'));
const old = Date.now() - 60 * 60 * 1000;
const recent = Date.now() - 1000;
const lines = [
  { role: 'user', text: '项目代号是 BLUE-47，阈值 73.5%。', at: old },
  { role: 'assistant', text: '记下了。', at: old + 1 },
  { role: 'user', text: '端口用 4567。', at: recent }
];
fs.writeFileSync(path.join(dir, 'private_local.jsonl'), lines.map((x) => JSON.stringify(x)).join('\n') + '\n');

const retriever = createTranscriptRetriever({ dir, embedding: false });
const text = await retriever.search({ key: 'private:local', query: 'BLUE-47 阈值', beforeAt: recent, maxChars: 500 });
assert.match(text, /BLUE-47/);
assert.match(text, /73\.5/);
assert.equal(await retriever.search({ key: 'private:other', query: 'BLUE-47', beforeAt: recent }), '');

fs.rmSync(dir, { recursive: true, force: true });
console.log('transcript-retrieval.test: assertions passed');
