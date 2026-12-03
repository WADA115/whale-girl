import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import net from 'node:net';

export function createChatTts({
  url = 'http://127.0.0.1:9882/tts',
  pythonPath = '',
  scriptPath = '',
  cwd = '',
  outDir = 'state/voice',
  idleMs = 1800000,
  startTimeoutMs = 120000,
  autoStart = true,
  logger = null
} = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  let server = null;
  let starting = null;
  let idleTimer = null;
  let inflight = 0;

  function isUp() {
    return new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port: 9882 });
      const done = (value) => { try { socket.destroy(); } catch { } resolve(value); };
      socket.setTimeout(1200);
      socket.once('connect', () => done(true));
      socket.once('timeout', () => done(false));
      socket.once('error', () => done(false));
    });
  }

  async function startServer() {
    if (await isUp()) return;
    if (starting) return starting;
    starting = (async () => {
      if (!pythonPath || !scriptPath || !fs.existsSync(scriptPath)) throw new Error('chattts server missing');
      server = spawn(pythonPath, [scriptPath], {
        cwd,
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          PYTHONPATH: path.join(path.dirname(scriptPath), 'pylibs'),
          PYTHONIOENCODING: 'utf-8',
          PYTHONUTF8: '1'
        }
      });
      server.unref?.();
      const deadline = Date.now() + startTimeoutMs;
      while (Date.now() < deadline) {
        if (await isUp()) return;
        await new Promise((resolve) => setTimeout(resolve, 1200));
      }
      throw new Error('chattts start timeout');
    })().finally(() => { starting = null; });
    return starting;
  }

  function stopServer() {
    if (!server) return;
    const pid = server.pid;
    server = null;
    try { spawn('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { }
  }

  function touchIdle() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (inflight === 0) stopServer(); }, idleMs);
    idleTimer.unref?.();
  }

  async function speak(text, params = null) {
    if (autoStart) await startServer();
    if (!(await isUp())) throw new Error('chattts unavailable');
    if (idleTimer) clearTimeout(idleTimer);
    inflight += 1;
    try {
      // P0-1：可选合成参数（oral/laugh/break/rmsDb 等）平铺进请求体透传给
      // server.py；缺省 null 时服务端用默认值，与旧行为完全一致
      const body = { text: String(text || '').slice(0, 300) };
      if (params && typeof params === 'object') Object.assign(body, params);
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(120000)
      });
      if (!res.ok) throw new Error(`chattts http ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1000) throw new Error('chattts empty');
      const file = path.join(outDir, `chattts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);
      fs.writeFileSync(file, buf);
      logger?.info('chattts.synthesized', { chars: String(text).length, bytes: buf.length });
      return file;
    } finally {
      inflight = Math.max(0, inflight - 1);
      if (inflight === 0) touchIdle();
    }
  }

  return { speak, health: async () => ({ ok: await isUp(), autoStart, url }), stop: stopServer };
}
