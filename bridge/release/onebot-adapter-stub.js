import { EventEmitter } from 'node:events';

/**
 * Release stub. QQ/OneBot is intentionally removed from the packaged program.
 *
 * To connect your own protocol, implement the same methods and events:
 *   start(), close(), normalize(payload), isSelf(message),
 *   sendText(kind, id, text), sendMessage(kind, id, segments),
 *   getGroupHistory({groupId,count}), getMessage(id),
 *   getQzoneFeeds(), sendQzoneMsg(), selfId property,
 * and emit:
 *   'message' (raw payload), 'ready' (login), 'status' ({connected}),
 *   'sent' ({kind,id,segments,...}).
 *
 * The local HTTP API (/api/local/chat) still works without any gateway.
 */
export class OneBotGateway extends EventEmitter {
  constructor({ httpUrl = '', wsUrl = '', logger = null } = {}) {
    super();
    this.httpUrl = httpUrl;
    this.wsUrl = wsUrl;
    this.selfId = '';
    this.log = logger;
    this.connected = false;
  }

  start() {
    this.emit('status', { connected: false, reason: 'qq-adapter-not-installed' });
    this.log?.info?.('gateway.adapter_missing');
  }

  close() {
    this.connected = false;
  }

  normalize() {
    return null;
  }

  isSelf() {
    return false;
  }

  async call() {
    throw new Error('QQ adapter not installed; implement src/gateway/onebot.js');
  }

  async getLoginInfo() {
    return null;
  }

  async getMessage() {
    return null;
  }

  async getGroupHistory() {
    return { groupName: '', lines: [] };
  }

  async sendText() {
    return { ok: false, error: 'qq-adapter-not-installed' };
  }

  async sendMessage() {
    return { ok: false, error: 'qq-adapter-not-installed' };
  }

  async getQzoneFeeds() {
    return { feeds: [] };
  }

  async sendQzoneMsg() {
    return { ok: false, error: 'qq-adapter-not-installed' };
  }

  endLocalTurn() { }
}
