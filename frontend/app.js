const $ = sel => document.querySelector(sel);

// ---------- The six habits: 10 points on a perfect day ----------
// The backend scores days with the same values (see api.mjs)
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const yesNo = (yes, no = 0) => [{ value: false, label: 'No', points: no }, { value: true, label: 'Yes', points: yes }];
const HABITS = [
  { id: 'activity', name: 'Physical activity', hint: 'Gym, run, walk or sport', max: 2, options: yesNo(2),
    icon: icon('<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11"/>') },
  { id: 'abs', name: 'Abs', hint: 'Any core or abs workout', max: 1, options: yesNo(1),
    icon: icon('<rect x="6" y="3.5" width="12" height="17" rx="4.5"/><path d="M12 3.5v17M6 9.2h12M6 14.8h12"/>') },
  { id: 'streak', name: 'Streak', hint: 'Breaking it costs 2 points', max: 2, options: yesNo(2, -2),
    icon: icon('<path d="M12 3c.6 3.6 5.5 5.6 5.5 11a5.5 5.5 0 0 1-11 0c0-2.2 1-3.6 2.2-4.8.3 1.5 1 2.3 1.8 2.8C10.3 8.5 10.5 5.5 12 3z"/>') },
  { id: 'junk', name: 'Avoided junk food', hint: 'Yes if you stayed away from it', max: 2, options: yesNo(2),
    icon: icon('<path d="M12 8c-2-2-7-1.5-7 4 0 4.5 3 8.5 5 8.5.9 0 1.3-.5 2-.5s1.1.5 2 .5c2 0 5-4 5-8.5 0-5.5-5-6-7-4zM12 8c0-2.5 1-4 3-4.8"/>') },
  { id: 'protein', name: 'Protein intake', hint: '1 for some, 2 for your full target', max: 2,
    options: [{ value: 0, label: 'No', points: 0 }, { value: 1, label: '1', points: 1 }, { value: 2, label: '2', points: 2 }],
    icon: icon('<path d="M12 3c3.5 0 6.5 5.5 6.5 10a6.5 6.5 0 0 1-13 0C5.5 8.5 8.5 3 12 3z"/><circle cx="12" cy="13.5" r="2.5"/>') },
  { id: 'care', name: 'Body or skin care', hint: 'Any routine counts', max: 1, options: yesNo(1),
    icon: icon('<path d="M12 3.5s6 6.2 6 10.5a6 6 0 0 1-12 0c0-4.3 6-10.5 6-10.5zM9.5 14.5A2.5 2.5 0 0 0 12 17"/>') }
];
const PERFECT = 10;

let entries = {};
let username = '';
let startKey = '';           // first trackable day, from the server
let timezone = 'Asia/Kolkata';
let autoLockDays = 7;        // days after which a day locks by itself, from the server
let day = '';                // the day on screen
let month = '';              // the month on screen, as YYYY-MM

// ---------- Dates: plain YYYY-MM-DD keys, with "today" in the server's timezone ----------
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(new Date());
const toDate = k => new Date(`${k}T00:00:00Z`);
const toKey = d => d.toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / 864e5);

function addDays(k, n) {
  const d = toDate(k);
  d.setUTCDate(d.getUTCDate() + n);
  return toKey(d);
}

function addMonths(m, n) {
  const d = toDate(`${m}-01`);
  d.setUTCMonth(d.getUTCMonth() + n);
  return toKey(d).slice(0, 7);
}

const pretty = (k, opts = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  toDate(k).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });

const inRange = k => k >= startKey && k <= todayKey();

