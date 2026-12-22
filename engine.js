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
   The right hand of an Etude has two reeds at the same pitch, so the period is the note itself.
   limit is how badly the best match may fit, near and floor how close to it an earlier match must come to win. */
function yin(x, sr, fMin, fMax, limit, near, floor) {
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
  let least = limit, best = -1;
  for (let tau = tMin; tau <= tMax; tau++) if (d[tau] <= d[tau - 1] && d[tau] < d[tau + 1]) least = Math.min(least, dip(tau));
  if (least >= limit) return null;
  const enough = Math.max(floor, least + near);
  for (let tau = tMin; tau <= tMax; tau++) if (d[tau] <= d[tau - 1] && d[tau] < d[tau + 1] && dip(tau) < enough) { best = tau; break; }
  if (best < 0 || dip(best) > limit) return null;
  let t0 = best;
  if (best > 1) {
    const a = d[best - 1], b = d[best], c = d[best + 1], den = a + c - 2 * b;
    if (den > 0) t0 = best + clamp((a - c) / (2 * den), -1, 1);
  }
  return toMidi(sr / t0);
}
function rmsOf(x) { let e = 0; for (let i = 0; i < x.length; i++) e += x[i] * x[i]; return Math.sqrt(e / x.length); }

/* Both return the pitch as a fractional note number, or null when nothing clear is sounding.
   Right hand: the newest ~64 ms are enough down to A♯2 and keep the reaction time honest. */
function detectTreble(x, sr) {
  const n = Math.min(x.length, Math.round(sr * 0.064));
  return yin(x.subarray(x.length - n), sr, 75, 3600, 0.3, 0.065, 0.07);
}
/* Left hand: basses sound in several octaves at once, so only the letter is reported. A ready-made chord never repeats
   itself exactly, because its three notes are tempered, and the higher the overtone the worse it fits. So only the sound
   below about 850 Hz is used. What is left repeats at the pitch of the root, for a chord as well as for a bass.
   The filter also makes it safe to keep only every eighth sample. */
function detectBass(x, sr) {
  const q = Math.max(1, Math.round(sr / 6000)), n = Math.min(x.length, Math.round(sr * 0.18)), from = x.length - n, y = new Float32Array(Math.floor(n / q));
  const w = 2 * Math.PI * 850 / sr, al = Math.sin(w) / Math.SQRT2, c = Math.cos(w), b0 = (1 - c) / 2 / (1 + al), a1 = -2 * c / (1 + al), a2 = (1 - al) / (1 + al);
  let x1 = 0, x2 = 0, u1 = 0, u2 = 0, v1 = 0, v2 = 0;
  for (let i = 0; i < n; i++) {
    const s = x[from + i], u = b0 * (s + 2 * x1 + x2) - a1 * u1 - a2 * u2, v = b0 * (u + 2 * u1 + u2) - a1 * v1 - a2 * v2;
    x2 = x1; x1 = s; u2 = u1; u1 = u; v2 = v1; v1 = v;
    if (i % q === q - 1) y[(i - q + 1) / q] = v;
  }
  return yin(y.subarray(Math.round(sr * 0.01 / q)), sr / q, 36, 700, 0.4, 0.06, 0.1);
}
/* How strong one frequency is in the newest 170 ms. */
function power(x, sr, f) {
  const n = Math.min(x.length, Math.round(sr * 0.17)), from = x.length - n, c = 2 * Math.cos(2 * Math.PI * f / sr);
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const t = x[from + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))) + c * a - b; b = a; a = t; }
  return (a * a + b * b - c * a * b) / (n * n);
}
/* The overtones a button makes. Left hand: a bass has reeds in several octaves from F1 to E2 up, a chord three notes from G3 up. */
const overtones = (f, n) => Array.from({ length: n }, (_, k) => (k + 1) * f);
const bassTones = (m, off, n) => overtones(hz(29 + mod(m - 5, 12) + off), n || 8);
const chordTones = (m, off, n) => [0, 4, 7].flatMap(d => overtones(hz(55 + mod(m + d - 7, 12) + off), n || 2));
/* Is note m sounding as well as the note that was heard? Looks only at overtones the heard note cannot explain. This tells
   two buttons pressed together from a wrong one, and an octave misheard from an octave misplayed.
   off = tuning in semitones, row = 'right' for the right hand, or the row on the left hand. */
