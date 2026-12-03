// 态度层：每会话的关系瞬时态（嘴硬/气消），替代 actor-turn.js 的内存 attitudeByKey。
// 持久化到 state/persona/attitude.json；零运行时依赖；
// 写盘失败降级为内存态继续工作，任何异常不向外抛。
import { atomicWriteJson, readJson } from '../runtime/atomic.js';

// 与 actor-turn.js 的 updateAttitude 同一份正则：只算定向冲她的 jab，
// “我有点烦/这功能有点烦”不算。
// P2 扩词：在原有词表上加 跟你没关系/关你什么事/要你管/多管闲事/随便你/你谁啊/行了吧；
// 大小写无关（/i），中文词表不受影响但保持与调用方口径一致。
const JAB_RE = /(你(?:有点|好|真)?烦|你烦不烦|别烦我|你滚|滚(?!动)|傻逼|闭嘴|别说了|不想理你|跟你没关系|关你什么事|要你管|多管闲事|随便你|你谁啊|行了吧)/i;
// P2 分级：命中重词 → tier 'heavy'，其余 jab → 'light'。重词表：滚/闭嘴/烦/没用/傻/你谁啊。
// 滚 沿用 JAB_RE 的 (?!动) 防止“滚动”误伤。
const HEAVY_RE = /(滚(?!动)|闭嘴|烦|没用|傻|你谁啊)/i;
const APOLOGY_RE = /(对不起|抱歉|我错了)/;

// P2 分级文案：heavy 走冷处理方向（被重话砸了一下，先不热脸贴冷屁股）；
// light 走傲娇三段式方向（被顶了一句，想反呛但其实是有点在意）。都保持短句。
const JAB_NOTES = {
  heavy: '被重话砸了一下，先不热脸贴冷屁股',
  light: '被顶了一句，想反呛但其实是有点在意'
};

// 纯函数：只判文本，不碰任何状态。语义与 actor-turn.js 的 updateAttitude 对齐：
// jab 优先于 apology；接线方拿到 apology 后仍需自行判断是否已有未过期的态度。
// P0-1：note 带因果（被动式“被…砸/被顶”隐含他），与 mood.js 的 lastReason 同一套因果叙事。
// P2：jab 结果带 tier（'heavy'/'light'）；apology 等其他 kind 不带 tier 字段（保持旧形态）。
export function detectAttitude(text) {
  const value = String(text ?? '');
  if (JAB_RE.test(value)) {
    const tier = HEAVY_RE.test(value) ? 'heavy' : 'light';
    return { kind: 'jab', tier, untilMs: 2 * 60e3, note: JAB_NOTES[tier] };
  }
  if (APOLOGY_RE.test(value)) {
    return { kind: 'apology', untilMs: 25e3, note: '他道歉了，气消了一点，但还没完全过去' };
  }
  return null;
}

export function createAttitudeStore({ file = 'state/persona/attitude.json', logger = null } = {}) {
  // 载入持久化状态；只保留结构合法的条目（{ until: 数字, note: 字符串 }）。
  const map = {};
  const loaded = readJson(file, null);
  if (loaded && typeof loaded === 'object' && !Array.isArray(loaded)) {
    for (const [key, entry] of Object.entries(loaded)) {
      const until = Number(entry?.until);
      if (entry && typeof entry === 'object'
        && Number.isFinite(until) && typeof entry.note === 'string') {
        map[String(key)] = { until, note: entry.note };
      }
    }
  }

  const save = () => {
    try {
      // atomicWriteJson 内部会 mkdirSync({ recursive: true })
      atomicWriteJson(file, map, { space: 2 });
    } catch (error) {
      // 写盘失败降级为内存态继续工作，绝不外抛
      try {
        logger?.warn?.('persona_attitude.save_failed', { error: String(error?.message ?? error) });
      } catch { /* 日志失败不影响工作 */ }
    }
  };

  save(); // 启动即落盘，保证 state/persona/attitude.json 存在（失败也继续内存态）

  const store = {
    set(key, { until, note } = {}) {
      const at = Number(until);
      map[String(key)] = { until: Number.isFinite(at) ? at : Date.now(), note: String(note ?? '') };
      save();
      return store;
    },
    // 过期自动删并返回 null。
    get(key, now = Date.now()) {
      const entry = map[String(key)];
      if (!entry) return null;
      if (entry.until <= Number(now)) {
        delete map[String(key)];
        save();
        return null;
      }
      return { until: entry.until, note: entry.note };
    },
    clear(key) {
      if (Object.prototype.hasOwnProperty.call(map, String(key))) {
        delete map[String(key)];
        save();
      }
      return store;
    },
    // 深拷贝快照，剔除已过期项（顺带从文件里清掉）。
    snapshot() {
      const now = Date.now();
      const out = {};
      let pruned = false;
      for (const [key, entry] of Object.entries(map)) {
        if (entry.until <= now) {
          delete map[key];
          pruned = true;
        } else {
          out[key] = { until: entry.until, note: entry.note };
        }
      }
      if (pruned) save();
      return out;
    }
  };
  return store;
}
