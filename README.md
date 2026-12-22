# Accordion note drill

A web page that teaches you the notes on a Tula Etude bayan (Тула, «Этюд»), a Russian button accordion. It shows a note, you play it on your own instrument, and it listens through the microphone. How accurately and how fast you answer decides which note comes next.

Note names can be C D E F G or Do Re Mi Fa Sol. Without a microphone, you can play on the screen.

## The keyboard it teaches

Rows are counted from the bellows on both sides, as Russian bayan schools do.

| | Row 1, by the bellows | Row 2 | Row 3 |
| --- | --- | --- | --- |
| Right hand, 55 buttons, A♯2 to E7 | C E♭ F♯ A | C♯ E G B♭ | D F G♯ B |
| Left hand, 20 buttons a row | helper basses | main basses | major chords |

The right-hand layout is the B-system. On the left, neighbouring buttons in a row are a fifth apart, with sharps towards the chin. You choose which rows to practise, and whether to include the black buttons.

Both keyboards are drawn from the front, the side the buttons are on, as in bayan books. The zigzag line marks the bellows.

The layout follows the published figures and photos of the Etude-205M2. That model has two more chord rows on the left (minor and seventh), which the page does not show.

Left-hand notes are written the usual accordion way. Basses are in the lower half of the staff. A ready-made chord is a single note in the upper half, with an **M** for major (Russian books write **Б**, and their **М** means minor). A helper bass has a short line under it.

## The order of the notes

The most useful notes come first, counted in real music.

- **Right hand:** 1,086 European folk songs from the [Essen collection](https://github.com/ccarh/essen-folksong-collection), moved into the keys a bayan course starts with (C, G, F and D major, A, E and D minor). The octave from middle C comes first, then whatever opens up the most songs next. After 12 notes you can play the whole melody of 84% of them in one of those keys. If every sharp and flat waited for the white buttons, it would be 66%.
- **Left hand:** 1,021 folk tunes with chords from the [Nottingham collection](https://github.com/jukedeck/nottingham-dataset). C, G and F come first, then D, A, E, B♭ and B. The rare F♯, E♭, A♭ and D♭ come last. Each chord follows its bass, because the two are played in turn. Helper basses follow the order of the main basses beside them.

## Run it

The page has no build step and no dependencies. Browsers only allow the microphone on `https://` or `localhost`, so serve the folder:

```
python -m http.server 8000
```

Then open <http://localhost:8000> in Chrome or Edge, press **Start and listen**, and hold middle C when asked. That sets the page to your tuning.

## How it picks the next note

- **Every card is a test.** If you hesitate, the name appears, then the key lights up.
- **Speed is the grade.** A note counts as fluent after three correct answers in a row, the last within the speed goal (2.5 seconds unless you change it).
- **Gaps adapt.** A missed note returns after about two others. Each correct answer widens the gap. Two notes you mix up are asked close together.
- **New notes wait.** Only three to five notes are in training at once.
- **Days, not minutes.** Fluent notes come back the next day, then at intervals set by FSRS, the scheduling model Anki uses.

The idea of spacing by each learner's accuracy and speed comes from [Mettler, Massey and Kellman (2016)](https://pmc.ncbi.nlm.nih.gov/articles/PMC6028005). The exact gaps are tuned by hand for this drill.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Page and styles |
| `engine.js` | Pitch detection, note tracking, keyboard layouts and the scheduler. No interface code |
| `app.js` | Interface, microphone, saving |

Progress is saved in the browser. When the page runs as a Claude artifact, it is saved to the viewer's account instead.

## Known limits

- The listening has been tested with a simulated player, using synthetic reeds and recorded accordion notes in quiet, noisy and echoing rooms and through small microphones. It has not been tested with a real Etude yet.
- The microphone cannot tell a main bass from the same note among the helper basses. It can usually tell a bass from a chord, unless it picks up very little low sound.
- Hold each note until the screen turns green. A press shorter than about a quarter of a second may be missed.

## Credit

Inspired by the listening trainer in [zamashniuk.github.io/accordion](https://zamashniuk.github.io/accordion/). The code here was written separately.
