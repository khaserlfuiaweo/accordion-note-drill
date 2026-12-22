# Accordion note drill

A web page that teaches you the notes on your accordion. It shows a note, you play it on your own instrument, and it listens through the microphone. How accurately and how fast you answer decides which note comes next.

Works with:

- chromatic button accordion, C-system and B-system
- piano accordion
- left-hand basses (main bass row)
- an on-screen keyboard, if you have no microphone

Note names can be C D E F G or Do Re Mi Fa Sol.

## Run it

The page has no build step and no dependencies. Browsers only allow the microphone on `https://` or `localhost`, so serve the folder:

```
python -m http.server 8000
```

Then open <http://localhost:8000> in Chrome or Edge, press **Start and listen**, and hold middle C when asked. That sets the page to your register and tuning. A single-reed register is heard best.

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

- Pitch detection has been tested with synthesized reed sounds in several registers, not yet with a wide range of real accordions.
- The microphone hears which note sounds, so it cannot tell a main bass from the same note in the counterbass row.

## Credit

Inspired by the listening trainer in [zamashniuk.github.io/accordion](https://zamashniuk.github.io/accordion/). The code here was written separately.
