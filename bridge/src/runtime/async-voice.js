// 语音异步补发：ChatTTS 冷启动要 2.5-3 分钟，不能让整轮对话干等。
// speak 工具发现语音服务没热起来时，先让模型用文字回；这里后台合成好后：
// - QQ 群/私聊：直接补发一条语音（gateway.sendMessage，不受回合结束影响）
// - 本地（桌宠面板）：进媒体库 + 待取队列（面板每 2.5 秒轮询 /api/local/pending-voices）+ 写本地历史
import { getPetEventsHub } from './pet-events.js';

export function createAsyncVoice({ gateway, chattts, mansui, tts, rvc, rvcLimiter, media, localHistory, logger } = {}) {
  const pendingLocal = [];

  function queueSpeak(text, current = {}, params = null) {
    const spoken = String(text || '').trim().slice(0, 300);
    const kind = String(current.kind || 'private');
    const id = String(current.id || '');
    const isLocal = current.local === true || id === 'local';
    if (!spoken || !id) return false;
    const job = (async () => {
      try {
        let file = null;
        if (chattts) {
          file = await chattts.speak(spoken, params); // P0-1：补发沿用入队时刻的情绪参数快照
        } else if (mansui) {
          file = await mansui.speak(spoken);
        } else if (tts) {
          file = await tts.synthesize(spoken);
          if (file && rvc) file = await (rvcLimiter ? rvcLimiter.run(() => rvc.convert(file)) : rvc.convert(file));
        }
        if (!file) return;
        if (isLocal) {
          const item = media?.addFile?.({ scope: 'her', kind: 'voice', file, mime: 'audio/wav', name: 'voice.wav', origin: 'speak' });
          if (!item?.url) return;
          pendingLocal.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, kind: 'voice', url: item.url, mime: item.mime, at: Date.now() });
          if (pendingLocal.length > 8) pendingLocal.splice(0, pendingLocal.length - 8);
          try { localHistory?.add?.({ role: 'assistant', text: '', segments: [{ kind: 'voice', url: item.url, mime: item.mime }] }); } catch { }
          try { getPetEventsHub()?.emit?.('voice', { text: spoken, url: item.url }); } catch { /* best-effort */ }
          logger?.info('voice.async_local_ready', { chars: spoken.length });
        } else {
          await gateway.sendMessage(kind, id, [{ type: 'record', data: { file } }]);
          // 桌宠事件：语音进媒体库供桌面宠物复用（不重复合成）。
          try {
            const item = media?.addFile?.({
              scope: 'her', kind: 'voice', file,
              mime: String(file).toLowerCase().endsWith('.mp3') ? 'audio/mpeg' : 'audio/wav',
              name: 'voice.wav', origin: 'speak'
            });
            if (item?.url) getPetEventsHub()?.emit?.('voice', { text: spoken, url: item.url });
          } catch (error) {
            logger?.warn('voice.pet_event_failed', { kind, id, error: String(error?.message ?? error) });
          }
          logger?.info('voice.async_sent', { kind, id, chars: spoken.length });
        }
      } catch (error) {
        logger?.warn('voice.async_failed', { kind, id, error: String(error?.message ?? error) });
      }
    })();
    job.catch(() => {});
    logger?.info('voice.async_queued', { kind, id, chars: spoken.length });
    return true;
  }

  function takePendingLocalVoices() {
    return pendingLocal.splice(0, pendingLocal.length);
  }

  return { queueSpeak, takePendingLocalVoices };
}
