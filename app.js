/* Accordion note drill: the interface. Uses window.Drill from engine.js. */
(() => {
'use strict';
const D = window.Drill, $ = id => document.getElementById(id);
const DEFAULTS = { inst: 'c', prompt: 'staff', start: 'zero', range: '2', acc: true, len: '5', goal: 2.5, names: 'abc', turn: '', any: false };
const KEY = 'accordion-note-drill.v1';

/* ---------- Saved progress ----------
   Every note carries the time it was last asked, so two copies (this browser, the account) merge
   note by note and the newer one wins. */
const store = { set: { ...DEFAULTS }, items: {}, days: {} };
let ref = null, refReady = false, writing = false, dirty = false, saveTimer = 0, visitedHere = false;
function merge(from) {
  let mine = false;
  const items = (from && from.items) || {};
  for (const [id, it] of Object.entries(items)) {
    const have = store.items[id];
    if (!have || (it.last || 0) > (have.last || 0)) store.items[id] = { ...it };
  }
  for (const [id, it] of Object.entries(store.items)) if (!items[id] || (it.last || 0) > (items[id].last || 0)) mine = true;
  for (const [d, n] of Object.entries((from && from.days) || {})) store.days[d] = Math.max(store.days[d] || 0, n);
  return mine;                                              // true when this browser knows something newer
}
function saveLocal() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* private window */ } }
function save(now) {
  saveLocal(); dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(push, now ? 0 : 5000);
}
async function push() {
  if (!ref || !refReady || writing || !dirty) return;
  writing = true; dirty = false;
  try { await ref.set(JSON.parse(JSON.stringify({ v: 1, items: store.items, days: store.days, set: store.set }))); savedTo('account'); }
  catch (e) { dirty = true; savedTo('browser'); if (e && e.code === 'invalid_argument') ref = null; }
  writing = false;
  if (dirty && ref) saveTimer = setTimeout(push, 15000);
}
function savedTo(where) {
  $('saved').textContent = where === 'account' ? 'Progress is saved to your Claude account, so it follows you to other devices.' : 'Progress is saved in this browser.';
}
try {
  const s = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (s) { visitedHere = true; Object.assign(store.set, s.set); store.items = s.items || {}; store.days = s.days || {}; }
} catch (e) { /* start empty */ }
savedTo('browser');
(async () => {
  try {
    if (!window.claude || !window.claude.use) return;
    const [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
    const uid = user && await user.id();
    if (!db || !uid) return;
    ref = db.doc('data/users/' + uid + '/progress');
    let first = true;
    ref.onSnapshot(snap => {
      const data = snap.exists ? snap.data() : null;
      const newer = merge(data);
      if (first && data && data.set && !visitedHere) { Object.assign(store.set, data.set); fillForm(); }
      if (data) first = false;
      if (!snap.metadata.fromCache) {
        if (!refReady) { refReady = true; savedTo('account'); if (newer) { dirty = true; push(); } }
      }
      saveLocal();
      if (view === 'home') drawHome();
    }, () => { ref = null; savedTo('browser'); });
  } catch (e) { savedTo('browser'); }
})();

/* ---------- Names ---------- */
const set = store.set;
const bassOn = () => set.inst === 'bass';
const accHTML = a => a ? `<span class="acc">${a > 0 ? '♯' : '♭'}</span>` : '';
function nameHTML(m, o) {                                    // letter, optionally with its octave number
  const s = D.spell(m, bassOn());
  return D.LETTERS[set.names][s.li] + accHTML(s.acc) + (o && !bassOn() ? s.oct : '');
}
const nameText = (m, o) => { const s = D.spell(m, bassOn()); return D.LETTERS[set.names][s.li] + (s.acc ? (s.acc > 0 ? '♯' : '♭') : '') + (o && !bassOn() ? s.oct : ''); };
const bigHTML = m => { const s = D.spell(m, bassOn()); return `<span class="big${set.names === 'do' ? ' long' : ''}">${D.LETTERS[set.names][s.li]}${accHTML(s.acc)}${bassOn() ? '' : `<sub>${s.oct}</sub>`}</span>`; };
const secs = t => t.toFixed(1) + ' s';
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/* ---------- Drawing: staff ---------- */
function staffSVG(m) {
  const bass = bassOn(), sp = 10, s = D.spell(m, bass), p = s.step - (bass ? 18 : 30), y = q => -q * sp / 2;
  const top = bass ? -5.6 : set.range === '3' ? -9 : set.range === '2' ? -7 : -6, bot = bass ? 2.6 : 3.6;
  const x = 92, W = 128, out = [];
  for (let i = 0; i < 5; i++) out.push(`<line x1="4" x2="${W - 4}" y1="${-i * sp}" y2="${-i * sp}"/>`);
  for (let q = -2; q >= p; q -= 2) out.push(`<line x1="${x - 11}" x2="${x + 11}" y1="${y(q)}" y2="${y(q)}"/>`);
  for (let q = 10; q <= p; q += 2) out.push(`<line x1="${x - 11}" x2="${x + 11}" y1="${y(q)}" y2="${y(q)}"/>`);
  const down = p >= 4, sx = down ? x - 5.9 : x + 5.9, len = 3.5 * sp;
  const head = `<ellipse cx="${x}" cy="${y(p)}" rx="6.7" ry="4.6" transform="rotate(-20 ${x} ${y(p)})" fill="currentColor"/>
    <line x1="${sx}" x2="${sx}" y1="${y(p) + (down ? 1.5 : -1.5)}" y2="${y(p) + (down ? len : -len)}" stroke-width="1.5"/>`;
  const acc = s.acc ? `<text x="${x - 12}" y="${y(p) + 4.6}" text-anchor="end" font-size="34" dominant-baseline="alphabetic">${s.acc > 0 ? '♯' : '♭'}</text>` : '';
  const clef = `<text x="8" y="${bass ? -4 : 0}" font-size="40">${bass ? '𝄢' : '𝄞'}</text>`;
  return `<svg viewBox="0 ${top * sp} ${W} ${(bot - top) * sp}" role="img" aria-label="Note on the ${bass ? 'bass' : 'treble'} staff" style="font-family:var(--music)">
    <g stroke="currentColor" stroke-width="1">${out.join('')}${head}</g><g fill="currentColor">${clef}${acc}</g></svg>`;
}

/* ---------- Drawing: keyboards ---------- */
let clipN = 0;
function drawKeys(host, o) {
  const b = D.board(set.inst, +set.range), up = o.up && b.type !== 'bass', pad = b.type === 'button' ? 26 : 4;
  const W = up ? b.B : b.A, H = up ? b.A : b.B, g = [];
  b.keys.forEach((k, i) => {
    const m = k.m, dark = b.type !== 'bass' && !k.white, f = !k.extra && o.fill ? o.fill(k) : null;
    const cls = ['k', dark && 'dark', k.extra && 'extra', f && f.v > 0 && (f.v >= 0.7 ? 'done' : 'learn')].filter(Boolean).join(' ');
    const label = `<text class="${o.names ? '' : 'q'}${f && f.v > 0.45 ? ' over' : ''}" `;
    const nm = b.type === 'bass' ? nameHTMLsvg(k.pc + 48) : nameHTMLsvg(m);
    let shape, txt, fill = '';
    if (b.type === 'piano') {
      const [x, y, w, h] = up ? [k.b, k.a, k.h, k.w] : [k.a, k.b, k.w, k.h];
      shape = `<rect class="face" x="${x + 1}" y="${y + 1}" width="${w - 2}" height="${h - 2}" rx="4"/>`;
      if (f && f.v > 0) fill = up ? `<rect class="fill" x="${x + w * (1 - f.v) + 2}" y="${y + 2}" width="${w * f.v - 4}" height="${h - 4}" rx="3"/>` : `<rect class="fill" x="${x + 2}" y="${y + h * (1 - f.v) + 2}" width="${w - 4}" height="${h * f.v - 4}" rx="3"/>`;
      txt = up ? `${label}x="${x + w - 17}" y="${y + h / 2 + 5}">${nm}</text>` : `${label}x="${x + w / 2}" y="${y + h - 13}">${nm}</text>`;
    } else {
      const [x, y] = up ? [k.b, k.a] : [k.a, k.b], id = 'c' + (++clipN);
      shape = `<circle class="face" cx="${x}" cy="${y}" r="${k.r}"/>`;
      if (f && f.v > 0) fill = `<clipPath id="${id}"><circle cx="${x}" cy="${y}" r="${k.r - 2}"/></clipPath><rect class="fill" clip-path="url(#${id})" x="${x - k.r}" y="${y + k.r - 2 * k.r * f.v}" width="${2 * k.r}" height="${2 * k.r * f.v}"/>`;
      txt = `${label}x="${x}" y="${y + 5}">${nm}</text>`;
    }
    g.push(`<g class="${cls}" data-i="${i}">${shape}${fill}${txt}</g>`);
  });
  if (b.type === 'button') [3, 2, 1].forEach((r, i) => { const q = 26 + i * 52; g.push(up ? `<text class="rowno" x="${q}" y="-8">${r}</text>` : `<text class="rowno" x="-13" y="${q + 5}">${r}</text>`); });
  const vb = up ? `0 ${-pad} ${W} ${H + pad + 4}` : `${-pad} -2 ${W + pad + 4} ${H + 4}`;
  host.innerHTML = `<svg class="${b.type} ${set.names}" viewBox="${vb}" role="group" aria-label="Keyboard" style="${up ? '' : `min-width:${Math.round(b.A * (o.min || 0.62))}px`}">${g.join('')}</svg>`;
  const els = [...host.querySelectorAll('.k')];
  const find = m => els.filter(e => { const k = b.keys[+e.dataset.i]; return b.type === 'bass' ? !k.extra && k.pc === D.mod(m, 12) : k.m === m; });
  const note = e => { const k = b.keys[+e.target.closest('.k').dataset.i]; return b.type === 'bass' ? k.pc + 48 : k.m; };
  if (o.press) els.forEach(e => {
    e.addEventListener('pointerdown', ev => { ev.preventDefault(); o.press(note(ev)); });
  });
  return {
    mark(m, c) { find(m).forEach(e => { e.classList.add(c); }); },
    clear(...c) { els.forEach(e => e.classList.remove(...c)); },
    show(m) { const e = find(m)[0], s = host; if (e && s.scrollWidth > s.clientWidth + 4) { const r = e.getBoundingClientRect(), q = s.getBoundingClientRect(); s.scrollLeft += r.left + r.width / 2 - q.left - q.width / 2; } }
  };
}
const nameHTMLsvg = m => { const s = D.spell(m, bassOn()); return D.LETTERS[set.names][s.li] + (s.acc ? `<tspan class="acc" dy="-4">${s.acc > 0 ? '♯' : '♭'}</tspan>` : ''); };

/* ---------- Home ---------- */
let view = 'home', homeKeys = null;
const turn = () => set.inst === 'bass' ? 'flat' : innerWidth < 760 ? 'flat' : (set.turn || (set.inst === 'piano' ? 'flat' : 'up'));
function fillForm() {
  ['inst', 'prompt', 'start', 'range', 'len', 'names'].forEach(n => { const e = $(`${n}-${set[n]}`); if (e) e.checked = true; });
  $('turn-' + (set.turn || (set.inst === 'piano' ? 'flat' : 'up'))).checked = true;
  $('acc').checked = set.acc; $('any').checked = set.any; $('goal').value = set.goal;
}
const INST_NOTE = {
  c: c => c + ' sits in row 1, at the outer edge. On a five-row instrument, use the three main rows: the other two repeat them.',
  b: c => c + ' sits in row 3, by the bellows. On a five-row instrument, use the three outer rows: the other two repeat them.',
  piano: () => 'Right-hand piano keyboard.',
  bass: () => 'The main bass row. The microphone hears which note sounds, so it cannot tell a main bass from the same note in the counterbass row.'
};
const itemsFor = m => { const o = set.prompt === 'mix' ? ['s', 'n'] : [set.prompt === 'name' ? 'n' : 's']; return o.map(p => store.items[`${set.inst}_${p}_${m}`]); };
const midiOfKey = (k, ms) => k.m != null ? k.m : ms.find(m => D.mod(m, 12) === k.pc);
function drawHome() {
  const ids = D.deck(deckSet()), today = D.dayNo(Date.now()), ms = [...new Set(ids.map(id => D.parse(id).m))];
  $('instNote').textContent = INST_NOTE[set.inst](D.LETTERS[set.names][0]);
  const span = (a, b) => D.LETTERS[set.names][a[0]] + a[1] + ' to ' + D.LETTERS[set.names][b[0]] + b[1];
  $('range2T').textContent = span([4, 3], [0, 6]); $('range3T').textContent = span([3, 3], [4, 6]);
  $('startNote').textContent = set.start === 'zero' ? 'Best if you are starting from nothing.' : 'Best if you know some notes. The ones you already have are skipped in seconds.';
  $('rangeSet').classList.toggle('hide', bassOn()); $('turnSet').classList.toggle('hide', bassOn()); $('anyL').classList.toggle('hide', bassOn());
  $('goalV').textContent = secs(+set.goal);
  let fl = 0, le = 0, due = 0;
  ids.forEach(id => { const it = store.items[id]; if (!it || !it.st) return; if (it.st === D.REVIEW) { fl++; if (it.due <= today) due++; } else le++; });
  $('tally').innerHTML = `<div class="f"><i></i><b>${fl}</b> fluent</div><div class="l"><i></i><b>${le}</b> in training</div><div><i></i><b>${ids.length - fl - le}</b> to go</div>${due ? `<div><b>${due}</b> due for review</div>` : ''}`;
  const str = m => { const a = itemsFor(m).map(D.strength); return a.reduce((x, y) => x + y, 0) / a.length; };
  homeKeys = drawKeys($('mapKeys'), { names: true, min: 0.86, fill: k => { const m = midiOfKey(k, ms); return m != null && ms.includes(m) ? { v: str(m) } : { v: 0 }; }, press: m => info(bassOn() ? ms.find(x => D.mod(x, 12) === D.mod(m, 12)) : m) });
  const fresh = ids.filter(id => !store.items[id] || !store.items[id].st).slice(0, 4);
  $('keyInfo').innerHTML = fresh.length ? `${fl + le ? 'Next new' : 'You start with'}: <b>${fresh.map(id => nameHTML(D.parse(id).m, true)).join(', ')}</b>. Tap a key to see how that note is doing.` : 'Every note here has been introduced. Tap a key to see how it is doing.';
}
const deckSet = () => ({ ...set, range: +set.range });
function info(m) {
  homeKeys.clear('sel'); homeKeys.mark(m, 'sel');
  const its = itemsFor(m).filter(i => i && i.st), today = D.dayNo(Date.now());
  const inDeck = D.deck(deckSet()).some(id => D.parse(id).m === m);
  let s = `<b>${nameHTML(m, true)}</b>: `;
  if (!inDeck) s += 'outside the notes you chose.';
  else if (!its.length) s += 'not started yet.';
  else {
    const i = its.sort((a, b) => D.strength(a) - D.strength(b))[0], d = i.due - today;
    s += i.st === D.LEARN ? `in training, ${i.sk} of 3 in a row` : `fluent, back ${d <= 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}`;
    if (i.rt) s += `, usually ${secs(i.rt)}`;
    if (i.lp) s += `, missed ${i.lp} times`.replace('1 times', 'once');
    s += '.';
  }
  $('keyInfo').innerHTML = s;
}
$('setup').addEventListener('submit', e => e.preventDefault());
$('setup').addEventListener('change', e => {
  const t = e.target;
  if (t.type === 'radio') set[t.name] = t.value;
  else if (t.id === 'acc' || t.id === 'any') set[t.id] = t.checked;
  else if (t.id === 'goal') set.goal = +t.value;
  if (t.name === 'inst') { set.turn = ''; fillForm(); }
  $('msg').textContent = '';
  save(); drawHome();
});
$('goal').addEventListener('input', e => { $('goalV').textContent = secs(+e.target.value); });
$('reset').onclick = () => { $('reset').classList.add('hide'); $('resetAsk').classList.remove('hide'); };
$('resetNo').onclick = () => { $('reset').classList.remove('hide'); $('resetAsk').classList.add('hide'); };
$('resetYes').onclick = () => {                               // blank entries, not deletions, so an older copy cannot bring them back
  Object.keys(store.items).filter(id => id.startsWith(set.inst + '_')).forEach(id => { store.items[id] = { st: 0, sk: 0, rt: 0, ok: 0, n: 0, lp: 0, S: 0, D: 5, last: Date.now(), due: 0 }; });
  $('resetNo').onclick(); save(true); drawHome();
};
function go(v) { view = v; ['home', 'stage', 'done'].forEach(x => $(x).classList.toggle('hide', x !== v)); scrollTo(0, 0); }

/* ---------- Sound in and out ---------- */
let AC = null;
const audio = () => { AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if (AC.state === 'suspended') AC.resume(); return AC; };
const mic = { on: false, stream: null, an: null, src: null, buf: null, amb: 0.01, level: 0, raw: null };
async function micStart() {
  audio();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { name: 'Missing' };
  const st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  mic.stream = st; mic.src = AC.createMediaStreamSource(st); mic.an = AC.createAnalyser();
  mic.an.fftSize = bassOn() ? 16384 : 8192; mic.src.connect(mic.an);
  mic.buf = new Float32Array(mic.an.fftSize); mic.amb = 0.01; mic.on = true;
  st.getTracks().forEach(t => { t.onended = () => { if (mic.stream === st) { finish(); $('msg').textContent = 'The microphone was disconnected. Plug it back in and start again.'; } }; });
  try { mic.lock = await navigator.wakeLock.request('screen'); } catch (e) { /* the screen may dim */ }
}
function micStop() {
  if (mic.stream) mic.stream.getTracks().forEach(t => { t.onended = null; t.stop(); });
  try { mic.src && mic.src.disconnect(); } catch (e) { /* gone already */ }
  try { mic.lock && mic.lock.release(); } catch (e) { /* gone already */ }
  mic.on = false; mic.stream = mic.lock = null;
}
/* One look at the microphone: the pitch as a fractional note number, or null when nothing clear is sounding. */
function micRead() {
  mic.an.getFloatTimeDomainData(mic.buf);
  const x = mic.buf, tail = x.subarray(x.length - 2048), rms = D.rmsOf(tail);
  mic.level = rms;
  mic.amb = rms < mic.amb ? rms * 0.2 + mic.amb * 0.8 : mic.amb * 1.0004;    // creeps up slowly, drops quickly
  const gate = D.clamp(mic.amb * 3, 0.003, 0.02);
  if (rms < gate) return null;
  const r = bassOn() ? D.detectBass(x, AC.sampleRate) : D.detectTreble(x, AC.sampleRate);
  return r && r.clarity > 0.7 ? r.midi : null;
}
function beep(m) {                                            // two slightly detuned reeds, only when playing on screen
  const c = audio(), t = c.currentTime, g = c.createGain(), f = c.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = 2600; g.connect(f); f.connect(c.destination);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.03); g.gain.setValueAtTime(0.09, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.45);
  [-4, 5].forEach(d => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = D.hz(m); o.detune.value = d; o.connect(g); o.start(t); o.stop(t + 0.5); });
}

