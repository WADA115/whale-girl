const DEFAULT_LIMITS = {
  maxInputChars: 24000,
  maxToolResultChars: 4000,
  maxTotalToolResultChars: 8000
};

export function estimateTokens(text) {
  const value = String(text ?? '');
  let tokens = 0;
  for (const char of value) {
    tokens += /[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(char) ? 1 : 0.25;
  }
  return Math.ceil(tokens);
}

export function clipText(text, limit) {
  const value = String(text ?? '');
  const max = Math.max(1, Number(limit) || 1);
  if (value.length <= max) return value;
  return `${value.slice(0, Math.max(1, max - 32)).trimEnd()}\n…[已截断 ${value.length - max} 字]`;
}

function messageChars(message) {
  return String(message?.content ?? '').length;
}

/**
 * Keep a tool-calling conversation inside a bounded input budget.
 *
 * - Every tool result has its own cap.
 * - All tool results share a total cap; oldest results are compressed first.
 * - The current user message and the latest tool results are never removed.
 */
export function prepareToolMessages(messages, { limits = DEFAULT_LIMITS, toolsChars = 0, logger = null } = {}) {
  const caps = { ...DEFAULT_LIMITS, ...limits };
  const before = messages.reduce((n, message) => n + messageChars(message), 0);
  let changed = false;

  for (const message of messages) {
    if (message.role !== 'tool') continue;
    const content = String(message.content ?? '');
    if (content.length > caps.maxToolResultChars) {
      message.content = clipText(content, caps.maxToolResultChars);
      changed = true;
    }
  }

  const toolMessages = messages.filter((message) => message.role === 'tool');
  const totalTools = () => toolMessages.reduce((n, message) => n + messageChars(message), 0);
  let total = totalTools();
  if (total > caps.maxTotalToolResultChars) {
    for (const message of toolMessages) {
      const content = String(message.content ?? '');
      const next = clipText(content, Math.min(600, caps.maxToolResultChars));
      if (next.length < content.length) {
        message.content = next;
        changed = true;
      }
      total = totalTools();
      if (total <= caps.maxTotalToolResultChars) break;
    }
  }

  const fixed = messages
    .filter((message) => message.role !== 'tool')
    .reduce((n, message) => n + messageChars(message), 0) + Math.max(0, Number(toolsChars) || 0);
  const availableForTools = Math.max(0, caps.maxInputChars - fixed);
  if (totalTools() > availableForTools) {
    for (const message of toolMessages) {
      const content = String(message.content ?? '');
      const next = clipText(content, Math.min(200, caps.maxToolResultChars));
      if (next.length < content.length) {
        message.content = next;
        changed = true;
      }
      if (totalTools() <= availableForTools) break;
    }
  }

  const after = messages.reduce((n, message) => n + messageChars(message), 0);
  if (changed) {
    logger?.info('router.context_trim', {
      before,
      after,
      toolMessages: toolMessages.length,
      inputLimit: caps.maxInputChars,
      toolLimit: caps.maxToolResultChars,
      totalToolLimit: caps.maxTotalToolResultChars
    });
  }
  return { messages, before, after, changed, estimatedTokens: estimateTokens(messages.map((message) => message.content ?? '').join('\n')) };
}

export { DEFAULT_LIMITS };
