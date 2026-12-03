import test from 'node:test';
import assert from 'node:assert/strict';
import { createAsyncVoice } from '../src/runtime/async-voice.js';
import { attachPetEvents } from '../src/runtime/pet-events.js';

function mockHub() {
  const calls = [];
  attachPetEvents({ emit: (kind, data) => { calls.push({ kind, ...data }); } });
  return calls;
}

test('async-voice：本地语音进媒体库并 emit voice 事件', async () => {
  const calls = mockHub();
  const voice = createAsyncVoice({
    chattts: { speak: async () => 'C:\\tmp\\a.wav' },
    media: { addFile: (o) => ({ url: '/media/v1', ...o }) },
    localHistory: { add() {} },
    logger: null
  });
  assert.equal(voice.queueSpeak('抱抱', { kind: 'private', id: 'local' }), true);
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'voice');
  assert.equal(calls[0].url, '/media/v1');
  assert.equal(calls[0].text, '抱抱');
  attachPetEvents(null);
});

test('async-voice：QQ 补发语音也进媒体库并 emit voice 事件', async () => {
  const calls = mockHub();
  let sent = null;
  const voice = createAsyncVoice({
    tts: { synthesize: async () => 'C:\\tmp\\b.mp3' },
    media: { addFile: () => ({ url: '/media/v2' }) },
    gateway: { sendMessage: async (kind, id, segments) => { sent = { kind, id, segments }; } },
    logger: null
  });
  voice.queueSpeak('在呢', { kind: 'private', id: '123456' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.ok(sent, '应发到 QQ');
  assert.equal(sent.segments[0].type, 'record');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].kind, 'voice');
  assert.equal(calls[0].url, '/media/v2');
  assert.equal(calls[0].text, '在呢');
  attachPetEvents(null);
});

test('async-voice：合成失败不 emit、不进媒体库', async () => {
  const calls = mockHub();
  let mediaAdds = 0;
  let sent = false;
  const voice = createAsyncVoice({
    tts: { synthesize: async () => { throw new Error('boom'); } },
    media: { addFile: () => { mediaAdds += 1; return { url: '/media/x' }; } },
    gateway: { sendMessage: async () => { sent = true; } },
    logger: null
  });
  voice.queueSpeak('失败', { kind: 'private', id: '9' });
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(sent, false);
  assert.equal(mediaAdds, 0);
  assert.equal(calls.length, 0);
  attachPetEvents(null);
});
