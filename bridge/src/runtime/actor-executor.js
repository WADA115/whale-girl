import { runBiliAction } from './actor-bili.js';
import { ok, fail } from './actor-result.js';
import { voiceStyle } from './voice-style.js';
import { toSpoken } from './spoken-text.js';
import { getPetEventsHub } from './pet-events.js';
const voiceCooldowns = new Map(); // P0-5：按会话 key 记语音冷却时间戳
export function createToolExecutor({ lookAtGroups, runKnowledge, config, gateway, moments, milestones, current, screen, visionRouter, logger, key, diaryEntries, diary, contacts, permissions, mansui, chattts, tts, rvc, rvcLimiter, runDraw, runSing, bilibili, mind, writeGate, perception = null, asyncVoice = null, runSearchMemory = null, moodEngine = null, media = null }) {
  return async function execute(name, args) {
            logger?.info('tool.call', { key, name });
            if (name === 'bili_look') {
              if (!bilibili) return fail('unavailable');
              try {
                const info = await bilibili.video(String(args?.bvid ?? '').trim());
                let cover = String(info?.cover || '');
                if (cover.startsWith('//')) cover = 'https:' + cover;
                if (!cover) return fail('no_cover');
                const described = await visionRouter.describe({ message: { segments: [{ type: 'image', data: { url: cover } }] } });
                if (!described?.text) return '[cover:unreadable]';
                return `封面：${String(described.text).slice(0, 800)}`;
              } catch (error) {
                logger.warn('bili_look.failed', { key, error: String(error?.message ?? error) });
                return fail('look_failed');
              }
            }
            if (name === 'bili_watch') {
              if (!bilibili) return fail('unavailable');
              try {
                const info = await bilibili.playUrl(String(args?.bvid ?? '').trim());
                if (!info?.url) return fail('no_stream');
                const described = await visionRouter.describeVideo({ url: info.url, duration: info.duration, headers: info.headers });
                if (!described?.text) return '[video:unreadable]';
                return `视频画面（${info.title || ''}）：${String(described.text).slice(0, 1200)}`;
              } catch (error) {
                logger.warn('bili_watch.failed', { key, error: String(error?.message ?? error) });
                return fail('watch_failed');
              }
            }
            if (String(name || '').startsWith('bili_')) {
              return runBiliAction({ name, args, bilibili, mind, logger, key, writeGate });
            }
            if (name === 'look_group_history') return lookAtGroups();
            if (name === 'search_local') return runKnowledge(args);
            if (name === 'search_memories') return runSearchMemory ? runSearchMemory(args) : fail('unavailable');
          if (name === 'confide') {
            const say = String(args?.text ?? '').trim();
            if (!say) return fail('empty_text');
            const owner = String(config.allow?.private?.[0] || '');
            if (!owner) return fail('no_owner');
            await gateway.sendMessage('private', owner, [{ type: 'text', data: { text: say } }]);
            moments?.add?.({ what: say, audience: '私下', key });
            return ok('sent_private');
          }
          if (name === 'remember_milestone') {
            const what = String(args?.what ?? '').trim();
            if (!what) return fail('empty');
            milestones?.add?.({ what, who: String(current.senderName || current.userId || ''), key });
            return ok('saved');
          }
          if (name === 'look_screen') {
            if (!screen?.isEnabled?.()) return fail('disabled');
            try {
              const file = screen.frame ? await screen.frame() : await screen.capture();
              const described = await visionRouter.describe({ message: { segments: [{ type: 'image', data: { file } }] } });
              if (!described?.text) return '[screen:unreadable]';
              const full = String(described.text);
              perception?.add?.({ kind: 'screen', summary: full, full, key });
              return `屏幕：${full.slice(0, 2000)}`;
            } catch (error) {
              logger.warn('screen.failed', { key, error: String(error?.message ?? error) });
              return fail('capture_failed');
            }
          }
          if (name === 'read_diary') {
            const date = String(args?.date ?? '').trim();
            const query = String(args?.query ?? '').trim().toLowerCase();
            let hits = diaryEntries.slice();
            if (date) hits = hits.filter((item) => String(item.date || new Date(Number(item.at) || Date.now()).toLocaleDateString('sv-SE')) === date);
            if (query) hits = hits.filter((item) => String(item.text || '').toLowerCase().includes(query));
            if (!hits.length) return fail('empty');
            return hits.slice(-6).map((item) => {
              const d = item.date || new Date(Number(item.at) || Date.now()).toLocaleDateString('sv-SE');
              return `${d}\n${item.text}`;
            }).join('\n\n');
          }
          if (name === 'write_diary') {
            const text = String(args?.text ?? '').trim();
            if (!text) return fail('empty');
            diary?.add?.({ text });
            return ok('saved');
          }
          if (name === 'note_moment') {
            const what = String(args?.what ?? '').trim();
            if (!what) return fail('empty');
            moments?.add?.({ what, audience: current.kind === 'group' ? '当众' : '私下', key });
            return ok('saved');
          }
          if (name === 'forget_memory') {
            const person = String(args?.person ?? '').trim();
            const text = String(args?.text ?? '').trim();
            const numeric = /^\d+$/.test(person);
            const removed = contacts?.forget?.({ id: numeric ? person : (person ? '' : String(current.userId || '')), name: numeric ? '' : person, text });
            return removed ? ok('forgotten') : fail('not_found');
          }
          if (name === 'ask_owner') {
            const ask = String(args?.text ?? '').trim();
            if (!ask) return fail('empty');
            const owner = String(config.allow?.private?.[0] || '');
            if (!owner) return fail('no_owner');
            await gateway.sendMessage('private', owner, [{ type: 'text', data: { text: ask } }]);
            return ok('sent_private');
          }
          if (name === 'request_permission') {
            const what = String(args?.what ?? '').trim();
            const why = String(args?.why ?? '').trim();
            const ask = String(args?.ask ?? '').trim();
            if (!what) return fail('empty');
            if (!ask) return fail('missing_ask');
            const owner = String(config.allow?.private?.[0] || '');
            if (!permissions || (current.kind !== 'group' && !owner)) return fail('no_owner');
            const ownerKey = owner ? `private:${owner}` : '';
            const keys = current.kind === 'group' ? [key, ownerKey].filter(Boolean) : [key];
            const req = permissions.request({ what, why, key, keys });
            if (!req) return fail('not_recorded');
            try {
              const text = ask;
              if (current.kind === 'group') {
                await gateway.sendMessage('group', current.id, [{ type: 'text', data: { text } }]);
                if (owner) await gateway.sendMessage('private', owner, [{ type: 'text', data: { text } }]);
              } else {
                await gateway.sendMessage('private', owner, [{ type: 'text', data: { text } }]);
              }
            } catch (error) {
              logger.warn('permission.notify_failed', { id: req.id, error: String(error?.message ?? error) });
            }
            return ok('asked');
          }
            if (name === 'speak') {
              let spoken = String(args?.text ?? '').trim();
              if (!spoken) return fail('empty');
              const voicePrivateOnly = chattts ? config.chattts?.privateOnly !== false : config.mansui?.privateOnly !== false;
              if (current.kind === 'group' && voicePrivateOnly) return fail('group_voice_disabled');
              // P0-5 硬门槛（不靠 LLM 自觉）：深夜禁语音 + 语音冷却
              const hour = new Date().getHours();
              const qs = Number(config.voice?.quietStart ?? 0);
              const qe = Number(config.voice?.quietEnd ?? 8);
              const inQuiet = qs < qe ? (hour >= qs && hour < qe) : (hour >= qs || hour < qe);
              if (inQuiet) { logger.info('voice.quiet_hours', { key, hour }); return fail('quiet_hours'); }
              const nowMs = Date.now();
              const cooldownMs = Number(config.voice?.cooldownMs) || 5 * 60 * 1000;
              if (nowMs - (voiceCooldowns.get(key) || 0) < cooldownMs) { logger.info('voice.cooldown', { key }); return fail('voice_cooldown'); }
              voiceCooldowns.set(key, nowMs);
              // P0-1/P0-3：当前情绪 → 合成参数 + 口语文本预处理（任何异常降级原样，不丢语音）
              let params = null;
              let moodSnapshot = null;
              try {
                if (moodEngine) {
                  moodSnapshot = moodEngine.get();
                  // Wave2（voice P1-1）：语境参数叠加——群/私 × 时段 × 对象
                  params = voiceStyle(moodSnapshot, {
                    kind: current.kind,
                    hour: new Date().getHours(),
                    target: current.kind === 'private' ? 'owner' : 'stranger'
                  });
                  // BV2 新引擎的情绪表入口（ChatTTS 服务会忽略这两个字段）
                  params.emotion = moodSnapshot.label;
                  params.intensity = moodSnapshot.intensity;
                }
              } catch (error) {
                logger.warn('voice.style_failed', { key, error: String(error?.message ?? error) });
              }
              spoken = toSpoken(spoken, moodSnapshot);
              if (current.dryRun) { logger.info('voice.would_send', { key, chars: spoken.length, params }); return ok('would_send'); }
              // 语音服务还没热起来（ChatTTS 冷启动 2.5-3 分钟）：不进同步等待，
              // 排队后台补发（带上合成参数快照），模型这轮直接用文字回。
              if (chattts && asyncVoice) {
                try {
                  const health = await chattts.health?.();
                  if (health && health.ok === false) {
                    asyncVoice.queueSpeak(spoken, current, params);
                    return '语音在后台开嗓，好了会自动补发出去。你现在用文字回他。';
                  }
                } catch { /* 继续走同步路径 */ }
              }
              let file;
              if (chattts) {
                try { file = await chattts.speak(spoken, params); }
                catch (error) { logger.warn('voice.chattts_failed', { key, error: String(error?.message ?? error) }); return fail('speak_failed'); }
              } else if (mansui) {
                try { file = await mansui.speak(spoken); }
                catch (error) { logger.warn('voice.mansui_failed', { key, error: String(error?.message ?? error) }); return fail('speak_failed'); }
              }
              else {
                file = await tts.synthesize(spoken);
                if (file && rvc) file = await (rvcLimiter ? rvcLimiter.run(() => rvc.convert(file)) : rvc.convert(file));
              }
              if (!file) return fail('speak_failed');
              await gateway.sendMessage(current.kind, current.id, [{ type: 'record', data: { file } }]);
              // 桌宠事件：这条语音进媒体库，桌面宠物复用同一 URL 播放（不重复合成）。
              try {
                const item = media?.addFile?.({
                  scope: 'her', kind: 'voice', file,
                  mime: String(file).toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav',
                  name: 'voice.wav', origin: 'speak'
                });
                if (item?.url) getPetEventsHub()?.emit?.('voice', { text: spoken, url: item.url });
              } catch (error) {
                logger.warn('voice.pet_event_failed', { key, error: String(error?.message ?? error) });
              }
              logger.info('voice.sent', { key, chars: spoken.length });
              return ok('sent_voice');
            }
            if (name === 'draw_picture') return runDraw(args);
            if (name === 'sing_song') return runSing(args);

  };
}