function alsoSounds(x, sr, m, heard, off, row) {
  const right = row === 'right', low = f => f < 3000, most = list => Math.max(0, ...list.map(f => power(x, sr, f))), h = hz(heard + off);
  const mine = right ? overtones(hz(m + off), 8) : row === 'chord' ? chordTones(m, off) : bassTones(m, off);
  const its = right ? overtones(h, Math.ceil(3000 / h)) : bassTones(heard, off, 70).concat(chordTones(heard, off, 8));
  /* Two neighbouring buttons together repeat like a much lower note that nobody plays. Two in one row, a minor third apart,
     are its fifth and sixth overtone; two a whole tone apart come close to its third. Then the overtones below are missing. */
  const under = right && { 19: 2, 28: 4, 31: 4 }[m - heard];
  if (under) return most(its.slice(0, under)) < 0.05 * power(x, sr, hz(m + off));
  return most(mine.filter(f => low(f) && its.every(g => Math.abs(f - g) > 13))) > 0.05 * most(its.filter((f, i) => i < 8 && low(f)));
}
/* Left hand: how much of the sound lies in the two lowest octaves of a bass, in dB. A chord has nothing down there. */
function lowShare(x, sr, m, off) {
  const b = bassTones(m, off), sum = list => list.reduce((s, f) => s + power(x, sr, f), 1e-12);
  return 10 * Math.log10(sum(b.slice(0, 2)) / sum(b.slice(2).concat(chordTones(m, off))));
}
/* 'bass', 'chord' or, when in doubt, null. ref = what the same microphone made of the C bass at the start. Small
   microphones lose the deepest basses, so for those below C more has to be missing before it is called a chord. */
function bassOrChord(x, sr, m, off, ref) {
  if (ref == null || ref < -24) return null;
  const share = lowShare(x, sr, m, off), deeper = Math.max(0, 7 - mod(m - 5, 12)) / 12;      // octaves below C
  return share > ref - 14 ? 'bass' : share < ref - 26 - 12 * deeper ? 'chord' : null;
}

/* ---------- 2. Note tracking ----------
   Turns a stream of pitch frames into "this note, sounding since then".
   One stray frame does not break a note; a real change needs two frames in a row.
   A jump of exactly an octave needs six: reeds an octave apart beat against each other, and for a few
   frames at a time the upper one can drown the lower. */
