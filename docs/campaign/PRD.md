# PRD: The Banisher, a single-player campaign prototype

Status: prototype in progress. Written 24 December 2026.
Research: [RESEARCH.md](RESEARCH.md). Tickets: `.scratch/campaign/issues/`.

## Problem Statement

Lucid Dreaming is a good card game with no world around it. You press a button and a dream starts; nobody tells you whose dream it is or why it matters. Players who like stories, places and characters have nothing to hold on to, and every run draws from the same people and places.

## Solution

A single-player campaign that starts in a small, modern Egyptian riverside town at night, painted like _The Starry Night_. You play the banisher, a man in his thirties who enters other people's dreams. You walk the town in third person, meet two people who cannot sleep, hear what troubles them, and enter their dreams. Each dream is a normal Lucid Dreaming game played with that person's own cards. Wake them at peace and their night is over.

## User Stories

1. As a player, I want to start the campaign from the title screen, so that I can find it without instructions.
2. As a player, I want to control the banisher in third person with keyboard and mouse, so that exploring feels like a modern 3D game.
3. As a player on a touch screen, I want a thumb stick and drag-to-look, so that I can still explore.
4. As a player, I want the town to look painted, with visible brush strokes on walls, ground, sky and people, so that it belongs with the card art.
5. As a player, I want a moving Van Gogh night sky over the streets, so that the theme is present wherever I look up.
6. As a player, I want strokes to stay on surfaces when I move, so that the world feels solid and not filtered.
7. As a player, I want crisp faces, signs and silhouettes, so that the paint never turns into blur.
8. As an Egyptian player, I want a town I recognise as modern Egypt, so that I am not shown pyramids and camels.
9. As an Arabic reader, I want signs with correct, joined Arabic, so that the town is believable.
10. As a player, I want patients to stand out at a distance, so that I know where to go.
11. As a player, I want a clear prompt when I can talk to someone, so that I do not have to guess.
12. As a player, I want to talk with each patient and choose what to ask, so that I understand the fear before I meet it.
13. As a player, I want to be unable to enter a dream before talking, so that the story comes first.
14. As a player, I want falling asleep to feel like a passage from the town into the dream, so that the two halves are one game.
15. As a player, I want each patient's dream to contain cards that exist nowhere else, so that the dream is about them.
16. As a player, I want each patient's worst fear to have its own name, art and effect, so that the final threat is personal.
17. As a player, I want the rules I already know to work inside a patient's dream, so that nothing has to be relearned.
18. As a new player, I want to be offered the Guided Tutorial before my first patient, so that I am not lost.
19. As a player, I want to return to the town after a dream and find the patient changed if I helped them, so that my result matters.
20. As a player, I want to retry a dream that ended badly without penalty, so that a loss is not a wall.
21. As a player, I want to leave a dream and return to the town, so that I am never stuck.
22. As a player, I want to visit the patients in either order, so that the town feels open.
23. As a player, I want my progress kept when I close the page, so that I can return later.
24. As a player, I want to see what a patient dreams of while they tell me, so that I know what I am asked to walk into.
25. As a player, I want a short ending when both patients are healed, so that the prototype has a finish.
26. As a player, I want to start the campaign again, so that I can replay it.
27. As a player, I want music, ambience and effects to follow me between town and dream, each with its own volume, so that I stay in control.
28. As a player without WebGL, or who prefers less motion, I want a plain list of patients, so that I can still play every dream.
29. As a keyboard-only player, I want to reach every dialogue choice and button, so that I can finish the campaign without a mouse.
30. As a base-game player, I want the existing modes to be exactly as they were, so that the campaign costs me nothing. (Later change: every place now has ambience, and a refused click a soft knock. The rules are untouched.)
31. As a developer, I want the story, movement and cards to run in tests without a browser, so that I can change them safely.
32. As a developer, I want to add a third patient as data, cards and one position in the town, so that the campaign can grow.
33. As a player, I want to carry one of the patient's memories into their dream, so that what they told me matters there.
34. As a player, I want the dream to take place somewhere the patient described, so that the talk and the cards are one story.
35. As a player, I want the results and the patient to answer what happened in the dream, so that waking means something.
36. As a player, I want a dream to wait for me when the page closes, so that I never lose one by accident.

## The Two Patients

| | Mariam Adel | Ustaz Kamal Mansour |
| --- | --- | --- |
| Who | 29, night-shift pharmacist | 64, retired geography teacher |
| Where | Doorway of the 24-hour pharmacy | The ahwa, beside an empty chair |
| Fear | Handing over the wrong box | Being forgotten |
| Tone | Too much at once | Absence |
| Hands over | A ring of pharmacy keys | A glass of tea |
| Final threat | **The Wrong Name**: when it appears, choose 1 ready ability to rest 1 | **The Empty Chair**: when it appears, the highest bright memory here fades by 3 |

### Unique cards (14 each, 28 in total)

