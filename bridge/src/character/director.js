export function createDirector({ sceneStore, privateOnly = true, groupTrigger = 'mention', aliases = [], groupChime = null, groupMode = null, groupPolicy = {}, logger = null } = {}) {
  let chimeState = { at: 0, count: 0 };
  // 档位：groupMode 显式优先；兼容旧 groupChime 开关（enabled=true → 气氛组档，enabled=false → 旁观）。
  function modeOf() {
    if (groupMode === 'observer' || groupMode === 'assistant' || groupMode === 'mood') return groupMode;
    if (groupChime && groupChime.enabled === true) return 'mood';
    return 'observer';
  }
  function mentioned(message) {
    if ((message.at || []).includes(String(message.selfId || ''))) return true;
    const text = String(message.text || '');
    if (aliases.some((alias) => alias && text.includes(alias))) return true;
    // 回复引用她的话（reply 指向她发过的消息）也算「对她说」，避免 multi-party hangover。
    const quoted = message.quoted;
    if (quoted) {
      if (String(quoted.userId || '') === String(message.selfId || '')) return true;
      const qname = String(quoted.senderName || '');
      if (aliases.some((alias) => alias && qname.includes(alias))) return true;
    }
    return false;
  }

  // 群聊社交钩子：没被点名时，只接这三类话茬（其余一律沉默）。
  function chimeHook(message) {
    const text = String(message.text || '');
    if (!text || text.length < 3 || text.length > 80) return null;
    // 1) 群里在议论她（第三人称：你家鱼/那个机器人/她会不会…）
    if (/(你(家|的|那|那个).{0,2}(鱼|鲸|ai|AI|机器人|桌宠|宠物).{0,4}(在|会|呢|吗|咋|怎么)|问她|找鱼|(鱼鱼|鲸鱼娘|小鲸鱼|大肥鱼)(怎么|还会|在吗|呢)|那鱼)/.test(text)) return 'name-talk';
    // 2) 公开求助/请教（有人知道/谁懂/求推荐…），她能接一句
    if (/(有人|谁|哪位|群友|大佬|家人们).{0,6}(知道|会|懂|推荐|玩过|用过|听过)/.test(text) && /[？?吗呢]/.test(text)) return 'help-q';
    // 3) 明显情绪梗（笑死/哈哈/离谱/绷不住），跟一个短反应
    if (/(笑死|哈哈哈哈{2,}|绷不住|离谱|太抽象|卧槽|6{2,})/.test(text)) return 'react';
    return null;
  }

  function observe(message) {
    if (!message?.key) return { respond: false, reason: 'bad-message' };
    if (privateOnly && message.kind !== 'private') {
      logger?.debug?.('director.group_frozen', { key: message.key });
      return { respond: false, reason: 'group-frozen' };
    }
    if (message.kind === 'private') {
      const scene = sceneStore.update(message.key, {
        where: '私聊',
        present: ['对方'],
        mood: '平静',
        intent: '回应最后一句'
      });
      sceneStore.pushTurn(message.key, 'user', message.text || '[非文字消息]');
      return { respond: true, reason: 'private', scene: sceneStore.get(message.key) };
    }
    if (message.kind === 'group') {
      if (groupTrigger === 'mention' && !mentioned(message)) {
        // 群聊 v2：没被点名 → 档位 + 钩子预筛 + 窗口限额 → 交给小模型判定层。
        const mode = modeOf();
        const hook = chimeHook(message);
        // 克制记录：本可插嘴（钩子命中）却因档位/限额被压下时，记一条 restrained 供复盘。
        const restrained = (hookKey, reason) => logger?.info?.('group.restrained', { key: message.key, hook: hookKey, reason });
        if (mode === 'observer' || !hook) {
          if (hook) restrained(hook, `mode-${mode}`);
          return { respond: false, reason: 'group-not-mentioned' };
        }
        if (mode === 'assistant' && hook === 'react') {
          restrained(hook, `mode-${mode}`);
          return { respond: false, reason: 'group-not-mentioned' };
        }
        const now = Date.now();
        const windowMs = Number(groupPolicy?.windowMs || 30 * 60 * 1000);
        if (chimeState.at && now - chimeState.at > windowMs) chimeState = { at: now, count: 0 };
        if (chimeState.count >= Number(groupPolicy?.maxPerWindow || 2)) {
          restrained(hook, 'chime-limit');
          return { respond: false, reason: 'group-chime-limit' };
        }
        chimeState = { at: chimeState.at || now, count: chimeState.count + 1 };
        logger?.info?.('director.group_chime', { key: message.key, hook, mode });
        const scene = sceneStore.update(message.key, {
          where: '群聊',
          present: [message.senderName || '群友'],
          intent: '没点你名，你插一句也行；接不上就 [silent]，别刷屏'
        });
        sceneStore.pushTurn(message.key, 'user', message.text || '[非文字消息]');
        return { respond: 'judge', reason: `group-chime:${hook}`, hook, scene: sceneStore.get(message.key) };
      }
      const scene = sceneStore.update(message.key, {
        where: '群聊',
        present: [message.senderName || '群友'],
        intent: '接一句，别刷屏'
      });
      sceneStore.pushTurn(message.key, 'user', message.text || '[非文字消息]');
      return { respond: true, reason: 'group', scene: sceneStore.get(message.key) };
    }
    return { respond: false, reason: 'not-private' };
  }

  function recordReply(key, text) {
    sceneStore.pushTurn(key, 'assistant', text);
    sceneStore.update(key, { recent: String(text ?? '').slice(0, 120) });
  }

  function sceneCard(key) {
    const scene = sceneStore.get(key);
    const present = (scene.present ?? []).join('、') || '对方';
    const loops = (scene.openLoops ?? []).join('；') || '无';
    return [
      `地点：${scene.where}`,
      `在场：${present}`,
      `刚才：${scene.recent || '刚开始聊'}`,
      `心情：${scene.mood}`,
      `未完成：${loops}`,
      `意图：${scene.intent}`
    ].join('\n');
  }

  return { observe, recordReply, sceneCard };
}
