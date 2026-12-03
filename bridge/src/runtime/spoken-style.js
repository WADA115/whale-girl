/**
 * Decide how much room a reply gets.
 *
 * Most chat turns should be one short reaction. Serious/emotional/decision
 * turns get one extra sentence, never an essay.
 */
export function estimateVerbosity({ text = '', kind = 'private', selfRelevant = false } = {}) {
  const source = String(text ?? '').trim();
  if (!source) return { level: 'brief', maxChars: 42, maxSentences: 2 };

  if (kind === 'group') return { level: 'brief', maxChars: 36, maxSentences: 1 };

  const serious = /(难受|难过|害怕|焦虑|委屈|受伤|生气|吵架|分手|喜欢|爱|对不起|抱歉|生病|医院|家人|父母|工作|考试|项目|决定|该不该|要不要|怎么办|怎么选|未来|钱|重要|撑不住|累死|不想活)/.test(source);
  const directQuestion = /[？?]|(?:吗|么|呢|怎么|为什么|哪|谁|多少|能不能|可不可以)/.test(source);
  const correction = /(你错了|不对|记错|你刚才说|没回|忘了|骗我)/.test(source);
  const longUser = source.length >= 80;

  if (serious || selfRelevant || correction || (longUser && directQuestion)) {
    return { level: 'extra', maxChars: 96, maxSentences: 3 };
  }
  return { level: 'brief', maxChars: 48, maxSentences: 2 };
}

export function verbosityHint(verbosity) {
  if (verbosity?.level === 'extra') {
    return [
      '这次可以多一句，最多三句。',
      '先说你的反应，再补一句具体的；不要解释原因，不要总结，不要写建议清单。'
    ].join('');
  }
  return [
    '这次短一点，一两句就停。',
    '至少给一个真实反应，不要只回“行/嗯/好”这种单字。'
  ].join('');
}