The deck stays at 58 cards. Each unique card takes the place of a base card of the same kind and value.

| Kind | Mariam | Kamal |
| --- | --- | --- |
| Bright memories (4) | the Child Who Got Better, Tea Before Sunrise, your Sister's Voice Note, your First White Coat | A Student Says Hello, Chalk On your Sleeves, the Class Trip Up The Nile, A Call From Abroad |
| Dark memories (4) | the Box You Didn't Check, Twelve Hours Standing, the Shaking Hand, the Sharp Word You Regret | the Unanswered Register, the Silent Black Phone, your Last School Bell, the Face You Can't Place |
| Ally (1) | the Senior Pharmacist (4): every resting ability rests 1 round less | the Ahwagy Who Remembers (4): look at every card in the locked room and bring 1 into the scene, or none |
| Enemies (2) | the Melting Prescription (3): the highest bright card here loses 2 and this card gains 2. the Ringing Phone (4): every ability you used this round rests 1 round longer | the Erased Street (4): lowers the highest bright card here by 1 for each dark card here. the Unlabelled Map (3): the highest bright card here loses half its value |
| Bright place (1, replaces Heaven) | the Pharmacy At Dawn: on arrival, you may send 1 dark card here farthest from you | the Ahwa Of Stars: on arrival, the highest dark card here is halved, or counts 0 with an ally here |
| Dark place (1, replaces Hell) | the Three A.M. Queue: each round here, 1 more card comes for each resting ability, 3 at most | the Silent Classroom: on arrival, the lowest bright card here goes to the locked room, face up; once that room was opened, it goes farthest from you instead |
| Fear (1) | The Wrong Name (15) | The Empty Chair (15) |

Exact text may change if simulation shows a card is broken; the gate is under Testing Decisions.

## Implementation Decisions

### Assumptions made while the user was away (to confirm)

- **"Retrospective camera"** is read as a third-person **perspective** camera behind the hero.
- WASD or arrows walk, Shift hurries, drag or right stick looks, E or Enter talks. On touch: thumb stick, drag, and a button.
- The player stands in the patient's place inside the dream, so shared cards such as "your Mom" still make sense.
- The patient's story sets the memory weights; there is no ranking step in the campaign.
- Waking at peace heals the patient. Troubled or unsure returns to town with a retry and no penalty.
- Dialogue is in English, 6-8 short exchanges per patient.
- The five townspeople, their names, ages, jobs and lines were invented here; an Egyptian Arabic reader should check them with the rest.
- `three` and `@types/three` are added as development dependencies, because the user asked for Three.js.

### Modules

- **Deck list** (`src/game/deck.ts`): the one description of what a dream is built from. Base, expansion and patient dreams each supply one.
- **Patient content** (`src/game/campaign/`): each patient's cards, deck, dialogue and story. No DOM.
- **Campaign progress** (`src/game/campaign/progress.ts`): a pure reducer over _not met, talked, healed_, plus versioned save and load. Bad data starts a new campaign.
- **Town layout and motion** (`src/ui/campaign/`): the street plan, walking, collision, camera and nearest patient, as plain functions with no Three.js.
- **Town** (`src/ui/campaign/town/`): the only folder that imports Three.js, reached through one dynamic import when the town opens. The rest of the app sees only `TownStage`: resume, suspend, focus, speak, settle, play the ending, play a dream, fall asleep, dispose.
- **Campaign screen**: DOM, input, dialogue, and the plain patient list.
- **App**: owns the passage title → town → dream → town → ending. Dreams go through the existing run path.

### Contracts

- Patient cards use ids such as `ally:mariam_senior` and `bmem:kamal_0`. They are not added to the lists that decide what base and expansion dreams deal.
- Patient dreams use base rules. They are never combined with an expansion or the tutorial.
- A patient's dream may be given `carry`, the card id of one of the two memories in the deck's `carry`. It trades places with one of the first three visions. Without it, one of the patient's own cards does. The fear's place and the size of every pile stay as dealt.
- `snapshot.outcome.byFear` says that the fear ended a dream. `howItWent` turns a finished dream into what the results and the town tell.
- No new journal kinds, and the 35 shared effects stay as they are. Campaign sounds have their own list in `src/ui/foley.ts`.
- Saves live under one versioned local-storage key.

### Look

- One pipeline paints everything: strokes anchored to surfaces, a live sky, paint ridges lit from the upper left, an edge filter for crispness.
- `#ffd36a` stays reserved for what the player can act on: patients' markers, prompts and the dream portal. Lamps use ochre and sodium orange.
- No pure black. Night colours recede.
- Paint never carries colour from one object to the next, so signs, faces and railings keep clean edges.
- The town was modelled from concept art and blueprints painted with Nano Banana through gflow. They are kept with their prompts in `docs/campaign/reference/`; `scripts/build-campaign-reference.mjs` paints them again.

### Characters

