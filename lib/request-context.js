const { AsyncLocalStorage } = require('node:async_hooks');
const { randomUUID } = require('node:crypto');
const requests = new AsyncLocalStorage();

function cancelled() {
  return Object.assign(new Error('A solicitação foi cancelada.'), { statusCode: 499, code: 'REQUEST_CANCELLED' });
}
function requestSignal(timeout) {
  const signal = requests.getStore()?.signal;
  const deadline = AbortSignal.timeout(timeout);
  if (!signal) return deadline;
  if (typeof AbortSignal.any === 'function') return AbortSignal.any([signal, deadline]);
  const controller = new AbortController();
  const abort = source => controller.abort(source.reason);
  for (const source of [signal, deadline]) {
    if (source.aborted) { abort(source); break; }
    source.addEventListener('abort', () => abort(source), { once: true, signal: controller.signal });
  }
  return controller.signal;
}
function assertActive() { requests.getStore()?.signal.throwIfAborted(); }
function currentSignal() { return requests.getStore()?.signal; }
function markCategory(category) {
  const context = requests.getStore();
  // Only application-owned codes, never messages, request data or provider bodies.
  if (context && typeof category === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(category)) {
    if (category === 'AI_UNAVAILABLE' && context.category.startsWith('PROVIDER_')) return;
    context.category = category;
  }
}

function withRequest(handler, route) {
  return async function tracked(req, res) {
    const controller = new AbortController();
    const started = Date.now();
    const context = { signal: controller.signal, requestId: randomUUID(), route, category: 'OK' };
    const listeners = [];
    const listen = (target, event, callback) => {
      if (typeof target?.on !== 'function') return;
      target.on(event, callback);
      listeners.push(() => target.removeListener(event, callback));
    };
    const abort = () => { markCategory('REQUEST_CANCELLED'); controller.abort(cancelled()); };
    listen(req, 'aborted', abort);
    listen(req, 'close', () => { if (req.aborted || req.complete === false) abort(); });
    listen(res, 'close', () => { if (!res.writableEnded) abort(); });
    if (req.signal) {
      if (req.signal.aborted) abort();
      else {
        req.signal.addEventListener('abort', abort, { once: true });
        listeners.push(() => req.signal.removeEventListener('abort', abort));
      }
    }
    if (req.aborted || res.destroyed || res.writableEnded) abort();
    if (!res.destroyed && !res.writableEnded) {
      res.setHeader?.('X-Request-ID', context.requestId);
      res.setHeader?.('Cache-Control', 'private, no-store');
    }
    // Observe result codes without inspecting or retaining response content.
    const originalJson = res.json;
    const originalStatus = res.status;
    let recordedStatus;
    if (typeof originalStatus === 'function') res.status = function (status) {
      recordedStatus = status;
      return originalStatus.call(this, status);
    };
    if (typeof originalJson === 'function') res.json = function (body) {
      markCategory(body?.error || body?.codigo);
      return originalJson.call(this, body);
    };
    return requests.run(context, async () => {
      try {
        if (controller.signal.aborted) return;
        return await handler(req, res);
      } catch (error) {
        if (controller.signal.aborted) return;
        markCategory('INTERNAL_ERROR');
        throw error;
      } finally {
        listeners.forEach(remove => remove());
        if (typeof originalJson === 'function') res.json = originalJson;
        if (typeof originalStatus === 'function') res.status = originalStatus;
        if (controller.signal.aborted) context.category = 'REQUEST_CANCELLED';
        const status = controller.signal.aborted ? 499 : Number(recordedStatus || res.statusCode || res.code || 200);
        console.info(JSON.stringify({ event: 'financeiro_api', requestId: context.requestId, route, durationMs: Math.max(0, Date.now() - started), status, category: context.category }));
      }
    });
  };
}

module.exports = { withRequest, requestSignal, currentSignal, assertActive, markCategory };
