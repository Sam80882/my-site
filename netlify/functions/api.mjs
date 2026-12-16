// Streak API on Netlify Functions. Data lives in the Supabase table daily_points; secrets come from
// environment variables (kept out of the public repo):
//   STREAK_USERNAME, STREAK_PASSWORD             (required) the one login; change them in Netlify and redeploy
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY      (required) server-only database access; RLS stays on with no policies
//   SESSION_SECRET                               optional; extra secret for signing login cookies
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

const START_DATE = '2026-12-17';   // first day that can be tracked
const TIMEZONE = 'Asia/Kolkata';   // what "today" means
// What each answer is worth: 10 points on a perfect day. Only a broken streak takes points away.
// The frontend keeps the same list (HABITS in app.js) to show the score as you tap.
const YES_NO = { activity: [2, 0], abs: [1, 0], streak: [2, -2], junk: [1, 0], sugar: [1, 0], care: [1, 0] }; // [yes, no]
const FIELDS = ['activity', 'abs', 'streak', 'junk', 'sugar', 'protein', 'care'];
const AUTO_LOCK_DAYS = 7; // a day can be changed for this many days after it, then it locks by itself
const SESSION_DAYS = 7;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const OWNER = 'sharath';    // label on every saved day; separate from the login ID, so changing that keeps the history

const env = name => (process.env[name] || '').trim();

const loginId = () => env('STREAK_USERNAME').toLowerCase(); // capitals don't matter when logging in

function todayKey() {
  // en-CA formats dates as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: TIMEZONE }).format(new Date());
}

function isRealDate(k) {
  if (!DATE_RE.test(k)) return false;
  const d = new Date(`${k}T00:00:00Z`);
  return !isNaN(d) && d.toISOString().slice(0, 10) === k;
}