- The banisher follows the four images the user supplied (`docs/campaign/reference/banisher-*.png`): navy fedora with a gold band, black hair, stubble, navy shirt, star-dotted tie, navy trousers, brown shoes. The coat differs from those images on the user's later request: a belted double-breasted trench coat in plain blue with horn buttons and a camel lining (`banisher-blue-coat.png`), with no Starry Night print.
- Mariam and Kamal are modelled from turnaround and head sheets made the same way.
- Five townspeople, made the same way as the main cast, populate the street: Hamada the ahwagy (20), Umm Karim (56), Sayed the bread carrier (35), Salma the student (19) and Rayyis Idris the felucca captain (66). Each has a stroll of their own with idle stops, and has four short talks that repeat in order.
- Townspeople keep clear of the patients and of the place where the player talks to them, and the prompt there always names the patient. They have no marker, are not on the patient list and save nothing. Their talk is generic on purpose, so it is true at any point of the story.
- Models are built as code with [GeoMeshy](https://github.com/LucasLuchetta/GeoMeshy) (MIT) by `scripts/build-campaign-models.mjs` and shipped as compact files; the paint pipeline then covers them like everything else.

### Told dreams

- When a patient answers what happens when they sleep, the picture leaves the street and shows it, one shot for each line: Mariam's pharmacy with a queue of faceless customers, and Kamal's third-floor classroom. These two closed rooms are only filmed, never walked in.
- They are built on first use, stand apart from the town, and are left out of the picture the rest of the time.
- Six models are new: a school desk, a blackboard, a teacher's table, a register, a medicine box and the faceless customer. Their pictures and measured sizes are in `docs/campaign/reference/views/`.
- The customers have no face, and no label or name in a dream can be read.
- The same rooms, without people, stand behind the board during the patient's dream (`Board.showPlace`). They replace the painted skies and the location's scenery there; the location's tint stays.

### Sound

- Flow Music makes the music. It turns every request into a song, so ambience and effects are synthesised in code instead: free, repeatable, and with no recordings to license.
- Everything sits in one key, D minor, so the notes that introduce each speaker fit whatever is playing.
- A patient's dream has four pieces that follow how it is going: normal, bright ahead, dark ahead, and their fear in the scene.
- Ambience follows the place. In town it follows distance and where the hero faces; asleep, it is silent.
- Three volumes, music, ambience and effects, are kept between visits.
- Nobody can hear a test pass: `scripts/sound-smoke.mjs` measures what the page plays, but the balance and the taste need a person's ears.

### Respect

- No scripture, recitation, call to prayer, or religious interiors. The mosque is an exterior with closed doors, unsigned.
- The banisher is a secular specialist. Conversations and dream entry happen in public, lit places, with permission.

## Testing Decisions

A good test checks what a player or caller can observe, not how the code is arranged. The existing suites are the model: headless dreams for rules (`src/game/*.test.ts`), happy-dom for screens (`src/ui/tutorial-app.test.ts`), and raw DevTools smoke scripts.

- **Deck and cards:** base and expansion results unchanged for fixed seeds; each patient deck has 58 cards with the base value totals; every unique card's effect is exercised; every patient card has art.
- **Balance gate (proposed):** no aborted games, patient win rate within 5 points of base with the simulator's default lookahead policy (the greedy policy is reported beside it, not gated), every new effect seen firing.
- **Progress:** reducer transitions, save round trip, damaged saves.
- **Motion:** walls stop the hero, no spot in the town traps them, the camera stays out of buildings, both patients are reachable from the start.
- **Flow:** title → talk → dream → result → town, using the plain list in happy-dom.
- **Release:** no external requests, no `http(s)://` in the built page, only files in `src/ui/campaign/town/` import Three.js.
- **Seen, not assumed:** screenshots of the town, both patients, and each dream's opening, reviewed at real resolution. `node scripts/town-look.mjs <folder> [<earlier folder>]` photographs the town from seven fixed views at the same minute of the night, measures how bright the faces, floors, walls and shops are, times a frame with and without a graphics card, counts what it draws, and puts two runs side by side.

Targets: 60 frames per second at 1080p on the user's PC; under 25 ms per frame at 1280x720 without a GPU; town visible within 3 seconds of the click.

## Out of Scope

- More than two patients, daytime, interiors to walk in, shops, quests, combat or running from enemies in the town.
- Voice acting, Arabic dialogue.
- Expansion cards inside patient dreams, and difficulty settings for the campaign.
- Tuning for phones beyond a working layout; phones always have the plain list.
- Publishing or releasing the campaign.

## Further Notes

- Every Arabic sign, form of address and both portraits need review by an Egyptian Arabic speaker before anything is released.
- The base deck still contains cards such as The Devil and your Ex. They remain in patient decks for balance; whether they fit this setting is a decision for the user.
- Card art is generated with the Gflow CLI from `assets/campaign-raw/batch.json`.