/* ---------- Practice ---------- */
let S = null, Q = null, keys = null, loop = 0;
const track = new D.Tracker();
const say = h => { $('say').innerHTML = h; }, cue = h => { $('cue').innerHTML = h; }, lamp = s => { $('stage').dataset.state = s; };
const blank = '<span class="empty"></span>';

async function start(useMic) {
  $('msg').textContent = '';
  if (useMic) {
    try { sessionStorage.setItem('drill.asked', Date.now()); } catch (e) { /* fine */ }
    $('startMic').disabled = true;
    try { await micStart(); }
    catch (e) {
      $('msg').textContent = e && e.name === 'NotFoundError' ? 'No microphone found. Connect one, or play on screen.'
        : e && (e.name === 'NotReadableError' || e.name === 'AbortError') ? 'Another program is using the microphone. Close it and try again.'
        : 'This page has no access to the microphone. If you see a request, allow it and press Start again. If nothing appears, open this page in Chrome or Edge, or play on screen.';
      return;
    } finally { $('startMic').disabled = false; }
    try { sessionStorage.removeItem('drill.asked'); } catch (e) { /* fine */ }
  }
  const coach = new D.Coach({ ids: D.deck(deckSet()), items: store.items, goal: +set.goal, probe: set.start === 'some' });
  S = { coach, mic: useMic, active: 0, len: +set.len * 60e3, log: [], shift: 0, tune: 0, paused: false, phase: 'play', tick: performance.now() };
  go('stage');
  layKeys();
  track.reset(); mic.raw = null;
  $('heard').classList.toggle('hide', !useMic); $('showMe').classList.remove('hide');
  $('pause').textContent = 'Pause'; $('score').textContent = '';
  clearInterval(loop); loop = setInterval(tick, 25);
  if (useMic) calibrate(); else next();
}