class Tracker {
  constructor() { this.reset(); }
  reset() { this.note = null; this.since = 0; this.alt = null; this.altSince = 0; this.altN = 0; this.miss = 0; this.last = []; }
  feed(t, raw) {                                             // raw = fractional note number, or null
    const n = raw == null ? null : Math.round(raw);
    if (n != null) { this.last.push([t, raw]); if (this.last.length > 24) this.last.shift(); }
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
  /* A reed holds its pitch. A voice slides about, so talking is not taken for playing. */
  steady(t, ms, within) {
    const a = this.last.filter(x => x[0] >= t - ms && Math.round(x[1]) === this.note).map(x => x[1]);
    return a.length > 1 && Math.max(...a) - Math.min(...a) < within;
  }
}
/* A matching note is believed quickly. A wrong one has to be held longer, so a finger brushing
   the neighbouring button on the way does not count as a mistake. On the left hand the page listens to a longer slice
   of sound, which stretches such a brush, so it waits longer. Times in ms. */
const HOLD = { right: 90, octave: 260, wrong: 230, wrongLeft: 340 };
function judge(note, held, target, o) {
  if (note == null) return null;
  if (note === target) return held >= HOLD.right ? 'right' : null;
  if (mod(note - target, 12) === 0) {
    if (o && o.anyOctave) return held >= HOLD.right ? 'right' : null;
    return held >= HOLD.octave ? 'octave' : null;
  }
  return held >= (o && o.left ? HOLD.wrongLeft : HOLD.wrong) ? 'wrong' : null;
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
/* Where a note is written. Right hand: the far ends stand an octave nearer the staff, under 8va (high) or over 8vb (low).
   Left hand, the way accordion music does it: basses in the lower half of the staff, D♭2 to C3, and a ready-made chord
   as one note in the upper half, D3 to D♭4, with an M for major over it. A helper bass has a short line under it.
   The octave on paper is only a convention there: a left-hand button sounds in several octaves at once. */
const ottava = (m, bass) => bass ? 0 : m > 91 ? 1 : m < 53 ? -1 : 0;
const written = (m, bass, row) => !bass ? m - 12 * ottava(m) : row !== 'chord' ? (m > 48 ? m - 12 : m) : m === 50 ? m : m + 12;
/* The same place in words. */
function staffPlace(m, bass, row) {
  const o = ottava(m, bass), extra = o ? `, and the ${o > 0 ? '8va' : '8vb'} sign makes it an octave ${o > 0 ? 'higher' : 'lower'}`
    : !bass ? '' : row === 'chord' ? ', with an M for major' : row === 'helper' ? ', with a short line under it' : '';
  return linePlace(spell(written(m, bass, row), bass).step - (bass ? 18 : 30)) + extra;
}
function linePlace(p) {                                      // 0 = bottom line, 1 = the space above it
  if (p >= 0 && p <= 8) return p % 2 ? `${nth((p + 1) / 2)} space from the bottom` : `${nth(p / 2 + 1)} line from the bottom`;
  const up = p > 8, k = up ? p - 8 : -p, lines = Math.floor(k / 2), side = up ? 'above' : 'below';
  if (k === 1) return `just ${side} the staff`;
  if (k % 2 === 0) return lines === 1 ? `on the 1st extra line ${side} the staff` : `on the ${nth(lines)} extra line ${side} the staff`;
  return `just ${side} the ${nth(lines)} extra line`;
}

/* Right hand, in teaching order. Counted in 1,086 European folk songs (Essen collection), moved into the keys a bayan
   course starts with: C, G, F and D major, A, E and D minor. First the octave from middle C, landmarks leading (middle C,
   the G the clef curls round, high C), because one firm note makes its neighbours easier to place. Then whatever opens up
   the most songs next, so B♭ and F♯ join early. With 12 notes, 84 % of those melodies can be played whole in one of those
   keys, against 66 % if every sharp and flat waited until the white buttons were done. The far ends come last. */
const ORDER = [60, 67, 72, 64, 69, 62, 71, 65, 74, 70, 76, 77, 66, 59, 57, 79, 55, 68, 81, 73, 61, 78, 83, 84, 63, 75, 58, 82, 80, 56,   // G3 to C6
  53, 86, 54, 88, 85, 89, 91, 87, 90,                                       // on to F3 and G6
  52, 50, 48, 93, 95, 96, 47, 51, 49, 94, 92, 46, 98, 97, 99, 100];         // on to A♯2 and E7
const RANGE = { 1: [60, 72], 2: [55, 84], 3: [53, 91], 4: [46, 100] };
/* Left hand, by the same songs-first rule (bass notes under 1,021 folk tunes with chords, Nottingham collection). C, then
   G and F, which together accompany a song in C, then D A E B♭ B. The last four are rare: F♯ E♭ A♭ D♭. */
const BASS = [48, 43, 41, 50, 45, 40, 46, 47, 42, 39, 44, 49];
/* A chord is taught right after its bass, because they are played in turn. A helper bass is a major third above the main
   bass it sits beside, so helpers follow the order of those: E beside C, B beside G, A beside F. They start fourth. */
const ROWS = { m: { notes: BASS, lag: 0 }, c: { notes: BASS, lag: 0.5 }, h: { notes: BASS.map(m => 39 + mod(m + 4 - 39, 12)), lag: 2.75 } };
const FIFTHS = [1, 8, 3, 10, 5, 0, 7, 2, 9, 4, 11, 6];       // D♭ A♭ E♭ B♭ F C G D A E B F♯

function deck(set) {
  /* A second letter in the id of a left-hand card names the row (c chords, h helpers). Main basses have none, so
     progress from before there was a choice still counts. */
  let ms;
  if (set.inst === 'bass') {
    ms = [...set.rows].flatMap(r => ROWS[r].notes.filter(m => set.tone !== 'white' || isNatural(m)).map((m, i) => ({ id: (r === 'm' ? '' : r) + '_' + m, at: i + ROWS[r].lag })))
      .sort((a, b) => a.at - b.at).map(x => x.id);
  } else {
    const [lo, hi] = RANGE[set.range];
    ms = ORDER.filter(m => m >= lo && m <= hi && (set.acc || isNatural(m))).map(m => '_' + m);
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
   Every button has a place along the keyboard (a) and across it (b, smallest by the bellows). Both hands are drawn from
   the front, the side the buttons are on, as in bayan books: any other left and right would be a mirror image. */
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
    return { type: 'bass', keys, A: 19 * 56 + 44 + 56, B: 156 };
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
    let best = null, bs = -99, learning = 0, shaky = 0;
    const last = this.prev && parse(this.prev).m;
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
      /* The same note on another card (its name after its staff, its chord after its bass) would only repeat the answer
         that is still on screen, so it waits unless nothing else is there. */
      if (parse(id).m === last) s -= 10;
      if (s > bs) { bs = s; best = id; }
    }
    const room = learning < 3 || (learning < 5 && shaky < 2);
    const fresh = this.ids.find(id => this.st(id) === NEW);
    if (fresh && (!best || (room && bs < 1 && this.n - this.lastNew >= 3 && parse(fresh).m !== last))) return { id: fresh, kind: this.probe ? 'probe' : 'teach' };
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

root.Drill = { hz, toMidi, mod, clamp, rmsOf, detectTreble, detectBass, alsoSounds, lowShare, bassOrChord, Tracker, judge, HOLD, LETTERS, spell, isNatural, staffPlace, ottava, written, deck, parse, board, keyPlace,
  Coach, strength, dayNo, fsrs, recallAt, NEW, LEARN, REVIEW, FIFTHS };
})(typeof window !== 'undefined' ? window : globalThis);
