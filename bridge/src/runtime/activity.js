import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { atomicWriteJson, readJson } from './atomic.js';

const SENSITIVE = /(密码|网银|银行|支付|支付宝|微信|邮件|私聊|登录|证件|身份证|password|bank|wallet|secret)/i;
const MAX_RECENT_MINUTES = 60;
const MAX_RECENT_EVENTS = 12;

function cleanTitle(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!text) return '';
  return SENSITIVE.test(text) ? '' : text;
}

export function createActivity({
  file = '',
  script = path.join(import.meta.dirname, 'activity-now.ps1'),
  exe = path.join(import.meta.dirname, 'activity-now.exe'),
  intervalMs = 30_000,
  logger = null
} = {}) {
  let timer = null;
  let busy = false;
  let current = null;
  let recent = [];
  let onChange = null;

  if (file) {
    const saved = readJson(file, null);
    if (saved && typeof saved === 'object') {
      current = saved.current && typeof saved.current === 'object' ? saved.current : null;
      recent = Array.isArray(saved.recent) ? saved.recent : [];
    }
  }

  function prune() {
    const cutoff = Date.now() - MAX_RECENT_MINUTES * 60 * 1000;
    recent = recent.filter((item) => item && Number(item.at) >= cutoff).slice(-MAX_RECENT_EVENTS);
  }

  function persist() {
    if (!file) return;
    try {
      atomicWriteJson(file, { current, recent, at: Date.now() });
    } catch (error) {
      logger?.warn('activity.persist_failed', { error: String(error?.message ?? error) });
    }
  }

  function runProbe() {
    return new Promise((resolve) => {
      // 首选无控制台子系统的预编译 exe（杜绝每 30 秒一次的黑框闪烁与 csc 编译）；
      // 找不到 exe 时回退到 powershell 脚本（windowsHide 隐藏窗口）。
      if (exe && fs.existsSync(exe)) {
        const child = spawn(exe, [], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
        let out = '';
        const timer = setTimeout(() => { try { child.kill(); } catch { } resolve(null); }, 5000);
        child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
        child.on('error', () => { clearTimeout(timer); resolve(null); });
        child.on('close', (code) => {
          clearTimeout(timer);
          resolve(parseProbeOutput(code, out));
        });
        return;
      }
      if (!script || !fs.existsSync(script)) return resolve(null);
      const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      let out = '';
      const timer = setTimeout(() => { try { child.kill(); } catch { } resolve(null); }, 5000);
      child.stdout.on('data', (chunk) => { out += chunk.toString('utf8'); });
      child.on('error', () => { clearTimeout(timer); resolve(null); });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve(parseProbeOutput(code, out));
      });
    });
  }

  function parseProbeOutput(code, out) {
    if (code !== 0) return null;
    try {
      const data = JSON.parse(out.trim());
      if (!data || typeof data !== 'object') return null;
      const title = cleanTitle(data.title);
      const process = String(data.process || '').replace(/[^\w .-]/g, '').slice(0, 60);
      const idleSeconds = Math.max(0, Number(data.idleSeconds) || 0);
      return { title, process, idleSeconds, at: Number(data.at) || Date.now() };
    } catch { return null; }
  }

  function sameActivity(a, b) {
    if (!a || !b) return false;
    return a.title === b.title && a.process === b.process && Math.abs(Number(a.at) - Number(b.at)) < 5 * 60 * 1000;
  }

  async function tick() {
    if (busy) return;
    busy = true;
    try {
      const next = await runProbe();
      if (!next) return;
      if (next.idleSeconds > 60 * 30) next.title = '';
      const previous = current;
      if (!sameActivity(current, next)) {
        recent.push({ title: next.title, process: next.process, at: next.at });
        prune();
      }
      current = next;
      persist();
      if (previous && !sameActivity(previous, next) && onChange) {
        try { onChange(next, previous); } catch (error) {
          logger?.warn('activity.on_change_failed', { error: String(error?.message ?? error) });
        }
      }
    } finally {
      busy = false;
    }
  }

  function describe() {
    if (!current) return '';
    const bits = [];
    const idle = Math.max(0, Math.floor((Date.now() - Number(current.at || Date.now())) / 1000) + Number(current.idleSeconds || 0));
    if (idle >= 60 * 10) return `他已经离开电脑约 ${Math.floor(idle / 60)} 分钟。`;
    if (current.process) bits.push(`前台是 ${current.process}`);
    if (current.title) bits.push(`窗口「${current.title}」`);
    if (idle >= 60) bits.push(`已经 ${Math.floor(idle / 60)} 分钟没动了`);
    const line = bits.length ? `你现在留意到：${bits.join('，')}。` : '';
    const recentApps = [...new Set(recent.slice(-6).map((item) => item.process).filter(Boolean))].slice(0, 3);
    return [line, recentApps.length > 1 ? `最近切过：${recentApps.join('、')}。` : ''].filter(Boolean).join('');
  }

  function start() {
    if (timer) return true;
    tick();
    timer = setInterval(tick, Math.max(15_000, Number(intervalMs) || 30_000));
    timer.unref?.();
    return true;
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function setOnChange(handler) {
    onChange = typeof handler === 'function' ? handler : null;
  }

  return { start, stop, tick, describe, setOnChange, current: () => current, recent: () => recent.slice() };
}