function addDaysKey(k, n) {
  const d = new Date(`${k}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }
  });
}

function sameText(a, b) {
  // Compare hashes so lengths always match and timing doesn't leak
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

// ---------- Sessions: signed cookie naming the user, no server-side state ----------
function secret() {
  // Includes the login, so changing the ID or password logs every device out
  const parts = [env('SESSION_SECRET'), loginId(), env('STREAK_PASSWORD')];
  return createHash('sha256').update(JSON.stringify(parts)).digest('hex');
}

function sign(payload) {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

function newSessionCookie(user) {
  const payload = Buffer.from(JSON.stringify({ u: user, exp: Date.now() + SESSION_DAYS * 864e5 })).toString('base64url');
  return `sid=${payload}.${sign(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_DAYS * 86400}`;
}

// The login ID if this browser is logged in, or null
function sessionUser(req) {
  const match = /(?:^|;\s*)sid=([^;]+)/.exec(req.headers.get('cookie') || '');
  if (!match) return null;
  const [payload, sig] = match[1].split('.');
  if (!payload || !sig || !sameText(sig, sign(payload))) return null;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return exp > Date.now() && u === loginId() ? u : null;
  } catch {
    return null;
  }
}

// ---------- Storage: Supabase REST (PostgREST) with the service role key ----------
async function db(query, options = {}) {
  const key = env('SUPABASE_SERVICE_ROLE_KEY');
  const res = await fetch(`${env('SUPABASE_URL').replace(/\/+$/, '')}/rest/v1/daily_points${query}`, {
    ...options,
    headers: {
      apikey: key,
      // Legacy service_role keys are JWTs and also go in Authorization; new sb_secret_ keys only use apikey
      ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}),
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...options.headers
    }
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`Supabase ${res.status}: ${text}`);
    err.needsSetup = /PGRST20[45]|42P01|42703/.test(text); // table or column not there yet
    throw err;
  }
  return res.json();
}

// Supabase returns at most 1000 rows per request, so longer histories are read in pages
async function dbAll(query) {
  const size = 1000;
  const all = [];
  for (;;) {
    const rows = await db(`${query}&limit=${size}&offset=${all.length}`);
    all.push(...rows);
    if (rows.length < size) return all;
  }
}

const MINE = `username=eq.${OWNER}`;

const COLUMNS = `entry_date,${FIELDS.join(',')},locked`;

function pointsOf(row) {
  let total = row.protein ?? 0;
  for (const [id, [yes, no]] of Object.entries(YES_NO)) {
    if (row[id] === true) total += yes;
    else if (row[id] === false) total += no;
  }
  return total;
}

const isAnswered = v => v !== null && v !== undefined;
const isComplete = e => FIELDS.every(f => isAnswered(e[f]));

// Worked out from the date, so nothing has to run on a schedule (same rule as isLocked in app.js)
const isAutoLocked = date => date < addDaysKey(todayKey(), -AUTO_LOCK_DAYS);

// Row in the table -> the shape the frontend uses
function toEntry(row) {
  const entry = { points: pointsOf(row), locked: !!row.locked || isAutoLocked(row.entry_date) };
  for (const f of FIELDS) entry[f] = row[f] ?? null;
  return entry;
}

async function loadEntries() {
  const rows = await dbAll(`?select=${COLUMNS}&${MINE}&entry_date=gte.${START_DATE}&order=entry_date`);
  return Object.fromEntries(rows.map(r => [r.entry_date, toEntry(r)]));
}

async function getEntry(date) {
  const rows = await db(`?select=${COLUMNS}&${MINE}&entry_date=eq.${date}`);
  return rows[0] ? toEntry(rows[0]) : null;
}

// Checks the answers sent by the browser; null means "not answered yet"
function readAnswers(body) {
  const fields = {};
  for (const f of FIELDS) {
    const v = body?.[f] ?? null;
    const ok = v === null || (f === 'protein' ? [0, 1, 2].includes(v) : typeof v === 'boolean');
    if (!ok) return null;
    fields[f] = v;
  }
  return fields;
}

// Updates only touch unlocked rows, so a locked day can never change
async function writeEntry(date, fields, exists) {
  const rows = exists
    ? await db(`?${MINE}&entry_date=eq.${date}&locked=is.false`, { method: 'PATCH', body: JSON.stringify({ ...fields, updated_at: new Date().toISOString() }) })
    : await db('', { method: 'POST', body: JSON.stringify({ username: OWNER, entry_date: date, ...fields }) });
  return rows[0] ? toEntry(rows[0]) : null;
}

async function readBody(req) {
  const text = await req.text();
  if (text.length > 10_000) throw new Error('Body too large');
  return text ? JSON.parse(text) : {};
}

export default async (req) => {
  const password = env('STREAK_PASSWORD');
  if (!loginId() || !password) {
    return json(500, { error: 'Server is missing STREAK_USERNAME / STREAK_PASSWORD settings' });
  }
  if (!env('SUPABASE_URL') || !env('SUPABASE_SERVICE_ROLE_KEY')) {
    return json(500, { error: 'Server is missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY settings' });
  }
  const startDate = START_DATE;
  const path = new URL(req.url).pathname.replace(/\/+$/, '');
  const method = req.method;

  try {
    if (path === '/api/login' && method === 'POST') {
      const body = await readBody(req);
      const name = String(body.username ?? '').trim().toLowerCase();
      const nameOk = sameText(name, loginId());
      const passwordOk = sameText(body.password ?? '', password);
      if (nameOk && passwordOk) {
        return json(200, { username: name, startDate, timezone: TIMEZONE, autoLockDays: AUTO_LOCK_DAYS }, { 'Set-Cookie': newSessionCookie(name) });
      }
      await new Promise(r => setTimeout(r, 600)); // slow down guessing
      return json(401, { error: 'Wrong login ID or password' });
    }

    const user = sessionUser(req);

    if (path === '/api/session' && method === 'GET') {
      return json(200, user ? { loggedIn: true, username: user, startDate, timezone: TIMEZONE, autoLockDays: AUTO_LOCK_DAYS } : { loggedIn: false });
    }

    if (!user) return json(401, { error: 'Not logged in' });

    if (path === '/api/logout' && method === 'POST') {
      return json(200, { ok: true }, { 'Set-Cookie': 'sid=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0' });
    }

    if (path === '/api/entries' && method === 'GET') {
      return json(200, await loadEntries());
    }

    const m = /^\/api\/entries\/(\d{4}-\d{2}-\d{2})(\/lock)?$/.exec(path);
    if (m) {
      const [, date, lock] = m;
      if (!isRealDate(date)) return json(400, { error: 'Invalid date' });
      const today = todayKey();
      if (date < startDate || date > today) {
        return json(400, { error: `Only days from ${startDate} to today can be updated` });
      }
      const existing = await getEntry(date);
      const lockedError = () => json(409, { error: 'This day is locked and can no longer be changed' });
      if (existing?.locked || isAutoLocked(date)) return lockedError();

      // Locking is separate from saving, and only allowed once the day is over
      if (lock) {
        if (method !== 'POST') return json(405, { error: 'Use POST to lock' });
        if (!existing || !isComplete(existing)) return json(400, { error: 'Answer all seven before locking this day' });
        if (date >= today) return json(400, { error: 'A day can only be locked after it is over' });
        const locked = await writeEntry(date, { locked: true }, true);
        return locked ? json(200, locked) : lockedError();
      }

      if (method !== 'PUT') return json(405, { error: 'Use PUT to update' });
      const fields = readAnswers(await readBody(req));
      if (!fields) return json(400, { error: 'Those answers are not valid' });
      const saved = await writeEntry(date, fields, !!existing);
      return saved ? json(200, saved) : lockedError();
    }

    return json(404, { error: 'Not found' });
  } catch (err) {
    console.error(err);
    if (err.needsSetup) return json(500, { error: 'The database needs an update. Run database/setup.sql in Supabase.' });
    return json(500, { error: 'Server error' });
  }
};

export const config = { path: '/api/*' };