function layKeys() {
  const t = turn();
  $('stage').dataset.turn = t;
  keys = drawKeys($('keys'), { up: t === 'up', press: m => { if (!S.mic) beep(m); if (!S.paused && Q && S.phase === 'play') played(D.judge(m, 1e3, Q.m, judging()), m, performance.now()); } });
}
addEventListener('resize', () => {                             // a phone turned on its side in the middle of a session
  if (!S || view !== 'stage' || turn() === $('stage').dataset.turn) return;
  layKeys();
  const m = S.phase === 'cal' ? (bassOn() ? 48 : 60) : Q && Q.hint === 2 && !Q.over ? Q.m : null;
  if (m != null) { keys.mark(m, 'target'); keys.show(m); }
});

/* Middle C first. It tells us two things: how far this register sounds from the written note, and how the reeds are tuned. */
function calibrate() {
  S.phase = 'cal'; S.heardRaw = []; Q = null;
  const m = bassOn() ? 48 : 60;
  lamp('teach'); say(bassOn() ? `First, hold the ${nameHTML(m)} bass` : `First, hold middle ${nameHTML(m)}`);
  $('ask').innerHTML = staffSVG(m); $('ans').innerHTML = bigHTML(m);
  cue(D.keyPlace(m, set.inst, x => nameHTML(x)).replace(/^./, c => c.toUpperCase()) + (bassOn() ? '. This sets the page to your tuning.' : '. This sets the page to your register and tuning. One reed (the clarinet switch) is heard best.'));
  $('fuse').style.transform = 'scaleX(0)'; $('showMe').classList.add('hide');
  keys.clear('target', 'played', 'hit'); keys.mark(m, 'target'); keys.show(m);
}
function calStep(now) {
  const n = track.note;
  if (n == null) { S.heardRaw = []; return; }
  if (S.heardNote !== n) { S.heardNote = n; S.heardRaw = []; }
  if (mic.raw != null) S.heardRaw.push(mic.raw);
  const held = track.held(now), isC = D.mod(n, 12) === 0;
  $('fuse').style.transform = `scaleX(${isC ? Math.min(1, held / 700) : 0})`;
  if (!isC) { if (held > 350) say(`That sounds like ${nameHTML(n)}. Look for ${nameHTML(60)}.`); return; }
  if (held > 150) say('That is it. Keep holding.');
  if (held < 700 || S.heardRaw.length < 8) return;
  const raw = [...S.heardRaw].sort((a, b) => a - b)[S.heardRaw.length >> 1], home = bassOn() ? 48 : 60;
  S.shift = Math.round((raw - home) / 12) * 12; S.tune = raw - home - S.shift;
  const o = S.shift / 12, id = S.coach.ids[0];
  lamp('right'); keys.clear('target'); keys.mark(home, 'hit');
  say('Got it.');
  cue(bassOn() ? 'Now let go. The first note follows.' : o ? `Your register sounds ${Math.abs(o) === 1 ? 'an octave' : 'two octaves'} ${o < 0 ? 'lower' : 'higher'} than written. The page now allows for that.` : 'Your register sounds as written.');
  if (S.coach.st(id) === D.NEW && D.parse(id).m === home) { S.coach.answer(id, { kind: 'teach' }, Date.now()); save(); }
  S.phase = 'wait';
  setTimeout(() => { if (S && view === 'stage') { S.phase = 'play'; track.reset(); S.after = home; next(); } }, 1500);
}