// ---------- Scoring ----------
const answered = (e, id) => e?.[id] !== null && e?.[id] !== undefined;
const isComplete = e => HABITS.every(h => answered(e, h.id));
const isStarted = e => HABITS.some(h => answered(e, h.id));
const pointsFor = (h, e) => h.options.find(o => answered(e, h.id) && o.value === e[h.id])?.points ?? 0;
const scoreOf = e => HABITS.reduce((sum, h) => sum + pointsFor(h, e), 0);
// Locked by hand, or automatically a week after the day
const isLocked = k => !!entries[k]?.locked || k < addDays(todayKey(), -autoLockDays);
const canLock = k => k < todayKey() && isComplete(entries[k]) && !isLocked(k);
const signed = n => (n < 0 ? `−${-n}` : String(n));
const plural = (n, word) => `${signed(n)} ${word}${Math.abs(n) === 1 ? '' : 's'}`;

function levelOf(points) {
  if (points < 0) return 'neg';
  if (points >= PERFECT) return 'l4';
  return points >= 8 ? 'l3' : points >= 5 ? 'l2' : 'l1';
}

// Days in a row with the streak kept, ending on a given day
function streakAt(k) {
  let n = 0;
  for (; entries[k]?.streak; k = addDays(k, -1)) n++;
  return n;
}

// Today stays open until its streak question is answered
function currentStreak() {
  const today = todayKey();
  return streakAt(answered(entries[today], 'streak') ? today : addDays(today, -1));
}

