/* Accordion note drill: everything that is not user interface.
   1. Pitch detection   2. Note tracking   3. Notes, decks and keyboards   4. The coach (what to ask next) */
(function (root) {
'use strict';

const hz = m => 440 * Math.pow(2, (m - 69) / 12);
const toMidi = f => 69 + 12 * Math.log2(f / 440);
const mod = (a, n) => ((a % n) + n) % n;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

/* ---------- 1. Pitch detection ----------
   YIN: find the shortest shift at which the waveform matches itself.
   The right hand of an Etude has two reeds at the same pitch, so the period is the note itself. */
function yin(x, sr, fMin, fMax) {
  const N = x.length;
  const tMin = Math.max(2, Math.floor(sr / fMax));
  const tMax = Math.min(Math.floor(sr / fMin), (N >> 1));
  const W = N - tMax - 1;
  const d = new Float32Array(tMax + 2);
  d[0] = 1;
  let run = 0;
  for (let tau = 1; tau <= tMax + 1; tau++) {
    let s = 0;
    for (let j = 0; j < W; j++) { const q = x[j] - x[j + tau]; s += q * q; }
    run += s;
    d[tau] = run > 0 ? s * tau / run : 1;
  }
  /* The depth of a dip between two samples. High notes last only 15 to 40 samples per period, so the
     true dip usually falls between them and the nearest sample alone would look too shallow. */
  const dip = t => { const a = d[t - 1], b = d[t], c = d[t + 1], den = a + c - 2 * b; return den > 0 ? Math.max(0, b - (a - c) * (a - c) / (8 * den)) : b; };
  /* The first dip that is about as deep as the deepest one. Two or three periods fit a note as well as one does,
     so in a noisy room the deepest dip alone would often land an octave or more too low. */
  let least = 0.32, best = -1;
  for (let tau = tMin; tau <= tMax; tau++) if (d[tau] <= d[tau - 1] && d[tau] < d[tau + 1]) least = Math.min(least, dip(tau));
  if (least >= 0.32) return null;
  const enough = Math.max(0.16, least + 0.1);
  for (let tau = tMin; tau <= tMax; tau++) if (d[tau] <= d[tau - 1] && d[tau] < d[tau + 1] && dip(tau) < enough) { best = tau; break; }
  let t0 = best;
  if (best > 1 && best <= tMax) {
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a + c - 2 * b;
    if (den > 0) t0 = best + clamp((a - c) / (2 * den), -1, 1);
  }
  return { f: sr / t0, clarity: 1 - dip(best) };
}
function rmsOf(x) { let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; return Math.sqrt(e / x.length); }

/* Right hand: the newest ~64 ms are enough down to F2 and keep the reaction time honest. */
function detectTreble(x, sr) {
  const n = Math.min(x.length, Math.round(sr * 0.064));
  const r = yin(x.subarray(x.length - n), sr, 75, 3600);
  return r && { midi: toMidi(r.f), clarity: r.clarity };
}
/* Left hand: basses sound in several octaves at once, so only the letter is reported.
   The signal is smoothed and thinned out four times, which keeps the long periods cheap. */
function detectBass(x, sr) {
  const q = Math.max(1, Math.round(sr / 12000));
  const n = Math.min(x.length, Math.round(sr * 0.17));
  const from = x.length - n, m = Math.floor((n - 2 * q) / q);
  const y = new Float32Array(m);
  for (let i = 0; i < m; i++) {
    let s = 0;
    for (let a = 0; a < q; a++) for (let b = 0; b < q; b++) s += x[from + i * q + a + b];
    y[i] = s / (q * q);
  }
  const r = yin(y, sr / q, 30, 700);
  return r && { midi: toMidi(r.f), clarity: r.clarity };
}

/* ---------- 2. Note tracking ----------
   Turns a stream of pitch frames into "this note, sounding since then".
   One stray frame does not break a note; a real change needs two frames in a row.
   A jump of exactly an octave needs six: reeds an octave apart beat against each other, and for a few
   frames at a time the upper one can drown the lower. */
class Tracker {
  constructor() { this.reset(); }
  reset() { this.note = null; this.since = 0; this.alt = null; this.altSince = 0; this.altN = 0; this.miss = 0; }
  feed(t, n) {
    if (n == null) {
      if (this.note != null && ++this.miss >= 3) { this.note = null; this.alt = null; }
      return this;
    }
    this.miss = 0;
    if (n === this.note) { this.alt = null; return this; }
    if (this.note == null) { this.note = n; this.since = t; return this; }
    if (n !== this.alt) { this.alt = n; this.altSince = t; this.altN = 1; return this; }
    if (++this.altN >= (mod(n - this.note, 12) === 0 ? 6 : 2)) { this.note = n; this.since = this.altSince; this.alt = null; }
    return this;
  }
  held(t) { return this.note == null ? 0 : t - this.since; }
}
/* A matching note is believed quickly. A wrong one has to be held longer, so a finger brushing
   the neighbouring button on the way does not count as a mistake. Times in ms. */
const HOLD = { right: 90, octave: 260, wrong: 230 };
function judge(note, held, target, o) {
  if (note == null) return null;
  if (note === target) return held >= HOLD.right ? 'right' : null;
  if (mod(note - target, 12) === 0) {
    if (o && o.anyOctave) return held >= HOLD.right ? 'right' : null;
    return held >= HOLD.octave ? 'octave' : null;
  }
  return held >= HOLD.wrong ? 'wrong' : null;
}

/* ---------- 3. Notes, decks and keyboards ---------- */
const SPELL = [[0, 0], [0, 1], [1, 0], [2, -1], [2, 0], [3, 0], [3, 1], [4, 0], [4, 1], [5, 0], [6, -1], [6, 0]];
const SPELL_BASS = [[0, 0], [1, -1], [1, 0], [2, -1], [2, 0], [3, 0], [3, 1], [4, 0], [5, -1], [5, 0], [6, -1], [6, 0]];
const LETTERS = { abc: ['C', 'D', 'E', 'F', 'G', 'A', 'B'], do: ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Si'] };
const isNatural = m => [0, 2, 4, 5, 7, 9, 11].includes(mod(m, 12));

function spell(m, bass) {
  const [li, acc] = (bass ? SPELL_BASS : SPELL)[mod(m, 12)];
  const oct = Math.floor(m / 12) - 1;
  return { li, acc, oct, step: oct * 7 + li };
}
/* Where the note sits on its staff, in words. */
function staffPlace(m, bass) {
  const o = ottava(m, bass);
  if (o) return `${staffPlace(m - 12 * o)}, and the ${o > 0 ? '8va' : '8vb'} sign makes it an octave ${o > 0 ? 'higher' : 'lower'}`;
  const p = spell(m, bass).step - (bass ? 18 : 30);          // 0 = bottom line
  if (p >= 0 && p <= 8) return p % 2 ? `${nth((p + 1) / 2)} space from the bottom` : `${nth(p / 2 + 1)} line from the bottom`;
  const up = p > 8, k = up ? p - 8 : -p, lines = Math.floor(k / 2), side = up ? 'above' : 'below';
  if (k === 1) return `just ${side} the staff`;
  if (k % 2 === 0) return lines === 1 ? `on the 1st extra line ${side} the staff` : `on the ${nth(lines)} extra line ${side} the staff`;
  return `just ${side} the ${nth(lines)} extra line`;
}

/* Order of introduction: landmarks first (middle C, the G the clef curls round, the E and C that
   frame them), then the gaps between, then outwards, then sharps and flats in the same order. */
const NAT = [60, 67, 64, 72, 62, 65, 69, 71, 74, 76, 77, 79, 57, 59, 55, 81, 83, 84, 53, 86, 88, 89, 91, 52, 93, 50, 95, 48, 96, 47, 98, 100];
const ACC = [66, 70, 63, 61, 68, 78, 75, 73, 58, 80, 82, 56, 85, 87, 54, 90, 51, 92, 49, 94, 46, 97, 99];
const RANGE = { 1: [60, 72], 2: [55, 84], 3: [53, 91], 4: [46, 100] };
/* The far ends of the right hand are printed an octave nearer the staff, under 8va (high) or over 8vb (low). */
const ottava = (m, bass) => bass ? 0 : m > 91 ? 1 : m < 53 ? -1 : 0;
/* Left hand, main bass row, outwards from the marked C button: C G F D B♭ A E♭ E A♭ B D♭ F♯.
   Written between E♭2 and D3, the lower half of the bass staff, where bass notes are printed. */
const BASS = [48, 43, 41, 50, 46, 45, 39, 40, 44, 47, 49, 42];
const FIFTHS = [1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6];       // D♭ A♭ E♭ B♭ F C G D A E B F♯

function deck(set) {
  /* Left hand: the chosen rows one after another, main basses first. A second letter in the card's id names the row
     (c chords, h helpers); main basses have none, so progress from before there was a choice still counts. */
  let ms;
  if (set.inst === 'bass') {
    const notes = BASS.filter(m => set.tone !== 'white' || isNatural(m));
    ms = ['m', 'c', 'h'].filter(r => set.rows.includes(r)).flatMap(r => notes.map(m => (r === 'm' ? '' : r) + '_' + m));
  } else {
    const [lo, hi] = RANGE[set.range];
    ms = NAT.concat(set.acc ? ACC : []).filter(m => m >= lo && m <= hi).map(m => '_' + m);
  }
  const id = (p, m) => `${set.inst}_${p}${m}`;
  if (set.prompt !== 'mix') return ms.map(m => id(set.prompt === 'name' ? 'n' : 's', m));
  const out = [], tail = [];
  ms.forEach(m => { out.push(id('s', m)); tail.push(id('n', m)); if (tail.length > 2) out.push(tail.shift()); });
  return out.concat(tail);
}
function parse(id) { const [inst, p, m] = id.split('_'); return { inst, p: p[0], row: { c: 'chord', h: 'helper' }[p[1]] || 'main', m: +m, bass: inst === 'bass' }; }

/* The instrument: a Tula Etude bayan. Rows are counted from the bellows on both sides, as Russian bayan schools do.
   Right hand: 55 buttons from A♯2 to E7, B-system. Row 1 has C E♭ F♯ A, row 2 C♯ E G B♭, row 3 D F G♯ B.
   Left hand: the three rows nearest the bellows, which are helper basses, main basses and major chords. Each has
   20 buttons a fifth apart, sharps towards the chin. A helper bass is a major third above the main bass beside it.
   Every button has a place along the keyboard (a) and across it (b, smallest by the bellows). Lying flat, the drawing
   shows the buttons from the front. Upright, it shows them as the player has them, so the left hand is turned round. */
const LOW = 46, HIGH = 100, ACROSS = [26, 78, 130];
const rowOf = m => mod(m, 3) + 1;
function board(inst) {
  const keys = [];
  if (inst === 'bass') {
    for (let i = 0; i < 20; i++) {
      const fifths = i - 8, root = mod(fifths * 7, 12), dup = fifths < -5 || fifths > 6;     // the ends repeat the middle twelve
      ['helper', 'main', 'chord'].forEach((kind, r) => {
        const pc = kind === 'helper' ? mod(root + 4, 12) : root;
        keys.push({ kind, pc, dup, white: isNatural(pc), a: 28 + i * 56 + r * 22, b: ACROSS[r], r: 22 });
      });
    }
    return { type: 'bass', keys, A: 19 * 56 + 44 + 56, B: 156, turned: true };
  }
  for (let m = LOW; m <= HIGH; m++) {
    const row = rowOf(m);
    keys.push({ m, row, white: isNatural(m), a: 28 + 56 * ((m - LOW) / 3 + (row - 2) / 6), b: ACROSS[row - 1], r: 23 });
  }
  return { type: 'button', keys, A: 56 * (HIGH - LOW) / 3 + 56, B: 156 };
}
const nth = n => n + (n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
/* Where the note is on the instrument, in words. name(m) gives a letter. */
function keyPlace(m, inst, name, place) {                    // place = 'helper', 'chord' or 'main' when the row matters
  const pc = mod(m, 12);
  if (inst === 'bass') {
    if (place === 'helper') return `row 1, by the bellows, beside the main bass ${name(48 + mod(pc - 4, 12))}`;
    if (place === 'chord') return `row 3, beside the main bass ${name(m)}`;
    const d = FIFTHS.indexOf(pc) - FIFTHS.indexOf(0);
    return `row 2, ${d ? `${Math.abs(d)} ${d > 0 ? 'up' : 'down'} from ${name(48)}` : '12th from the top, usually a marked button'}${place ? '' : `. The same note is in row 1, beside ${name(48 + mod(pc - 4, 12))}`}`;
  }
  const row = rowOf(m), first = [48, 46, 47][row - 1], mates = [3, 6, 9].map(k => name(m + k)).join(', ');
  return `row ${row}${['', ', by the bellows', ', in the middle', ', outer edge'][row]}, ${nth((m - first) / 3 + 1)} from the top. This row also has ${mates}`;
}

/* ---------- 4. The coach ----------
   Inside a session: a missed note returns after two others, and each correct answer widens the gap.
   A note counts as fluent after three correct answers in a row, the last within the speed goal.
   Across days: FSRS, the scheduling model Anki uses, with the grade read from accuracy and speed. */
const W = [0.4872, 1.4003, 3.7145, 13.8206, 5.1618, 1.2298, 0.8975, 0.031, 1.6474, 0.1367, 1.0461, 2.1072, 0.0793, 0.3246, 1.587, 0.2272, 2.8755];
const recallAt = (days, S) => Math.pow(1 + (19 / 81) * days / S, -0.5);
function fsrs(S, D, days, grade) {
  const R = recallAt(Math.max(0, days), S);
  const D2 = clamp(W[7] * W[4] + (1 - W[7]) * (D - W[6] * (grade - 3)), 1, 10);
  if (grade === 1) return { D: D2, S: Math.min(S, Math.max(0.4, W[11] * Math.pow(D, -W[12]) * (Math.pow(S + 1, W[13]) - 1) * Math.exp(W[14] * (1 - R)))) };
  const gain = Math.exp(W[8]) * (11 - D) * Math.pow(S, -W[9]) * (Math.exp(W[10] * (1 - R)) - 1) * (grade === 2 ? W[15] : 1) * (grade === 4 ? W[16] : 1);
  return { D: D2, S: Math.min(60, S * (1 + gain)) };
}
const DAY = 864e5;
/* Days turn over at 4 in the morning, so a late session still belongs to the evening. */
const dayNo = t => Math.floor((t - new Date(t).getTimezoneOffset() * 6e4 - 4 * 36e5) / DAY);

const GAP = [2, 4, 7, 11, 15];
const NEW = 0, LEARN = 1, REVIEW = 2;
class Coach {
  constructor({ ids, items, goal, probe }) {
    this.ids = ids; this.items = items; this.goal = goal; this.probe = probe;
    this.n = 0; this.at = new Map(); this.soon = new Map(); this.prev = null; this.lastNew = -9;
    this.fresh = []; this.fluent = [];
  }
  get(id) { return this.items[id] || (this.items[id] = { st: NEW, sk: 0, rt: 0, ok: 0, n: 0, lp: 0, S: 0, D: 5, last: 0, due: 0 }); }
  st(id) { const i = this.items[id]; return i ? i.st : NEW; }
  isDue(id, now) { const i = this.items[id]; return !!i && (i.st === LEARN || (i.st === REVIEW && i.due <= dayNo(now))); }
  upcoming(k) { return this.ids.filter(id => this.st(id) === NEW).slice(0, k); }

  next(now) {
    let best = null, bs = -1, learning = 0, shaky = 0;
    for (const id of this.ids) {
      const it = this.items[id];
      if (!it || it.st === NEW) continue;
      if (it.st === LEARN) { learning++; if (it.sk < 2) shaky++; }
      if (id === this.prev) continue;
      const N = this.at.has(id) ? this.n - this.at.get(id) : 24;
      let s;
      if (it.st === LEARN) s = N / GAP[Math.min(it.sk, 4)] * clamp((it.rt || this.goal) / this.goal, 0.85, 1.35);
      else if (it.due <= dayNo(now)) s = 1.05 + 0.4 * (1 - recallAt((now - it.last) / DAY, Math.max(0.3, it.S)));
      else s = 0.45 * Math.min(1, N / 24) + 0.15 * clamp(it.rt / this.goal - 0.6, 0, 1);
      if (this.soon.has(id) && this.n >= this.soon.get(id)) s = Math.max(s, 1.5);
      if (s > bs) { bs = s; best = id; }
    }
    const room = learning < 3 || (learning < 5 && shaky < 2);
    const fresh = this.ids.find(id => this.st(id) === NEW);
    if (fresh && (!best || (room && bs < 1 && this.n - this.lastNew >= 3))) return { id: fresh, kind: this.probe ? 'probe' : 'teach' };
    if (!best) best = this.prev;
    return best ? { id: best, kind: 'ask' } : null;
  }

  /* r = { kind, ok, rt (seconds), played (id of the note played by mistake) }. ok means right first time, with no hint. */
  answer(id, r, now) {
    const it = this.get(id), today = dayNo(now), wasNew = it.st === NEW;
    let event = null;
    if (wasNew) { this.lastNew = this.n; this.fresh.push(id); }
    if (r.kind === 'teach') { it.st = LEARN; it.sk = 0; }
    else {
      it.n++;
      if (r.ok) {
        it.ok++; it.sk++;
        it.rt = it.rt ? it.rt * 0.5 + r.rt * 0.5 : r.rt;
        if (wasNew && r.rt <= 2 * this.goal) {                // knew it already
          it.st = REVIEW; it.sk = 3; it.S = W[2]; it.D = 4; it.due = today + 4; event = 'known';
        } else if (wasNew) { it.st = LEARN; it.sk = 1; }
        else if (it.st === LEARN && ((it.sk >= 3 && r.rt <= this.goal) || it.sk >= 6)) {
          it.st = REVIEW; it.S = Math.max(1, it.S || 0); it.D = clamp(4.5 + it.lp * 0.5, 1, 9); it.due = today + Math.max(1, Math.round(it.S)); event = 'fluent';
        } else if (it.st === REVIEW && it.due <= today) {
          const g = r.rt > 2 * this.goal ? 2 : r.rt < 0.5 * this.goal ? 4 : 3;
          Object.assign(it, fsrs(Math.max(0.3, it.S), it.D, (now - it.last) / DAY, g));
          it.due = today + Math.max(1, Math.round(it.S)); event = 'kept';
        }
      } else {
        if (!wasNew) it.lp++;
        if (it.st === REVIEW) { if (it.due <= today) Object.assign(it, fsrs(Math.max(0.3, it.S), it.D, (now - it.last) / DAY, 1)); else it.S = Math.max(0.5, it.S * 0.5); event = 'slipped'; }
        it.st = LEARN; it.sk = 0;
        /* Mixed two notes up: bring the other one back soon as well, so they are told apart side by side. */
        if (r.played && this.st(r.played) !== NEW) { this.soon.set(r.played, this.n + 2); this.soon.set(id, this.n + 3); }
      }
    }
    if (event === 'fluent' || event === 'known') this.fluent.push(id);
    if (this.soon.has(id) && this.soon.get(id) <= this.n) this.soon.delete(id);
    it.last = now;
    this.at.set(id, this.n); this.prev = id; this.n++;
    return event;
  }
}
/* 0 = not started, up to 1 = fluent and holding for weeks. For the coloured keyboard. */
function strength(it) {
  if (!it || !it.st) return 0;
  if (it.st === LEARN) return 0.12 + 0.16 * Math.min(3, it.sk);
  return 0.75 + 0.25 * clamp(Math.log(Math.max(1, it.S)) / Math.log(30), 0, 1);
}

root.Drill = { hz, toMidi, mod, clamp, rmsOf, detectTreble, detectBass, Tracker, judge, HOLD, LETTERS, spell, isNatural, staffPlace, ottava, deck, parse, board, keyPlace,
  Coach, strength, dayNo, fsrs, recallAt, NEW, LEARN, REVIEW, FIFTHS };
})(typeof window !== 'undefined' ? window : globalThis);