function next() {
  if (!S) return;
  if (S.len && S.active >= S.len) return finish();
  const c = S.coach.next(Date.now());
  if (!c) return finish();
  const p = D.parse(c.id), G = +set.goal;
  /* When help arrives. Staff: first the letter, then the key. Letter: straight to the key. */
  const t1 = p.p === 's' ? Math.max(4, 2 * G) : Infinity, t2 = p.p === 's' ? Math.max(7, 3.5 * G) : Math.max(5, 2.5 * G);
  Q = { ...c, m: p.m, p: p.p, t0: performance.now(), t1: t1 * 1e3, t2: t2 * 1e3, el: 0, hint: 0, fail: false, played: null, over: false,
        ignore: S.after != null ? S.after : track.note };
  S.after = null;
  keys.clear('target', 'played', 'hit');
  $('ask').innerHTML = Q.p === 's' ? staffSVG(Q.m) : bigHTML(Q.m); $('ans').innerHTML = blank; cue('');
  $('showMe').classList.toggle('hide', c.kind === 'teach');
  if (c.kind === 'teach') { lamp('teach'); say(`New note: ${nameHTML(Q.m, true)}. Play it.`); reveal(); }
  else { lamp('wait'); say(c.kind === 'probe' ? 'New note. Do you know it already?' : 'Play this note'); }
  score();
}
const judging = () => ({ anyOctave: set.any || bassOn() });
const answerHTML = () => Q.p === 's' ? bigHTML(Q.m) : staffSVG(Q.m);
function reveal() {
  Q.hint = 2; $('ans').innerHTML = answerHTML(); keys.mark(Q.m, 'target'); keys.show(Q.m);
  const where = D.keyPlace(Q.m, set.inst, x => nameHTML(x)), place = D.staffPlace(Q.m, bassOn());
  cue(`Keyboard: ${where}.<br>Staff: ${place}.`);
  $('fuse').style.transform = 'scaleX(0)';
}
function showMe() {
  if (!S || S.paused || !Q || Q.over || Q.hint === 2 || S.phase !== 'play') return;
  Q.fail = true; lamp('teach'); say(`This is ${nameHTML(Q.m, true)}. Play it now.`); reveal();
}