// ---------- Server ----------
async function api(path, options = {}) {
  const res = await fetch(path, { ...options, headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  const expired = res.status === 401 && path !== '/api/login';
  if (expired) showLogin();
  const err = new Error(expired ? 'Please log in again' : data.error || 'Something went wrong');
  err.status = res.status;
  throw err;
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 3200);
}

// ---------- Saving: every tap saves by itself, one request at a time ----------
const unsaved = new Set();
let saving = null;
let saveFailed = false;

function flush() {
  if (!saving) saving = sendUnsaved();
  return saving;
}

// Resolves to true once everything is saved
async function sendUnsaved() {
  saveFailed = false;
  await null; // let flush() record the promise first
  try {
    while (unsaved.size) {
      const [k] = unsaved;
      unsaved.delete(k);
      const body = Object.fromEntries(HABITS.map(h => [h.id, entries[k][h.id] ?? null]));
      try {
        const saved = await api(`/api/entries/${k}`, { method: 'PUT', body: JSON.stringify(body), keepalive: true });
        if (!unsaved.has(k)) entries[k] = saved; // a newer tap wins
      } catch (err) {
        if (err.status === 401) {
          toast(err.message);
        } else if (err.status === 409 || err.status === 400) {
          // The server refused (for example, locked on another device): show what it has
          unsaved.clear();
          toast(err.message);
          entries = await api('/api/entries');
          paintDay();
        } else {
          unsaved.add(k);
          saveFailed = true;
          toast(err.status ? err.message : 'You seem to be offline. Your answer isn’t saved yet.');
        }
        return false;
      }
    }
    return true;
  } catch {
    return false; // couldn't reload after a refusal
  } finally {
    saving = null;
    paintSaveState();
  }
}

addEventListener('beforeunload', e => { if (unsaved.size) e.preventDefault(); });
addEventListener('online', () => { if (unsaved.size) flush(); });

async function answer(id, value) {
  const k = day;
  const before = entries[k];
  if (isLocked(k)) return paintDay();
  const next = { ...before, [id]: before?.[id] === value ? null : value }; // tap again to clear
  entries[k] = next;
  unsaved.add(k);
  const saved = flush();
  paintDay();
  if (!isComplete(before) && isComplete(next) && await saved && isComplete(entries[k])) celebrate(k);
}

// ---------- Pages (the address after # decides which one is open) ----------
function showLogin() {
  username = '';
  entries = {};
  unsaved.clear();
  saveFailed = false;
  if ($('#dialog').open) $('#dialog').close();
  $('#app').hidden = true;
  $('#view-login').hidden = false;
}

function route() {
  if (!username) return;
  const today = todayKey();
  const [page, arg = ''] = location.hash.slice(1).split('/');
  const view = page === 'calendar' || page === 'stats' ? page : 'day';
  if (view === 'day') day = page === 'day' && inRange(arg) && /^\d{4}-\d{2}-\d{2}$/.test(arg) ? arg : today;
  document.querySelectorAll('.view').forEach(v => (v.hidden = v.id !== `view-${view}`));
  // Past days belong to the Calendar tab
  const tab = view !== 'day' ? view : day === today ? 'today' : 'calendar';
  document.querySelectorAll('[data-tab]').forEach(a => {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  if (view === 'day') renderDay();
  if (view === 'calendar') renderCalendar();
  if (view === 'stats') renderStats();
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

// Coming back to an open tab on a new day moves it on to that day
let shownToday = '';
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && username && shownToday !== todayKey()) {
    shownToday = todayKey();
    route();
  }
});

const goToDay = k => { location.hash = k === todayKey() ? 'today' : `day/${k}`; };

// ---------- Login ----------
$('#login-form').addEventListener('submit', async e => {
  e.preventDefault();
  const btn = e.currentTarget.querySelector('button');
  const error = $('#login-error');
  const body = { username: $('#username').value.trim(), password: $('#password').value };
  error.textContent = '';
  if (!body.username || !body.password) {
    error.textContent = 'Enter your login ID and password';
    return;
  }
  btn.disabled = true;
  try {
    await openApp(await api('/api/login', { method: 'POST', body: JSON.stringify(body) }));
    $('#password').value = '';
  } catch (err) {
    error.textContent = err.message;
  } finally {
    btn.disabled = false;
  }
});

async function openApp(session) {
  startKey = session.startDate;
  timezone = session.timezone || timezone;
  autoLockDays = session.autoLockDays ?? autoLockDays;
  entries = await api('/api/entries');
  username = session.username;
  month = '';
  shownToday = todayKey();
  $('#who').textContent = displayName(username);
  $('#view-login').hidden = true;
  $('#app').hidden = false;
  route();
}

$('#logout').addEventListener('click', async () => {
  if ((unsaved.size || saving) && !(await flush())) return;
  try {
    await api('/api/logout', { method: 'POST' });
    showLogin();
  } catch (err) {
    if (err.status !== 401) toast('Couldn’t log out. Check your connection and try again.');
  }
});

// ---------- Score ring: ten segments, one per point, coloured by habit ----------
function ringSvg() {
  let i = 0;
  const segs = HABITS.flatMap(h => Array.from({ length: h.max }, (_, n) =>
    `<circle class="seg" data-habit="${h.id}" data-n="${n + 1}" style="--c:var(--${h.id})" cx="100" cy="100" r="82" pathLength="100"
      stroke-dasharray="5.6 94.4" transform="rotate(${-82 + 36 * i++} 100 100)"/>`)).join('');
  return `<svg viewBox="0 0 200 200" aria-hidden="true">${segs}</svg><div class="ring-mid"><strong></strong><span>of 10</span></div>`;
}

function paintRing(ring, e) {
  if (!ring.firstChild) ring.innerHTML = ringSvg();
  ring.querySelectorAll('.seg').forEach(s => {
    const p = pointsFor(HABITS.find(h => h.id === s.dataset.habit), e);
    s.classList.toggle('on', p >= Number(s.dataset.n));
    s.classList.toggle('lost', p < 0);
  });
  ring.querySelector('strong').textContent = signed(scoreOf(e));
}

// ---------- A day ----------
$('#habits').innerHTML = HABITS.map(h => `
  <li class="card habit" data-habit="${h.id}" style="--c:var(--${h.id})">
    <span class="habit-icon">${h.icon}</span>
    <div class="habit-text"><h2 id="h-${h.id}">${h.name}</h2><p class="muted">${h.hint}</p></div>
    <div class="choice" role="group" aria-labelledby="h-${h.id}">
      ${h.options.map((o, i) => `<button type="button" data-i="${i}" aria-pressed="false" class="${o.points > 0 ? 'good' : o.points < 0 ? 'bad' : 'none'}">
        <b>${o.label}</b><small>${o.points > 0 ? `+${o.points}` : signed(o.points)}</small></button>`).join('')}
    </div>
  </li>`).join('');

$('#habits').addEventListener('click', e => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const h = HABITS.find(x => x.id === btn.closest('.habit').dataset.habit);
  answer(h.id, h.options[btn.dataset.i].value);
});
$('#day-prev').addEventListener('click', () => goToDay(addDays(day, -1)));
$('#day-next').addEventListener('click', () => goToDay(addDays(day, 1)));
$('#lock-btn').addEventListener('click', () => askLock(day));
$('#save-state').addEventListener('click', e => { if (e.target.closest('button')) { flush(); paintSaveState(); } });

