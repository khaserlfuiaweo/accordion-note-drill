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

The layout follows the published figures and photos of the Etude-205M2. That model has two more chord rows on the left (minor and seventh), which the page does not show.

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

- Pitch detection has been tested with synthesized reed sounds, not yet with a real Etude.
- The microphone hears which note sounds, so it cannot tell a main bass from the same note among the helper basses, or from the chord button beside it.

## Credit

Inspired by the listening trainer in [zamashniuk.github.io/accordion](https://zamashniuk.github.io/accordion/). The code here was written separately.