/* Note m was played and judged v ('right', 'octave' or 'wrong'). at = when it began to sound. */
function played(v, m, at) {
  if (!Q || Q.over) return;
  if (v === 'right') return right(at);
  if (v === 'octave') {
    /* Playing the very same note again means "no, this is the one": the register was changed, so follow it. */
    if (S.mic && Q.oct === m) { S.shift += m - Q.m; track.reset(); S.moved = true; return right(at); }
    Q.oct = m;
    say(`Right note, wrong octave. Go ${Q.m > m ? 'higher' : 'lower'}.`);
    if (S.mic) cue('Changed the register? Then play the same note again and the page will follow.');
    return;
  }
  keys.clear('played'); keys.mark(m, 'played');
  if (Q.kind === 'teach') { say(`That is ${nameHTML(m)}. Look for ${nameHTML(Q.m)}.`); return; }
  if (!Q.fail) { Q.fail = true; Q.played = m; }
  else if (Q.played == null) Q.played = m;
  lamp('wrong'); say(`You played ${nameHTML(m)}. This is ${nameHTML(Q.m)}: play it now.`); reveal();
}
function right(at) {
  Q.over = true;
  const ok = Q.kind !== 'teach' && !Q.fail, rt = Math.max(0.2, (Q.el - Math.max(0, performance.now() - at)) / 1000);
  keys.clear('target', 'played'); keys.mark(Q.m, 'hit'); $('ans').innerHTML = answerHTML();
  const pid = Q.played == null ? null : S.coach.ids.find(id => { const p = D.parse(id); return p.p === Q.p && (bassOn() ? D.mod(p.m - Q.played, 12) === 0 : p.m === Q.played); });
  const ev = S.coach.answer(Q.id, { kind: Q.kind, ok, rt, played: pid }, Date.now());
  if (Q.kind !== 'teach') {
    S.log.push({ m: Q.m, ok, rt, played: Q.played });
    const d = D.dayNo(Date.now()); store.days[d] = (store.days[d] || 0) + 1;
  }
  save();
  lamp('right');
  const nm = nameHTML(Q.m, true);
  if (Q.kind === 'teach') { say(`Yes, that is ${nm}.`); cue('It comes back in a moment, without the help.'); }
  else if (!ok) { say(`Yes, ${nm}.`); cue('You will see it again shortly.'); }
  else {
    say(`Yes. ${secs(rt)}`);
    cue(S.moved ? 'The page now follows your new register.' : ev === 'fluent' ? `${nm} is fluent now. It comes back tomorrow.` : ev === 'known' ? `You already know ${nm}. Moving on.` : rt > 2 * set.goal ? 'Right, but slow. It will come round again.' : '');
  }
  S.moved = false;
  score();
  const mine = S;
  setTimeout(() => { if (S === mine && view === 'stage') { S.due = true; if (!S.paused) { S.due = false; next(); } } }, Q.kind === 'teach' ? 900 : ok ? (ev ? 1100 : 480) : 1000);
}
function score() {
  const f = S.coach.fluent.length, a = S.log.length;
  $('score').innerHTML = a ? `${plural(a, 'answer')}${f ? `, <b>${f} newly fluent</b>` : ''}` : '';
}