function renderDay() {
  const today = todayKey();
  const notStarted = today < startKey;
  $('#day-title').textContent = day === today ? 'Today' : day === addDays(today, -1) ? 'Yesterday' : pretty(day, { weekday: 'long' });
  $('#day-sub').textContent = pretty(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  $('#day-prev').disabled = day <= startKey;
  $('#day-next').disabled = day >= today;
  $('#soon').hidden = !notStarted;
  $('#day-layout').hidden = notStarted;
  if (notStarted) {
    const left = daysBetween(today, startKey);
    $('#soon').innerHTML = `
      <h2>You start ${left === 1 ? 'tomorrow' : `in ${left} days`}</h2>
      <p class="muted">Day one is ${pretty(startKey, { weekday: 'long', day: 'numeric', month: 'long' })}. This is what you’ll answer each day:</p>
      <ul>${HABITS.map(h => `<li style="--c:var(--${h.id})"><span class="habit-icon">${h.icon}</span>${h.name}
        <b>${h.id === 'protein' ? '+1 or +2' : `+${h.max}`}${h.id === 'streak' ? ' or −2' : ''}</b></li>`).join('')}</ul>`;
    return;
  }
  paintDay();
}

function paintDay() {
  if ($('#view-day').hidden || !day) return;
  const e = entries[day];
  const locked = isLocked(day);
  paintRing($('#ring'), e);
  HABITS.forEach(h => {
    const card = $(`.habit[data-habit="${h.id}"]`);
    card.classList.toggle('won', pointsFor(h, e) > 0);
    card.classList.toggle('lost', pointsFor(h, e) < 0);
    card.querySelectorAll('button').forEach((b, i) => {
      b.setAttribute('aria-pressed', answered(e, h.id) && h.options[i].value === e[h.id]);
      b.disabled = locked;
    });
  });

  const left = HABITS.filter(h => !answered(e, h.id)).length;
  const streak = plural(streakAt(day), 'day');
  $('#score-note').textContent =
    locked && left ? (left === HABITS.length ? 'This day wasn’t filled in.' : `${left} not answered.`)
    : left === HABITS.length ? 'Answer each one as your day goes. You can come back any time.'
    : left ? `${left} left to answer.`
    : scoreOf(e) === PERFECT ? `A perfect day. Streak: ${streak}.`
    : e.streak ? `All done. Streak: ${streak}.`
    : 'All done. A new streak can start the next day.';
  $('#lock-btn').hidden = locked;
  $('#lock-btn').disabled = !canLock(day);
  $('#lock-note').hidden = locked;
  $('#lock-note').textContent =
    (day === todayKey() ? 'You can lock today from tomorrow.' : left ? 'Answer all six to lock this day.' : 'Once locked, it can’t be changed.')
    + ` It locks by itself on ${pretty(addDays(day, autoLockDays + 1), { day: 'numeric', month: 'short' })}.`;
  paintSaveState();
}

function paintSaveState() {
  const el = $('#save-state');
  const e = entries[day];
  if (saveFailed && unsaved.size) el.innerHTML = 'Not saved. <button class="text-btn">Try again</button>';
  else el.textContent = isLocked(day) ? 'Locked. This day can’t be changed.' : saving ? 'Saving…' : isStarted(e) ? 'Saved' : '';
}

// ---------- Dialogs ----------
function openDialog({ media, title, text, ok, cancel, onOk, onCancel }) {
  const d = $('#dialog');
  $('#dialog-media').replaceChildren(...(media ? [media] : []));
  $('#dialog-title').textContent = title;
  $('#dialog-text').textContent = text;
  $('#dialog-ok').textContent = ok;
  $('#dialog-cancel').textContent = cancel;
  $('#dialog-ok').onclick = () => { d.close(); onOk?.(); };
  $('#dialog-cancel').onclick = () => { d.close(); onCancel?.(); };
  if (!d.open) d.showModal();
  $('#dialog-ok').focus();
}
$('#dialog').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#dialog').addEventListener('close', () => $('#dialog-media').replaceChildren()); // stop the GIF

function askLock(k) {
  openDialog({
    title: `Lock ${pretty(k)}?`,
    text: `It stays at ${plural(scoreOf(entries[k]), 'point')} and can’t be changed again.`,
    ok: 'Lock day',
    cancel: 'Cancel',
    onOk: async () => {
      try {
        if ((unsaved.size || saving) && !(await flush())) return;
        entries[k] = await api(`/api/entries/${k}/lock`, { method: 'POST' });
        toast(`${pretty(k)} is locked`);
      } catch (err) {
        toast(err.message);
      }
      paintDay();
    }
  });
}

// GIFs served by Giphy (the video versions are far lighter than the .gif files)
const GIFS = {
  cheer: { id: '11sBLVxNs7v6WA', alt: 'Minions cheering', ratio: '500 / 226' },
  clap: { id: 'fDbzXb6Cv5L56', alt: 'Applause', ratio: '1 / 1' },
  sad: { id: '78EYl1VZVA9KE', alt: 'A sad, teary face', ratio: '289 / 283' }
};
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function gifFigure({ id, alt, ratio }) {
  const fig = document.createElement('figure');
  const still = `https://media.giphy.com/media/${id}/giphy_s.gif`;
  const media = document.createElement(reducedMotion() ? 'img' : 'video');
  if (media.tagName === 'IMG') {
    media.src = still;
    media.alt = alt;
  } else {
    // Muted before the source is set, so phones allow autoplay
    Object.assign(media, { muted: true, autoplay: true, loop: true, playsInline: true, poster: still });
    media.src = `https://media.giphy.com/media/${id}/giphy.mp4`;
    media.setAttribute('aria-label', alt);
  }
  media.style.aspectRatio = ratio;
  media.addEventListener('error', () => fig.remove()); // offline or blocked: just skip it
  const credit = document.createElement('figcaption');
  credit.textContent = 'via GIPHY';
  fig.append(media, credit);
  return fig;
}

function confetti() {
  if (reducedMotion()) return;
  const rand = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < 80; i++) {
    const bit = document.createElement('i');
    bit.className = 'confetti';
    bit.style.background = `var(--${HABITS[i % HABITS.length].id})`;
    $('#dialog').appendChild(bit); // inside the dialog, so it shows above the backdrop
    const a = rand(0, Math.PI * 2), d = rand(140, 460);
    bit.animate([
      { transform: 'none', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 180}px) rotate(${rand(-720, 720)}deg)`, opacity: 0 }
    ], { duration: rand(1200, 2000), easing: 'cubic-bezier(.1,.7,.3,1)', fill: 'forwards' });
    setTimeout(() => bit.remove(), 2100);
  }
}

const MILESTONES = { 3: 'three days in a row', 7: 'one full week', 14: 'two weeks', 21: 'three weeks', 30: 'thirty days', 50: 'fifty days', 100: 'one hundred days' };

// All six answered: a cheer for 10, applause for a kept streak, sympathy for a broken one
function celebrate(k) {
  const e = entries[k];
  const points = scoreOf(e);
  const n = streakAt(k);
  const streakLine = MILESTONES[n] ? `Your streak just reached ${MILESTONES[n]}.` : `Your streak is at ${plural(n, 'day')}.`;
  const [gif, title, text] =
    points === PERFECT ? [GIFS.cheer, 'A perfect 10!', streakLine]
    : e.streak ? [GIFS.clap, `${plural(points, 'point')} in the bag`, streakLine]
    : [GIFS.sad, 'The streak broke', `That took 2 points off, so the day ends on ${signed(points)}. You can start a new streak the next day.`];
  openDialog({ media: gifFigure(gif), title, text, ok: 'Done', cancel: 'See calendar', onCancel: () => { location.hash = 'calendar'; } });
  if (points === PERFECT) confetti();
}

// ---------- Calendar ----------
$('#prev-month').addEventListener('click', () => { month = addMonths(month, -1); renderCalendar(); });
$('#next-month').addEventListener('click', () => { month = addMonths(month, 1); renderCalendar(); });
$('#cal-grid').addEventListener('click', e => {
  const cell = e.target.closest('button');
  if (cell) goToDay(cell.dataset.key);
});

function renderCalendar() {
  const today = todayKey();
  const first = startKey.slice(0, 7);
  const last = today.slice(0, 7) > first ? today.slice(0, 7) : first;
  if (!month || month > last) month = last;
  if (month < first) month = first;
  $('#prev-month').disabled = month <= first;
  $('#next-month').disabled = month >= last;
  $('#month-label').textContent = pretty(`${month}-01`, { month: 'long', year: 'numeric' });

  const cells = Array.from({ length: toDate(`${month}-01`).getUTCDay() }, () => '<span></span>');
  let total = 0, filled = 0;
  for (let k = `${month}-01`; k.startsWith(month); k = addDays(k, 1)) {
    const e = entries[k];
    const num = `<span class="num">${Number(k.slice(8))}</span>`;
    const isToday = k === today ? ' today' : '';
    if (!inRange(k)) {
      cells.push(`<div class="cell off${isToday}">${num}</div>`);
      continue;
    }
    const label = pretty(k, { weekday: 'long', day: 'numeric', month: 'long' });
    if (!isStarted(e)) {
      cells.push(isLocked(k)
        ? `<button class="cell shut" data-key="${k}" aria-label="${label}: not filled in, locked">${num}<span class="pts">–</span><i class="mark lock"></i></button>`
        : `<button class="cell open${isToday}" data-key="${k}" aria-label="${label}: not filled in">${num}<span class="pts">+</span></button>`);
      continue;
    }
    const points = scoreOf(e);
    total += points;
    filled++;
    const state = isLocked(k) ? 'lock' : isComplete(e) ? '' : 'part';
    const note = { lock: ', locked', part: ', unfinished' }[state] || '';
    cells.push(`<button class="cell ${levelOf(points)}${isToday}" data-key="${k}" aria-label="${label}: ${plural(points, 'point')}${note}">
      ${num}<span class="pts">${signed(points)}</span>${state ? `<i class="mark ${state}"></i>` : ''}</button>`);
  }
  $('#cal-grid').innerHTML = cells.join('');
  $('#month-total').textContent = filled
    ? `${plural(total, 'point')} from ${plural(filled, 'day')}. Tap a day to see or change it.`
    : today < startKey ? `Your first day is ${pretty(startKey, { weekday: 'long', day: 'numeric', month: 'long' })}.`
    : 'Tap a day to fill it in.';
}

// ---------- Stats ----------
function computeStats() {
  const keys = Object.keys(entries).filter(k => isStarted(entries[k]));
  const total = keys.reduce((sum, k) => sum + scoreOf(entries[k]), 0);
  return {
    total,
    days: keys.length,
    average: keys.length ? total / keys.length : 0,
    perfect: keys.filter(k => scoreOf(entries[k]) === PERFECT).length,
    current: currentStreak(),
    best: Math.max(0, ...keys.map(streakAt))
  };
}

function renderStats() {
  const s = computeStats();
  const tile = (value, label) => `<div class="card tile"><strong>${value}</strong><span>${label}</span></div>`;
  const habits = HABITS.map(h => {
    const done = Object.values(entries).filter(e => answered(e, h.id));
    const earned = done.reduce((sum, e) => sum + pointsFor(h, e), 0);
    const won = done.reduce((sum, e) => sum + Math.max(0, pointsFor(h, e)), 0);
    const pct = done.length ? Math.round((won / (done.length * h.max)) * 100) : 0;
    const yes = done.filter(e => pointsFor(h, e) > 0).length;
    return `<li style="--c:var(--${h.id})"><span class="habit-icon">${h.icon}</span>
      <div class="hb-text"><b>${h.name}</b><span class="muted">${done.length ? `${yes} of ${plural(done.length, 'day')}` : 'No answers yet'}</span></div>
      <span class="hb-pts">${plural(earned, 'point')}</span>
      <span class="hb-bar"><i style="width:${pct}%"></i></span></li>`;
  }).join('');

  $('#stats').innerHTML = `
    <div class="tiles">
      <div class="card tile hero"><strong>${signed(s.total)}</strong><span>total points from ${plural(s.days, 'day')}</span></div>
      ${tile(s.days ? signed(Number(s.average.toFixed(1))) : '–', 'average a day')}
      ${tile(s.perfect, `perfect day${s.perfect === 1 ? '' : 's'}`)}
      ${tile(s.current, 'current streak')}
      ${tile(s.best, 'best streak')}
    </div>
    <div class="card panel">
      <h2>Points by day</h2>
      <p class="muted" id="chart-span"></p>
      <div class="chart" id="chart"></div>
      <details id="chart-details"><summary>Show as a table</summary><table><thead><tr><th>Day</th><th>Points</th></tr></thead><tbody id="chart-table"></tbody></table></details>
    </div>
    <div class="stats-pair">
      <div class="card panel"><h2>Habit by habit</h2><ul class="habit-bars">${habits}</ul></div>
      <div class="card panel"><h2>Leaderboard</h2><p class="muted">Totals only. Nobody sees anyone else’s days.</p><ol class="board" id="board"><li class="muted">Loading…</li></ol></div>
    </div>`;
  drawChart();
  loadBoard();
}

// Bars for up to the last 30 days: up for points, down when the day ended below zero
function drawChart() {
  const box = $('#chart');
  if (!box) return;
  const today = todayKey();
  const from = addDays(today, -29) < startKey ? startKey : addDays(today, -29);
  const days = [];
  for (let k = from; k <= today; k = addDays(k, 1)) days.push(k);
  $('#chart-span').textContent = days.length > 1 ? `The last ${days.length} days` : days.length ? 'Your first day' : '';
  $('#chart-details').hidden = !days.length;
  if (!days.length) {
    box.innerHTML = `<p class="muted">Your chart starts on ${pretty(startKey, { day: 'numeric', month: 'long' })}.</p>`;
    return;
  }
  const value = k => (isStarted(entries[k]) ? plural(scoreOf(entries[k]), 'point') : 'Not filled in');

  const W = box.clientWidth, H = 210, left = 28, top = 10, bottom = 24;
  const plot = H - top - bottom;
  const y = v => top + ((PERFECT - v) / (PERFECT + 2)) * plot;
  const band = (W - left) / days.length;
  const bw = Math.min(24, Math.max(3, band - 3));
  const mid = i => left + band * i + band / 2;
  const grid = [10, 5, 0, -2].map(v => `<line class="${v ? 'grid' : 'axis'}" x1="${left}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/>
    <text x="${left - 8}" y="${y(v) + 4}" text-anchor="end">${signed(v)}</text>`).join('');
  const bars = days.map((k, i) => {
    const e = entries[k];
    const p = scoreOf(e);
    const x = mid(i) - bw / 2, r = Math.min(4, bw / 2), y0 = y(0), y1 = y(p), s = p > 0 ? 1 : -1;
    const shape = !isStarted(e) ? `<circle class="none" cx="${mid(i)}" cy="${y0}" r="2"/>`
      : p === 0 ? `<rect class="zero" x="${x}" y="${y0 - 1.5}" width="${bw}" height="3" rx="1.5"/>`
      : `<path class="${p > 0 ? 'up' : 'down'}" d="M${x},${y0}V${y1 + s * r}Q${x},${y1} ${x + r},${y1}H${x + bw - r}Q${x + bw},${y1} ${x + bw},${y1 + s * r}V${y0}Z"/>`;
    return `<g class="bar" tabindex="0" role="img" data-i="${i}" aria-label="${pretty(k)}: ${value(k)}"><rect class="hit" x="${left + band * i}" y="${top}" width="${band}" height="${plot}"/>${shape}</g>`;
  }).join('');
  const name = k => (k === today ? 'Today' : pretty(k, { day: 'numeric', month: 'short' }));
  const ends = days.length === 1
    ? `<text x="${mid(0)}" y="${H - 4}" text-anchor="middle">${name(days[0])}</text>`
    : `<text x="${left}" y="${H - 4}">${name(days[0])}</text><text x="${W}" y="${H - 4}" text-anchor="end">${name(today)}</text>`;
  box.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Points by day">${grid}${bars}${ends}</svg><div class="tip" hidden></div>`;

  const tip = box.querySelector('.tip');
  const hide = () => { tip.hidden = true; };
  const show = e => {
    const g = e.target.closest('.bar');
    if (!g) return hide();
    const i = Number(g.dataset.i);
    tip.innerHTML = `<b>${value(days[i])}</b><span>${pretty(days[i])}</span>`;
    tip.hidden = false;
    tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, mid(i) - tip.offsetWidth / 2))}px`;
    tip.style.top = `${y(Math.max(0, scoreOf(entries[days[i]]))) - tip.offsetHeight - 8}px`;
  };
  const svg = box.querySelector('svg');
  svg.addEventListener('pointerover', show);
  svg.addEventListener('focusin', show);
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focusout', hide);

  $('#chart-table').innerHTML = days.slice().reverse().map(k => `<tr><td>${pretty(k)}</td><td>${value(k)}</td></tr>`).join('');
}

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (username && !$('#view-stats').hidden) drawChart(); }, 150);
});

// ---------- Leaderboard ----------
const displayName = n => n.charAt(0).toUpperCase() + n.slice(1);

async function loadBoard() {
  let board;
  try {
    if (unsaved.size || saving) await flush();
    board = await api('/api/leaderboard');
  } catch {
    if ($('#board')) $('#board').innerHTML = '<li class="muted">Couldn’t load the leaderboard right now.</li>';
    return;
  }
  if (!$('#board')) return;
  // Names only contain a-z, 0-9 and _.- (checked by the server), so they are safe to insert
  const ranked = board.people.slice().sort((a, b) => (b.days > 0) - (a.days > 0) || b.points - a.points || b.perfect - a.perfect || b.best - a.best);
  $('#board').innerHTML = ranked.map((p, i) => `
    <li class="${p.name === board.you ? 'me' : ''}">
      <span class="rank">${p.days ? i + 1 : '–'}</span>
      <div><b>${displayName(p.name)}${p.name === board.you ? ' <small>you</small>' : ''}</b>
        <span class="muted">${p.days ? `${p.current}-day streak, best ${p.best}, ${plural(p.perfect, 'perfect day')}` : 'Not started yet'}</span></div>
      <strong>${signed(p.points)}</strong>
    </li>`).join('');
}

// ---------- Start ----------
paintRing($('#login-ring'), { activity: true, abs: true, streak: true, junk: true, protein: 2, care: true });
(async function init() {
  try {
    const s = await api('/api/session');
    if (s.loggedIn) return await openApp(s);
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
  showLogin();
})();
