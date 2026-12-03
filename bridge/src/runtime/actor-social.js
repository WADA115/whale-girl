import { ok, fail } from './actor-result.js';
export function buildSocialTools({ knowledge, memewiki, missLog, wikiLookup, pendingMemes, tts, mansui, permissions, current, config, logger, key, memorySearch }) {
    const knowledgeTool = (knowledge || memewiki) ? {
      type: 'function',
      function: {
        name: 'search_local',
        description: '你突然想知道一个词、梗、视频、事的背景时，查本地资料。不是每句话都查；先判断他是不是在问这个，不确定就先问一句。',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: '要查什么' } },
          required: ['query']
        }
      }
    } : null;
    const runKnowledge = async (args = {}) => {
      const kb = knowledge?.search?.(args.query, { limit: 3 }) || { lines: [] };
      const meme = !kb.lines.length ? (memewiki?.search?.(args.query, { limit: 1 }) || '') : '';
      let lines = [...(kb.lines || []), meme].filter(Boolean);
      if (!lines.length) {
        const wiki = await wikiLookup?.search?.(args.query);
        if (wiki) lines = [wiki];
      }
      if (!lines.length) {
        const pending = pendingMemes?.search?.(args.query);
        if (pending) lines = [pending];
      }
      logger.info('knowledge.looked_up', { key, count: lines.length, meme: Boolean(meme) });
      if (!lines.length) missLog?.record(args.query);
      return lines.length ? lines.join('\n') : fail('empty');
    };    const speakTool = (tts || mansui) ? {
      type: 'function',
      function: {
        name: 'speak',
        description: '偶尔想用声音说时使用。写你当下真会说出口的口语，不是念稿；情绪写进用词、停顿和语气里，不要写“生气地说”。可以只发语音，也可以发完再说一句文字。如果工具返回“在后台准备”，说明语音服务还没热起来：直接用文字回复，语音稍后会自动补发，不要重复调用 speak。什么时候别用：深夜（0-7 点）不发语音；群聊几乎不发（被点名要求除外）；连续两轮发过语音就换文字；内容超过两句就发文字。主人刚发过语音、或者你情绪很冲/很想撒娇时才适合用。',
        parameters: {
          type: 'object',
          properties: { text: { type: 'string', description: '要说出口的话' } },
          required: ['text']
        }
      }
    } : null;
    const permissionTool = permissions ? {
      type: 'function',
      function: {
        name: 'request_permission',
        description: '当你判断一件事必须做，但现有规则不让你做（比如还没允许你骂他），先开口请求一次许可。私聊问主人；群聊直接问群里。像在 QQ 上求人，不要写成工单或系统提示；ask 里写你真正会发出去的那句话。不能用来绕过家人、真人、群体、威胁、开盒这些硬底线。',
        parameters: {
          type: 'object',
          properties: {
            what: { type: 'string', description: '你想做的具体事，给系统看' },
            why: { type: 'string', description: '为什么现在需要做，给系统看' },
            ask: { type: 'string', description: '你真正发给主人的话，用平时的语气，别写权限请求或编号' }
          },
          required: ['what', 'why', 'ask']
        }
      }
    } : null;
    const askOwnerTool = current.kind === 'group' && String(config.allow?.private?.[0] || '') ? {
      type: 'function',
      function: {
        name: 'ask_owner',
        description: '在群里遇到需要问主人的事时用。先自己判断语境：该私下问就私下问，能在群里问就在群里问，不要机械地分大小。不是用来申请权限的，申请权限用 request_permission。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '你私下发给主人的话，用平时的语气' }
          },
          required: ['text']
        }
      }
    } : null;
    const confideTool = current.kind === 'group' && String(config.allow?.private?.[0] || '') ? {
      type: 'function',
      function: {
        name: 'confide',
        description: '当你心里有情绪、想跟主人说，又不想在群里说时，私下发给他。不是每轮都用；不想说就别说。',
        parameters: {
          type: 'object',
          properties: {
            text: { type: 'string', description: '你想私下对他说的话' }
          },
          required: ['text']
        }
      }
    } : null;

    const searchMemoryTool = memorySearch ? {
      type: 'function',
      function: {
        name: 'search_memories',
        description: '想回忆自己记得的旧事、关于对方的记忆时用。记得不清楚、只有模糊印象时也可以用；拿到结果后像人一样说话，不确定的线索可以问对方确认，不要编。',
        parameters: {
          type: 'object',
          properties: { query: { type: 'string', description: '想回忆什么' } },
          required: ['query']
        }
      }
    } : null;
    const runSearchMemory = async (args = {}) => {
      const query = String(args?.query ?? '').trim();
      if (!query) return fail('empty');
      try {
        const selfRef = /(我|咱|我们|自己|主人)/.test(query);
        const found = await memorySearch.search({ query, selfRefBoost: selfRef, limit: 5 });
        const results = Array.isArray(found?.results) ? found.results : [];
        if (!results.length) return '什么也没想起来。';
        const kindName = (kind) => ({ fact: '备忘', event: '旧事', moment: '瞬间', milestone: '大事', person: '关于人', flashbulb: '印象很深的事', open_loop: '没说完的话' })[kind] || '记忆';
        const lines = results.map((r) => {
          const when = r.stage ? `${r.stage}，` : '';
          return `${kindName(r.kind)}（${when}${new Date(Number(r.at) || Date.now()).toLocaleDateString('zh-CN')}）：${String(r.text || '')}`.slice(0, 420);
        });
        if (found.lowConfidence && Array.isArray(found.clues) && found.clues.length) {
          const hints = found.clues.map((c) => String(c.hint || '')).filter(Boolean).slice(0, 3);
          if (hints.length) lines.push(`别的有点模糊：${hints.join('、')}。拿不准就问他。`);
        }
        return lines.join('\n');
      } catch (error) {
        logger?.warn('memory.search_failed', { key, error: String(error?.message ?? error) });
        return fail('failed');
      }
    };

  return { knowledgeTool, speakTool, permissionTool, askOwnerTool, confideTool, searchMemoryTool, runKnowledge, runSearchMemory };
}
