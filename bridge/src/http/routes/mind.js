export function handleMindRoutes({ ctx, req, res, json, readBody }) {
  if (req.url === '/api/slang' && req.method === 'GET') {
    return json(res, 200, { list: (ctx.slang || []).slice(-100) });
  }  if (req.url === '/api/mind' && req.method === 'GET') {
    if (!ctx.mind) return json(res, 409, { error: 'mind disabled' });
    return json(res, 200, ctx.mind.read());
  }
  if (req.url === '/api/video/comment' && req.method === 'POST') {
    if (!ctx.videoComment) return json(res, 409, { error: 'video disabled' });
    readBody(req).then(async (body) => {
      const text = await ctx.videoComment(String(body?.face || '看着屏幕'));
      return json(res, 200, { ok: true, text });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/presence/face' && req.method === 'POST') {
    if (!ctx.mind) return json(res, 409, { error: 'mind disabled' });
    readBody(req).then((body) => {
      ctx.mind.noteFace(String(body?.text || ''));
      return json(res, 200, { ok: true });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/self-model' && req.method === 'GET') {
    if (!ctx.selfModel) return json(res, 409, { error: 'self model disabled' });
    return json(res, 200, {
      ok: true,
      ...ctx.selfModel.snapshot(),
      hotConcerns: ctx.selfModel.hotConcerns?.({ limit: 5 }) || [],
      chapters: ctx.selfModel.chapters?.() || [],
      versions: ctx.selfModel.versions?.() || []
    });
  }
  if (req.url === '/api/self-model/concern' && req.method === 'POST') {
    if (!ctx.selfModel) return json(res, 409, { error: 'self model disabled' });
    readBody(req).then((body) => {
      const action = String(body?.action || '');
      if (action === 'raise') return json(res, 200, { ok: ctx.selfModel.markConcernRaised(String(body?.id || body?.text || '')) });
      if (action === 'resolve') return json(res, 200, { ok: ctx.selfModel.resolveConcern(String(body?.id || body?.text || '')) });
      if (action === 'addressed') return json(res, 200, { ok: true, changed: ctx.selfModel.noteConcernAddressed({ query: String(body?.query || ''), key: String(body?.key || '') }) });
      return json(res, 400, { error: 'unknown action' });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/self-model/revert' && req.method === 'POST') {
    if (!ctx.selfModel) return json(res, 409, { error: 'self model disabled' });
    readBody(req).then((body) => {
      const ok = ctx.selfModel.revert(String(body?.id || ''));
      return json(res, ok ? 200 : 404, { ok });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/self-model/ingest' && req.method === 'POST') {
    if (!ctx.selfModel) return json(res, 409, { error: 'self model disabled' });
    readBody(req).then((body) => {
      const lines = Array.isArray(body?.lines) ? body.lines : String(body?.text || '').split(/\n+/);
      const changed = ctx.selfModel.ingestReflection(lines, String(body?.key || ''));
      return json(res, 200, { ok: true, changed });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/metacognition' && req.method === 'GET') {
    if (!ctx.metacognition) return json(res, 409, { error: 'metacognition disabled' });
    const snap = ctx.metacognition.snapshot();
    return json(res, 200, {
      ok: true,
      describe: ctx.metacognition.describe(),
      selfView: snap.selfView || '',
      aboutOwner: snap.aboutOwner || '',
      notes: (snap.notes || []).slice(-20),
      corrections: (snap.corrections || []).slice(-10),
      uncertainties: (snap.uncertainties || []).slice(-10),
      reflections: (snap.reflections || []).slice(-6),
      versions: (ctx.metacognition.versions?.() || []).slice(-20)
    });
  }
  if (req.url === '/api/metacognition/reflect' && req.method === 'POST') {
    if (!ctx.reflectNow) return json(res, 409, { error: 'reflection unavailable' });
    Promise.resolve(ctx.reflectNow())
      .then((lines) => json(res, 200, { ok: true, lines: lines || [] }))
      .catch((error) => json(res, 502, { error: String(error?.message ?? error) }));
    return true;
  }
  if (req.url === '/api/metacognition/revert' && req.method === 'POST') {
    if (!ctx.metacognition) return json(res, 409, { error: 'metacognition disabled' });
    readBody(req).then((body) => {
      const ok = ctx.metacognition.revert(String(body?.id || ''));
      return json(res, ok ? 200 : 404, { ok });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/mind/daydream' && req.method === 'POST') {
    if (!ctx.daydream) return json(res, 409, { error: 'mind disabled' });
    ctx.daydream.run()
      .then((result) => json(res, 200, result))
      .catch((error) => json(res, 502, { error: String(error?.message ?? error) }));
    return true;
  }
  if (req.url === '/api/mind/section' && req.method === 'POST') {
    if (!ctx.mind) return json(res, 409, { error: 'mind disabled' });
    readBody(req).then((body) => {
      const section = String(body?.section || '');
      const result = ctx.mind.writeSection(section, String(body?.text ?? ''));
      return json(res, 200, { ok: true, mind: result });
    }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
  }
  if (req.url === '/api/story/list' && req.method === 'GET') {
    if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
    return json(res, 200, {
      chats: ctx.storyStore.listChats(),
      items: ctx.storyStore.listChatsDetailed?.() || []
    });
  }
  if (req.url === '/api/autonomy/status' && req.method === 'GET') {
    if (!ctx.autonomy) return json(res, 409, { error: 'autonomy disabled' });
    return json(res, 200, ctx.autonomy.status());
  }
  if (req.url.startsWith('/api/story/people') && req.method === 'GET') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      const key = new URL(req.url, 'http://127.0.0.1').searchParams.get('key') || '';
      if (!key) return json(res, 400, { error: 'key required' });
      return json(res, 200, { people: ctx.storyStore.listPeople(key) });
    }
    if (req.url.startsWith('/api/story/person') && req.method === 'GET') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      const params = new URL(req.url, 'http://127.0.0.1').searchParams;
      const key = params.get('key') || '';
      const person = params.get('person') || '';
      if (!key || !person) return json(res, 400, { error: 'key and person required' });
      return json(res, 200, ctx.storyStore.readPerson(key, person, ctx.character?.card ?? null));
    }
    if (req.url === '/api/story/person' && req.method === 'POST') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      readBody(req).then(async (body) => {
        const key = String(body?.key || '');
        const person = String(body?.person || '');
        if (!key || !person) return json(res, 400, { error: 'key and person required' });
        const result = await ctx.storyStore.writePerson(key, person, {
          head: body?.head,
          middle: body?.middle,
          tail: body?.tail
        }, ctx.character?.card ?? null);
        return json(res, 200, { ok: true, person: result });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/story/person/forget' && req.method === 'POST') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      readBody(req).then(async (body) => {
        const key = String(body?.key || '');
        const person = String(body?.person || '');
        if (!key || !person) return json(res, 400, { error: 'key and person required' });
        await ctx.storyStore.forgetPerson(key, person);
        return json(res, 200, { ok: true });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }    if (req.url.startsWith('/api/story') && req.method === 'GET') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      const key = new URL(req.url, 'http://127.0.0.1').searchParams.get('key') || '';
      if (!key) return json(res, 400, { error: 'key required' });
      return json(res, 200, ctx.storyStore.read(key, ctx.character?.card ?? null));
    }
    if (req.url === '/api/story/section' && req.method === 'POST') {
      if (!ctx.storyStore) return json(res, 409, { error: 'story disabled' });
      readBody(req).then(async (body) => {
        const section = String(body.section ?? '');
        if (!['self', 'relationship', 'now'].includes(section)) return json(res, 400, { error: 'invalid section' });
        await ctx.storyStore.writeSection(String(body.key ?? ''), section, String(body.text ?? ''), ctx.character?.card ?? null);
        return json(res, 200, { ok: true });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/autonomy/tick' && req.method === 'POST') {
      readBody(req).then((body) => ctx.autonomy.tick({ force: body?.force === true }))
        .then((fresh) => json(res, 200, { ok: true, count: fresh.length }))
        .catch((error) => json(res, 502, { error: String(error?.message ?? error) }));
    return true;
    }
    if (req.url === '/api/tasks/clear' && req.method === 'POST') {
      ctx.tasks.clear();
      json(res, 200, { ok: true });
    return true;
    }
    if (req.url === '/api/tasks/run' && req.method === 'POST') {
      readBody(req).then(async (body) => {
        const id = String(body?.id || '');
        const result = id
          ? await ctx.taskExecutor.execute(ctx.tasks.get(id))
          : await ctx.taskExecutor.runPending({ limit: Number(body?.limit) || 3 });
        return json(res, 200, { ok: true, result });
      }).catch((error) => json(res, 502, { error: String(error?.message ?? error) }));
    return true;
    }
    if (req.url === '/api/tasks/done' && req.method === 'POST') {
      readBody(req).then((body) => {
        const task = ctx.tasks.update(String(body?.id || ''), 'done');
        if (!task) return json(res, 404, { error: 'task not found' });
        return json(res, 200, { ok: true, task });
      }).catch(() => json(res, 400, { error: 'invalid json' }));
    return true;
    }
    if (req.url === '/api/scenes/clear' && req.method === 'POST') {
      ctx.character?.scenes?.clear();
      json(res, 200, { ok: true });
    return true;
    }
  
  return false;
}
