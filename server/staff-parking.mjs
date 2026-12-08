import { hasSession } from './toolbox-auth.mjs';

const limit = 900_000;
const headers = {
  'Cache-Control': 'private, no-store',
  'CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  Vary: 'Cookie',
};
const reply = (value, status = 200, extra) => Response.json(value, { status, headers: { ...headers, ...extra } });

class RequestError extends Error {
  constructor(status) { super(); this.status = status; }
}

async function readJson(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || '')) throw new RequestError(415);
  if (Number(request.headers.get('Content-Length')) > limit) throw new RequestError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let size = 0, body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) { await reader.cancel(); throw new RequestError(413); }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    throw error instanceof RequestError ? error : new RequestError(400);
  } finally { reader.releaseLock(); }
}

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const month = value => typeof value === 'string' && /^\d{4}-(?:0[1-9]|1[0-2])$/.test(value) && value >= '2026-12' && value <= '2099-12';
const optionalMonth = value => value === '' || value == null || month(value);
function person(value, materialized = false) {
  return record(value) && typeof value.id === 'string' && value.id.length > 0 &&
    typeof value.name === 'string' && value.name.trim() !== '' && typeof value.english === 'string' &&
    typeof value.dept === 'string' && value.dept.trim() !== '' &&
    typeof value.discount === 'boolean' && typeof value.special === 'boolean' && !(value.discount && value.special) &&
    optionalMonth(value.start) && optionalMonth(value.stop) && !(value.start && value.stop && value.start > value.stop) &&
    Array.isArray(value.pauses) && value.pauses.every(p => record(p) && month(p.from) && month(p.to) && p.from <= p.to) &&
    Array.isArray(value.plates) && value.plates.every(p => record(p) && typeof p.value === 'string' && p.value.trim() !== '') &&
    (!materialized || [0,1000,2000].includes(value.amount));
}
function validState(state) {
  return record(state) && state.version === 5 && Array.isArray(state.events) &&
    state.events.every(e => record(e) && month(e.month) && person(e.person)) &&
    record(state.singles) && Object.entries(state.singles).every(([k, ps]) => month(k) && Array.isArray(ps) && ps.every(p => person(p, true))) &&
    record(state.closed) && Object.entries(state.closed).every(([k, c]) => month(k) && record(c) && typeof c.at === 'string' && Array.isArray(c.people) && c.people.every(p => person(p, true))) &&
    record(state.meta) && Object.entries(state.meta).every(([k, m]) => month(k) && record(m)) &&
    (state.order === undefined || (Array.isArray(state.order) && state.order.every(id => typeof id === 'string') && new Set(state.order).size === state.order.length)) &&
    (state.settings === undefined || (record(state.settings) && typeof state.settings.signature === 'string' && !!state.settings.signature.trim() && state.settings.signature.length <= 100 && !/[\r\n]/.test(state.settings.signature))) &&
    (state.baseline === undefined || (record(state.baseline) && Array.isArray(state.baseline.people) && state.baseline.people.every(p => person(p)) &&
      Array.isArray(state.baseline.cars) && state.baseline.cars.every(c => record(c) && typeof c.name === 'string' && typeof c.plate === 'string')));
}

export async function handleStaffParking(request, env) {
  if (!await hasSession(request, env)) return reply({ error: 'auth' }, 401);
  if (!['GET', 'PUT'].includes(request.method)) return reply({ error: 'method' }, 405, { Allow: 'GET, PUT' });
  if (request.method === 'PUT' && request.headers.get('Origin') !== new URL(request.url).origin) return reply({ error: 'origin' }, 403);
  const db = env.STAFF_PARKING_DB;
  if (!db) return reply({ error: 'unavailable' }, 503);
  try {
    if (request.method === 'GET') {
      const row = await db.prepare('SELECT revision, payload FROM staff_parking WHERE id = 1').first();
      return reply(row ? { revision: row.revision, state: JSON.parse(row.payload) } : { revision: 0, state: null });
    }
    const body = await readJson(request);
    if (!record(body) || !Number.isSafeInteger(body.revision) || body.revision < 0 || !validState(body.state)) return reply({ error: 'invalid' }, 400);
    const payload = JSON.stringify(body.state);
    const written = body.revision === 0
      ? await db.prepare('INSERT INTO staff_parking (id, revision, payload) VALUES (1, 1, ?) ON CONFLICT(id) DO NOTHING RETURNING revision').bind(payload).first()
      : await db.prepare('UPDATE staff_parking SET revision = revision + 1, payload = ?, updated_at = CURRENT_TIMESTAMP WHERE id = 1 AND revision = ? RETURNING revision').bind(payload, body.revision).first();
    return written ? reply({ revision: written.revision }) : reply({ error: 'conflict' }, 409);
  } catch (error) {
    if (error instanceof RequestError) return reply({ error: 'request' }, error.status);
    return reply({ error: 'unavailable' }, 503);
  }
}
