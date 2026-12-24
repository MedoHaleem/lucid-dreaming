import type { WakingOutcome } from "../types";
import type { TownspersonId } from "./townspeople";

export const PATIENT_IDS = ["mariam", "kamal"] as const;
export type PatientId = (typeof PATIENT_IDS)[number];
export const isPatient = (who: string | null): who is PatientId => (PATIENT_IDS as readonly (string | null)[]).includes(who);

export type Speaker = PatientId | TownspersonId | "banisher" | "narrator";

/** Something heard, and in town also seen, as a line begins. */
export type LineSound = "keys" | "tea" | "sits" | "company" | "glasses" | "farewell";

/** How a patient's dream ended, as the town tells it: by the score, or by the fear reaching the memory. */
export type WakingScene = WakingOutcome | "fear";

export interface StoryLine {
  who: Speaker;
  text: string;
  sound?: LineSound;
}

export interface StoryQuestion {
  id: string;
  ask: string;
  answer: readonly StoryLine[];
}

/** Everything a patient says. Card content lives in the patient's deck. */
export interface PatientStory {
  id: PatientId;
  name: string;
  role: string;
  place: string;
  /** What they hand over to open the dream. */
  keepsake: string;
  /** One line for the patient list before the first talk. */
  rumour: string;
  opening: readonly StoryLine[];
  questions: readonly StoryQuestion[];
  /** Permission and the keepsake; after these the dream can be entered. */
  consent: readonly StoryLine[];
  /** The banisher asks to carry one good memory, and they name the two in their deck's `carry`. Heard before every dream. */
  offer: readonly StoryLine[];
  /** Back in town, by how the dream ended. */
  waking: Record<WakingScene, readonly StoryLine[]>;
  /** Talking again before the dream has been won. */
  again: readonly StoryLine[];
  healed: readonly StoryLine[];
}

const says = (who: Speaker) => (text: string, sound?: LineSound): StoryLine => (sound ? { who, text, sound } : { who, text });
const mariam = says("mariam");
const kamal = says("kamal");
const banisher = says("banisher");
const narrator = says("narrator");

const MARIAM: PatientStory = {
  id: "mariam",
  name: "Mariam Adel",
  role: "Night-shift pharmacist, 29",
  place: "The all-night pharmacy",
  keepsake: "the night keys",
  rumour: "She checks every label three times under the lamp, then watches the street as if waiting for a box to come back.",
  opening: [
    narrator("A young pharmacist stands in her doorway, half in the white light and half in the street."),
    mariam("We're open. If you need something, come inside out of the damp."),
    mariam("Wait. Trench coat, stars on the tie. My sister really did write to you."),
    banisher("Twice, Doctora. She said you haven't slept through a morning in months."),
    mariam("She talks too much. Come in—the street's quiet, the kettle's on, and I'm too tired to be proud."),
  ],
  questions: [
    {
      id: "dream",
      ask: "What happens when you sleep?",
      answer: [
        mariam("I'm right back at this counter. Same shelves, same white light, except the queue goes out into the dark."),
        mariam("I check a box three times. Name, strength, dose. Then I pass it over, and the label changes in their hand."),
        banisher("Changes to what?"),
        mariam("I never see. They walk out before I can call them back, and I wake up reaching over the glass."),
      ],
    },
    {
      id: "start",
      ask: "When did this start?",
      answer: [
        mariam("October, after a double shift. I gave an older man fifty milligrams instead of twenty-five."),
        mariam("He caught it before he took one. Brought the box back after breakfast and thanked me for changing it."),
        banisher("Nobody was hurt, then."),
        mariam("Try telling my hands that. Now I read shampoo bottles twice in the shower just to be sure."),
      ],
    },
    {
      id: "help",
      ask: "What helps on a long shift?",
      answer: [
        mariam("My sister's voice notes. Five minutes about her terrible cat, and I remember there's a world outside this shop."),
        mariam("And there was a little boy with a bad fever last winter. Came back in April just to show me how tall he got."),
        banisher("Hold on to him, Doctora. Good memories do heavy work where I'm going."),
      ],
    },
  ],
  consent: [
    mariam("If you think you can clear my head, try. Take the night keys—I'm always holding them when I doze off anyway.", "keys"),
    banisher("Stay right here in the light with the door open. You stay awake, Doctora. I'll go in and face it for you."),
    mariam("Wait. You're going to sleep standing up? Take the stool behind the counter at least."),
    banisher("Force of habit. Easier to wake up sharp on my feet when things turn rough in there."),
    mariam("Suit yourself. Go on, then, before a customer walks in and wonders why we're both staring at my keys."),
  ],
  offer: [
    banisher("Lend me one good memory, Doctora. It will be beside me from the first minute in there."),
    mariam("Take the little boy whose fever broke, or my sister's voice note about her terrible cat. You choose."),
  ],
  waking: {
    bright: [
      mariam("Wait. The tightness behind my eyes just let go. All at once."),
      banisher("It's done, Doctora. Whatever you hand over tomorrow, the name on the box will stay put."),
      mariam("God, I can actually yawn. I'm calling the morning pharmacist—if he covers tomorrow night, I can sleep all weekend."),
      narrator("She pulls the stool out from behind the counter and, for the first time tonight, sits down.", "sits"),
    ],
    fear: [
      mariam("Hey—careful. You went pale right before your eyes opened, and my chest tightened up out of nowhere."),
      banisher("It caught up with me, Doctora. The wrong name, right there on the label, and then I was out."),
      mariam("Look at your hand. You're gripping my keys hard enough to bend them. Leave it if it's hurting you."),
      banisher("Not a chance. Give me ten seconds to steady my breathing, then let me try again."),
      mariam("Ten seconds, then. All right, go back in—but loosen your grip on my keys."),
    ],
    dark: [
      mariam("You're back. I kept waiting to feel lighter, and my shoulders only got heavier."),
      banisher("I stayed until it ran out, Doctora. The wrong name never reached me, but I came back with more dark than bright."),
      mariam("So it was a bad shift, not a disaster. Most nights I can still tell the difference."),
      banisher("Then let me work another one. Same keys, same open door, if you still want me in there."),
      mariam("I do. Go on. I'll keep the kettle warm."),
    ],
    tie: [
      mariam("That was strange. My head felt lighter for a second, and then the weight settled right back in."),
      banisher("Neither side won out. I got halfway through the noise before the dream closed up on me."),
      mariam("Halfway beats where I was at midnight. Take a breath and go back when you're ready."),
    ],
  },
  again: [
    mariam("Still quiet out there. I wiped the counter twice while you were gone just to keep my hands busy."),
    banisher("Let's give your hands a rest, Doctora. Ready when you are."),
  ],
  healed: [
    mariam("Morning relief takes over at seven. First thing I'm doing is turning off my phone and closing the curtains."),
    mariam("Sure I can't pour you tea before you go? Least the pharmacy owes you."),
  ],
};