function tick() {
  if (!S || view !== 'stage') return;
  const now = performance.now(), dt = Math.min(200, now - S.tick); S.tick = now;
  if (S.mic && mic.on) {
    const raw = mic.raw = micRead();
    const n = raw == null ? null : S.phase === 'cal' ? Math.round(raw) : Math.round(raw - S.shift - S.tune);
    track.feed(now, n);
    $('lvl').firstElementChild.style.transform = `scale(${D.clamp(Math.log10(mic.level / 0.002 + 1) / 2, 0, 1)})`;
    $('heardN').innerHTML = track.note == null ? 'Listening' : `Hearing ${nameHTML(track.note, S.phase !== 'cal')}`;
    if (S.phase === 'cal') return void calStep(now);
  }
  const left = S.len ? Math.max(0, S.len - S.active) : S.active;
  $('clock').textContent = `${Math.floor(left / 6e4)}:${String(Math.floor(left / 1e3) % 60).padStart(2, '0')}`;
  if (S.phase !== 'play' || !Q) return;
  if (S.paused) { if (S.paused === 'idle' && S.mic && !document.hidden && track.held(now) > 350) pause(false); return; }
  S.active += dt;
  if (Q.over) return;
  Q.el += dt;
  if (S.mic) {
    /* The last note may still be ringing. It counts again only after a real gap or a different note. */
    Q.quiet = track.note == null ? (Q.quiet || 0) + dt : 0;
    if (track.note == null ? Q.quiet > 120 : track.note !== Q.ignore) Q.ignore = null;
    /* Nobody reacts within a quarter of a second: a wrong note that begins sooner still belongs to the last card. */
    if (track.note != null && track.since - Q.t0 < 250 && D.judge(track.note, 1e3, Q.m, judging()) !== 'right') Q.ignore = track.note;
    if (Q.ignore == null && track.note != null) {
      const v = D.judge(track.note, track.held(now), Q.m, judging());
      if (v) { const note = track.note; played(v, note, track.since); if (v !== 'right' && track.note === note) Q.ignore = note; if (Q.over) return; }
    }
  }
  if (Q.hint < 2) {
    const end = Q.hint === 0 && Q.t1 < Infinity ? Q.t1 : Q.t2, from = Q.hint === 1 ? Q.t1 : 0;
    $('fuse').style.transform = `scaleX(${D.clamp(1 - (Q.el - from) / (end - from), 0, 1)})`;
    if (Q.el >= Q.t2) showMe();
    else if (Q.hint === 0 && Q.el >= Q.t1) { Q.hint = 1; Q.fail = true; lamp('teach'); say(`It is ${nameHTML(Q.m, true)}. Where is that?`); $('ans').innerHTML = answerHTML(); }
  } else if (Q.el > 45e3) pause('idle');
}
function pause(how) {
  if (!S || S.phase !== 'play') return;
  S.paused = how;
  $('pause').textContent = how ? 'Carry on' : 'Pause';
  if (how) { S.kept = [$('say').innerHTML, $('stage').dataset.state]; lamp('wait'); say(how === 'idle' && S.mic ? 'Paused. Play any note to carry on.' : 'Paused.'); }
  else { if (S.kept) { say(S.kept[0]); lamp(S.kept[1]); } if (Q) { Q.ignore = track.note; if (!Q.over && Q.hint === 2) Q.el = 0; } if (S.due) { S.due = false; next(); } }
}
$('pause').onclick = () => pause(S && S.paused ? false : 'hand');
$('showMe').onclick = showMe;
$('finish').onclick = () => finish();
addEventListener('keydown', e => {
  if (view !== 'stage' || e.target.closest('button')) return;
  if (e.key === ' ') { e.preventDefault(); showMe(); }
  if (e.key === 'Escape') pause(S && S.paused ? false : 'hand');
});
document.addEventListener('visibilitychange', () => { if (document.hidden && S && view === 'stage' && S.phase === 'play' && !S.paused) pause('idle'); if (document.hidden && dirty) push(); });