const KAMAL: PatientStory = {
  id: "kamal",
  name: "Ustaz Kamal Mansour",
  role: "Retired geography teacher, 64",
  place: "The ahwa on Nile Street",
  keepsake: "a glass of tea",
  rumour: "He sets the backgammon board for two every night, keeps one chair empty, and plays both sides himself.",
  opening: [
    narrator("At the edge of the ahwa, an older man in a rust-brown cardigan studies a backgammon board set for two. The chair opposite him stands empty."),
    kamal("Ah, a visitor! Welcome, welcome—only pardon me, not that chair. Pull one from the next table if you please."),
    banisher("Thank you, Ustaz, I prefer to stand. The ahwagy pointed me your way—said you've outlasted the last kettle every night this month."),
    kamal("Ha! So the boy gossips now, does he? And he tells you I sit here hiding from my pillow?"),
    banisher("He told me a good man hasn't closed his eyes in weeks. That happens to be my trade—stepping into bad dreams so their owners don't have to."),
    kamal("A proxy for a troubled mind! How marvelously irregular. Well, thirty-six years teaching geography across that road leaves a man fond of strange travellers. Speak, my friend."),
  ],
  questions: [
    {
      id: "dream",
      ask: "What happens when you try to sleep?",
      answer: [
        kamal("Nothing dramatic, I assure you. No monsters. Only my old third-floor classroom, smelling faintly of river damp and chalk."),
        kamal("I open the ledger to call the morning register. Forty names. Not one boy calls present. Not a cough, not a scraping shoe."),
        kamal("And when my finger reaches the bottom margin, where the teacher signs his name... the paper is altogether blank."),
      ],
    },
    {
      id: "family",
      ask: "Does your family know?",
      answer: [
        kamal("Heaven forbid! Tariq is in Munich, Nadia in Toronto—with babies and winter coats to worry over. They telephone every Friday at eight sharp."),
        kamal("What am I to announce? That their father sits awake by the Nile listening for footsteps? No, no. I tell them I sleep like a stone."),
        banisher("A heavy lie to carry every Friday, Ustaz."),
        kamal("Lighter than hearing them fret across an ocean! Though I grant you, a stone doesn't lie in the dark naming every tributary of the Nile."),
      ],
    },
    {
      id: "help",
      ask: "Who remembers you here?",
      answer: [
        kamal("Oh, the ahwagy, bless his noisy tray. Sets my glass down without asking—two and a half sugars, stirred twice."),
        kamal("And last month on the corniche, a giant of a man with a beard down to his chest clapped my shoulder. Little Mahmoud from ninety-eight!"),
        kamal("Named every bend of the river from here to Aswan right under the streetlamp. Nearly made an old fool weep into his scarf."),
        banisher("A student who keeps his map twenty years later is worth more than a ledger, Ustaz. That's a memory to carry in."),
      ],
    },
  ],
  consent: [
    kamal("Into an old schoolmaster's head? You will find mostly river deltas and misplaced spectacles, my boy."),
    kamal("Here—take my tea glass. Curious thing: whenever I nod off, this glass sits beside me, brimming full and cold as stone.", "tea"),
    banisher("Keep your seat here under the lamps. You'll stay awake while I step inside and sit in that empty chair across from you."),
    kamal("Tell me honestly, son—does walking through other people's shadows not tire you out? You have weary eyes under that hat."),
    banisher("Better my eyes than yours, Ustaz. I know how to shake it off before morning."),
    kamal("Stubborn as a headmaster! Go on, then, before I turn polite and refuse you."),
  ],
  offer: [
    banisher("Lend me one good memory, Ustaz. I want it in my hand from the moment I step inside."),
    kamal("Gladly. Take my old student Mahmoud, who still knew me, or my children's Friday call from abroad. You choose."),
  ],
  waking: {
    bright: [
      kamal("Bless my soul... for a moment there, my head rang just like the school courtyard at recess! What a wonderful, unruly racket!"),
      banisher("The room isn't silent anymore, Ustaz. And your name is written clear at the bottom of the page."),
      kamal("I felt the hush lift right off my chest! Look at that—my eyelids are suddenly too heavy for backgammon."),
      narrator("Someone at the next table asks if the spare chair is free. Kamal blinks at it, smiles, and waves them over.", "company"),
    ],
    fear: [
      kamal("Steady, my friend! Your chin dropped, your breath caught, and a chill came over me right here at the table."),
      banisher("It was the empty chair, Ustaz. It caught up with me, and the silence put me straight out of the room."),
      kamal("Leave it be, son. Your knuckles are white against my glass. An old man can bear one more wakeful night rather than wear out a guest."),
      banisher("A teacher doesn't give up on a difficult room at the first bell. Give me a moment, and let me go back in."),
      kamal("Ha! Now he quotes the staff room at me. Go on, then, son, you have my leave."),
    ],
    dark: [
      kamal("Welcome back, my friend. I listened for my schoolyard the whole while, and heard only the street."),
      banisher("I stayed to the last bell, Ustaz. The empty chair never reached me, but the dark I came back with outweighs the bright."),
      kamal("Then it is a poor mark, not an expulsion! I gave out plenty, and most of those boys sat the paper again."),
      banisher("Then let me sit it again, Ustaz. Only if you're willing."),
      kamal("Willing? I insist! In you go, son, and take your time over the questions."),
    ],
    tie: [
      kamal("A draw, was it? For an instant the silence cracked, and then the hush settled back over my shoulders."),
      banisher("Halfway there, Ustaz. Some of the mist lifted, and the rest held its ground."),
      kamal("Well, any player worth his salt rolls again on an even board. Whenever your head clears, my boy."),
    ],
  },
  again: [
    kamal("Back already? I have been playing both sides of the board, and somehow I am still losing to myself."),
    banisher("Save your luck for a real match, Ustaz. Let me finish my work first."),
  ],
  healed: [
    kamal("Look at me—yawning in the street like a boy in first period! As soon as I finish this glass, I am going straight upstairs to bed."),
    kamal("If you ever give up that rule against chairs, come back tomorrow night. I will teach you how to lose at backgammon properly!"),
  ],
};

export const PATIENT_STORIES: Record<PatientId, PatientStory> = { mariam: MARIAM, kamal: KAMAL };

/** Played once, when nobody in town is left to help. */
export const CAMPAIGN_ENDING: readonly StoryLine[] = [
  narrator("Just before dawn on the corniche. The river carries the last pale reflections of the streetlamps."),
  mariam("Morning relief came in ten minutes early for once. I met the Ustaz packing up his board on Nile Street, so we walked down for some air."),
  kamal("She insisted on bringing three glasses from the ahwa! Mine, hers, and one cooling off for a man who refuses to sit down.", "glasses"),
  mariam("Don't worry, there's no chairs out here anyway. Drink your tea before you disappear onto the first train, or wherever you go at sunrise."),
  banisher("Nowhere far yet, Doctora. Just walking the river until my head clears out. Go home and get some sleep, both of you."),
  kamal("Good morning to you, my friend. Remember your geography—follow the Nile long enough and it always brings you back to good company."),
  narrator("Their footsteps fade up the side street. Alone by the river wall, he watches one lit window across the dark water.", "farewell"),
];