/* ---------- Summary ---------- */
const median = a => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; };
function finish() {
  clearInterval(loop); micStop();
  if (!S) return;
  const s = S; S = null; Q = null; save(true);
  if (!s.log.length) { go('home'); drawHome(); return; }
  const ok = s.log.filter(x => x.ok), f = [...new Set(s.coach.fluent)], names = f.map(id => nameHTML(D.parse(id).m, true));
  $('doneH').innerHTML = names.length === 1 ? `${names[0]} is fluent now` : names.length ? `${names.length} more notes are fluent` : s.coach.fresh.length ? `${plural(s.coach.fresh.length, 'new note')} in training` : 'Practice done';
  const third = Math.floor(ok.length / 3), a = median(ok.slice(0, third).map(x => x.rt)), b = median(ok.slice(-third).map(x => x.rt));
  const facts = [[s.log.length, 'answers'], [Math.round(100 * ok.length / s.log.length) + '%', 'right first time'], [ok.length ? secs(median(ok.map(x => x.rt))) : 'None yet', 'typical answer']];
  if (third >= 4 && Math.abs(a - b) >= 0.2) facts.push([`${a.toFixed(1)} to ${secs(b)}`, 'start to end']);
  $('facts').innerHTML = facts.map(([n, t]) => `<div><b>${n}</b><span>${t}</span></div>`).join('');
  const mix = {}, miss = {};
  s.log.forEach(x => { if (x.ok) return; miss[x.m] = (miss[x.m] || 0) + 1; if (x.played != null) { const k = x.m + '>' + x.played; mix[k] = (mix[k] || 0) + 1; } });
  const li = Object.entries(miss).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([m, n]) => {
    const w = Object.entries(mix).filter(([k]) => k.startsWith(m + '>')).sort((x, y) => y[1] - x[1])[0];
    return `<li><b>${nameHTML(+m, true)}</b> missed ${n === 1 ? 'once' : n + ' times'}${w ? `, played ${nameHTML(+w[0].split('>')[1], true)} instead` : ', ran out of time'}</li>`;
  });
  $('watch').innerHTML = li.length ? `<h3>Notes to watch</h3><ul>${li.join('')}</ul>` : '';
  const today = D.dayNo(Date.now()), n = s.coach.ids.filter(id => { const it = store.items[id]; return it && (it.st === D.LEARN || (it.st === D.REVIEW && it.due <= today + 1)); }).length;
  $('nextUp').textContent = n ? `${plural(n, 'note')} will be waiting tomorrow. A short session then does more than a longer one now.` : 'Nothing is due tomorrow. New notes are ready whenever you are.';
  lastMic = s.mic;
  go('done');
}
let lastMic = true;
$('again').onclick = () => { go('home'); drawHome(); start(lastMic); };
$('back').onclick = () => { go('home'); drawHome(); };
$('startMic').onclick = () => start(true);
$('startTap').onclick = () => start(false);

/* ---------- Go ---------- */
fillForm(); drawHome();
try {                                                         // allowing the microphone reloads the page once
  const t = +sessionStorage.getItem('drill.asked');
  if (t && Date.now() - t < 9e4) $('msg').textContent = 'If you have just allowed the microphone, press Start and listen again.';
  sessionStorage.removeItem('drill.asked');
} catch (e) { /* fine */ }
})();
