import { PATIENT_DECKS } from "../../game/campaign/patients";
import {
  carrying,
  dreamEnded,
  dreaming,
  dreamLeft,
  endingIsDue,
  endingSeen,
  hasStarted,
  healedCount,
  loadProgress,
  restart,
  saveProgress,
  talked,
  type CampaignProgress,
  type ProgressStorage,
} from "../../game/campaign/progress";
import { replay, type DreamRecording } from "../../game/campaign/recording";
import {
  CAMPAIGN_ENDING,
  isPatient,
  PATIENT_IDS,
  PATIENT_STORIES,
  type PatientId,
  type PatientStory,
  type StoryLine,
  type WakingScene,
} from "../../game/campaign/story";
import { chatWith, TOWNSPEOPLE, type TownspersonId } from "../../game/campaign/townspeople";
import type { WakingOutcome } from "../../game/types";
import { chooseOption, hasPendingDialog } from "../dialogs";
import { escapeHtml, prefersReducedMotion } from "../dom";
import { campaignArtUrl } from "./campaign-art";
import { Conversation } from "./conversation";
import { PadMenu } from "./pad-menu";
import { TownSound, type SoundOutput } from "./town-sound";
import type { TownStage, TownStageFactory, TownState } from "./town-stage";

/** Into a new dream, or back into the one that is still open. */
export type WayIn = "new" | "back";

export interface CampaignScreenOptions {
  /** Draws the walkable town. Without it, or when it resolves to null, the patient list stands in. */
  createTown?: TownStageFactory;
  /**
   * The player enters this dream: a new one, or the one that is open. Until a new one is dealt the
   * open one stays. Answer with `suspend()`, or `resume()` if they changed their mind.
   */
  onDream(patient: PatientId, way: WayIn): void;
  /** The picture starts to swim before a dream begins. */
  onFallAsleep?(): void;
  onTitle(): void;
  onClick(): void;
  /** Turns the sound on or off and returns whether it is now muted. */
  onMute(): boolean;
  isMuted(): boolean;
  /** Opens the options; resolves when they are closed. */
  onOptions(): Promise<void>;
  sound: SoundOutput;
  /** Where progress is kept; the browser's local storage unless given. */
  storage?: ProgressStorage | null;
  reducedMotion?: boolean;
}

/** Milliseconds the ending waits for a town that is still being drawn. */
const LONGEST_WAIT = 15_000;

function browserStorage(): ProgressStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function memoryName(patient: PatientId, memory: string): string {
  return PATIENT_DECKS[patient].bright.find(({ id }) => id === memory)!.name;
}

/** Everything between the title and a dream: the town or the patient list, the talks and the ending. */
export class CampaignScreen {
  private readonly storage: ProgressStorage | null;
  private readonly sound: TownSound;
  private pad: PadMenu | null = null;
  private progress: CampaignProgress = restart();
  /** Whether the browser holds the progress as it is now. */
  private kept = true;
  private root: HTMLElement | null = null;
  private talk: Conversation | null = null;
  private stage: TownStage | null = null;
  private loading = false;
  private listOpen = true;
  private ending = false;
  /** The line of the ending that is on, counted from 0; past the last one the player chooses. */
  private endingLine = 0;
  /** Who is telling their dream right now; the town shows it meanwhile. */
  private telling: PatientId | null = null;
  /** Settles when the town has been drawn, or could not be. */
  private built: Promise<void> = Promise.resolve();
  /** Why there is no street to walk, if there was meant to be one. */
  private missing: "never" | "lost" | null = null;
  /** The dream that just ended belonged to somebody who was at peace already. */
  private walkedAgain = false;
  /** How often each townsperson was spoken to tonight. */
  private readonly chats = new Map<TownspersonId, number>();
  /** False while a dream has the screen. */
  private present = false;
  /** Bumped by every opening and closing; work that outlives one checks it and stops. */
  private visit = 0;

  constructor(private readonly options: CampaignScreenOptions) {
    this.storage = options.storage === undefined ? browserStorage() : options.storage;
    this.sound = new TownSound(options.sound);
  }

  // ── Coming and going ────────────────────────────────────────────────────────

  open(): void {
    this.close();
    this.progress = loadProgress(this.storage);
    this.mount();
    this.present = true;
    // Somebody who asked for less movement starts on the page; the street is one button away.
    this.listOpen = !this.options.createTown || prefersReducedMotion();
    this.missing = null;
    this.pad = new PadMenu({ page: () => this.page(), onStart: () => this.onStart() });
    document.addEventListener("keydown", this.onKeyDown);
    if (this.options.createTown) this.built = this.buildStage(this.options.createTown);
    this.refresh();
    if (endingIsDue(this.progress)) void this.playEnding();
    else {
      this.sound.arrive(this.listOpen);
      this.settleFocus();
    }
    void this.askAboutDreams();
  }

  /** Leaves the screen to a dream; the town is kept for the way back. */
  suspend(): void {
    if (!this.root) return;
    this.present = false;
    this.root.hidden = true;
    this.updateStage();
  }

  /** Back from a dream. `waking` is how it ended, or absent when it was left part-way. */
  resume(patient: PatientId, waking?: WakingScene): void {
    if (!this.root) return;
    this.present = true;
    this.root.hidden = false;
    // Whoever slept badly before has already told their story.
    const news = waking && !this.walkedAgain;
    this.walkedAgain = false;
    this.updateStage(patient, news && waking === "bright");
    this.refresh();
    if (news) void this.wake(patient, waking);
    else {
      this.sound.arrive(this.listOpen);
      this.settleFocus(patient);
    }
  }

  /** The browser's Back button: ends a talk or the ending, or leaves the list. Answers false when there was neither. */
  back(): boolean {
    if (this.talk?.isOpen) this.talk.walkAway();
    else if (this.listOpen && this.stage) this.toggleList();
    else return false;
    return true;
  }

  close(): void {
    this.visit += 1;
    this.pad?.dispose();
    this.pad = null;
    document.removeEventListener("keydown", this.onKeyDown);
    this.talk?.close();
    this.stage?.dispose();
    this.root?.remove();
    this.talk = null;
    this.stage = null;
    this.root = null;
    this.loading = false;
    this.ending = false;
    this.telling = null;
    this.present = false;
  }

  /** Keeps how a dream ended, and answers with what that means for the patient. */
  recordWaking(patient: PatientId, outcome: WakingOutcome): string {
    this.walkedAgain = this.progress.patients[patient].status === "healed";
    this.keep(dreamEnded(this.progress, patient, outcome));
    const { name } = PATIENT_STORIES[patient];
    if (this.walkedAgain) return `${name} is still at peace. This was only a visit.`;
    return outcome === "bright" ? `${name} is at peace.` : `${name}'s dream is still open.`;
  }

  private get reducedMotion(): boolean {
    return this.options.reducedMotion ?? prefersReducedMotion();
  }

  get dreamsPlayed(): number {
    return PATIENT_IDS.reduce((sum, id) => sum + this.progress.patients[id].tries, 0);
  }

  /** Card id of the memory the player carries into this patient's dream, once they chose one. */
  carriedInto(patient: PatientId): string | undefined {
    return this.progress.patients[patient].carry;
  }

  /** The patient's dream as far as it was played, while it is still open. */
  openDream(patient: PatientId): DreamRecording | undefined {
    return this.progress.patients[patient].dream;
  }

  keepDream(patient: PatientId, dream: DreamRecording): void {
    this.keep(dreaming(this.progress, patient, dream));
  }

  leaveDream(patient: PatientId): void {
    this.keep(dreamLeft(this.progress, patient));
  }

  /** False when the browser refused the last save, so that closing the page would lose something. */
  get isKept(): boolean {
    return this.kept;
  }

  private keep(progress: CampaignProgress): void {
    this.progress = progress;
    this.kept = saveProgress(this.storage, progress);
  }

  // ── Dreams that were left open ──────────────────────────────────────────────

  /** Forgets the dreams that these rules cannot dream again, then offers the way back into the others. */
  private async askAboutDreams(): Promise<void> {
    const { visit } = this;
    let open: PatientId[] = [];
    for (const id of PATIENT_IDS) {
      const dream = this.openDream(id);
      if (!dream) continue;
      const holds = await replay(dream);
      if (visit !== this.visit) return;
      if (holds) open.push(id);
      else {
        this.leaveDream(id);
        this.refresh();
      }
    }
    if (open.length === 0) return;
    // The question is asked in the town, once there is one.
    await this.built;
    if (visit !== this.visit || !this.present || this.ending || this.talk?.isOpen || hasPendingDialog()) return;
    open = open.filter((id) => this.openDream(id));
    if (open.length === 0) return;
    // He stands where he fell asleep, with the camera on the patient as in a talk.
    this.updateStage(open[0]);
    if (this.onStreet) this.stage?.focus(open[0]!);
    const answer = await chooseOption(
      open.length === 1 ? "A dream is still open" : "Two dreams are still open",
      open.map((id) => ({
        id,
        label: `Continue ${PATIENT_STORIES[id].name}'s dream`,
        detail: "Everything is where you left it.",
      })),
      { cancelable: true, cancelLabel: "Stay in town", dismissible: true },
    );
    if (visit !== this.visit) return;
    if (answer) {
      await this.enterDream(answer as PatientId, "back");
      return;
    }
    this.updateStage(open[0]);
    this.settleFocus(open[0]);
  }

  // ── The town behind it ──────────────────────────────────────────────────────

  /** True when the player is out walking rather than on a page. */
  private get onStreet(): boolean {
    return this.stage !== null && !this.listOpen && !this.ending;
  }

  /** True while the ending plays in the town; without a town it is read over a painting. */
  private get staged(): boolean {
    return this.stage !== null && this.ending;
  }

  private async buildStage(createTown: TownStageFactory): Promise<void> {
    const visit = this.visit;
    this.loading = true;
    let stage: TownStage | null = null;
    let lost = false;
    try {
      stage = await createTown({
        root: this.part(".town__stage"),
        onTalk: (who) => {
          if (!this.present || !this.onStreet || this.talk?.isOpen) return;
          void (isPatient(who) ? this.talkTo(who) : this.passTheTime(who));
        },
        onStep: (step) => this.sound.step(step),
        onHear: (mix) => this.sound.hear(mix),
        onApproach: (patient, side) =>
          this.sound.approach(patient, side, this.progress.patients[patient].status === "healed"),
        onLost: () => {
          lost = true;
          if (visit === this.visit && this.stage) this.loseStage();
        },
      });
    } catch (error) {
      console.warn("The town could not be drawn; showing the patient list instead.", error);
    }
    if (visit !== this.visit) {
      stage?.dispose();
      return;
    }
    if (lost) {
      stage?.dispose();
      stage = null;
    }
    this.loading = false;
    this.missing = stage ? null : lost ? "lost" : "never";
    this.changeStage(stage);
  }

  /** The town arrived, failed or was lost. A player who is already using the list is left alone. */
  private changeStage(stage: TownStage | null): void {
    const browsing = this.listOpen;
    this.stage = stage;
    if (!stage) this.listOpen = true;
    this.updateStage();
    this.refreshBar();
    this.refreshNotice();
    if (browsing || this.ending) return;
    this.refreshList();
    if (!stage && this.present && !this.talk?.isOpen) this.sound.settle(true);
    if (this.present && !this.talk?.isOpen && !hasPendingDialog()) this.settleFocus();
  }

  /** The graphics card dropped the town; the patient list carries on without it. */
  private loseStage(): void {
    this.stage?.dispose();
    this.missing = "lost";
    this.changeStage(null);
    if (this.telling) this.sound.settle(true);
  }

  /** The street moves only while the player is out in it. */
  private updateStage(beside?: PatientId, hold = false): void {
    if (!this.stage) return;
    if (this.present && this.staged) {
      this.stage.playEnding(this.endingLine);
      return;
    }
    if (!this.present || !this.onStreet) {
      this.stage.suspend();
      return;
    }
    const patients = Object.fromEntries(
      PATIENT_IDS.map((id) => [id, this.progress.patients[id].status]),
    ) as TownState["patients"];
    this.stage.focus(null);
    this.stage.resume({ patients }, beside ? { beside, hold } : undefined);
  }

  /** What the patient sees in their sleep, shown while they tell it; null once they have. */
  private showDream(patient: PatientId, line: number | null): void {
    this.telling = line === null ? null : patient;
    if (!this.root) return;
    if (this.onStreet) {
      this.stage?.playDream(patient, line);
      this.sound.dream(patient, line);
    }
    this.refreshBar();
  }

  // ── Talking ─────────────────────────────────────────────────────────────────

  private async talkTo(patient: PatientId): Promise<void> {
    const story = PATIENT_STORIES[patient];
    const { status } = this.progress.patients[patient];
    const isOpen = this.openDream(patient) !== undefined;
    const enter = await this.converse(story, async (talk) => {
      if (status === "healed") {
        if (!(await talk.say(story.healed))) return false;
        if (isOpen) return this.offerWayBack(talk, story, "Good night");
        const chosen = await talk.choose([
          { id: "later", label: "Good night", primary: true },
          { id: "enter", label: "Walk the dream again" },
        ]);
        return chosen === "enter" && this.offerDream(talk, story);
      }
      if (isOpen) return (await talk.say(story.again)) && this.offerWayBack(talk, story, "Not right now");
      if (status === "talked") return (await talk.say(story.again)) && this.offerDream(talk, story);
      return (
        (await talk.say(story.opening)) &&
        (await this.askAround(talk, story)) &&
        (await talk.say(story.consent)) &&
        this.offerDream(talk, story)
      );
    });
    if (enter) await this.enterDream(patient, enter);
  }

  /** A few words with somebody in the street: nothing to choose, nothing to keep. */
  private async passTheTime(who: TownspersonId): Promise<void> {
    const { talk, visit } = this;
    if (!talk) return;
    const turn = this.chats.get(who) ?? 0;
    this.chats.set(who, turn + 1);
    talk.open(TOWNSPEOPLE[who].name, `portrait_${who}`);
    this.sound.greet(who);
    this.refresh();
    this.stage?.focus(who);
    await talk.say(chatWith(who, turn));
    if (visit !== this.visit) return;
    talk.close();
    // The town may have been lost during the talk.
    if (!this.stage) this.sound.settle(true);
    this.stage?.focus(null);
    this.refresh();
    this.settleFocus();
  }

  private async wake(patient: PatientId, scene: WakingScene): Promise<void> {
    const visit = this.visit;
    const story = PATIENT_STORIES[patient];
    const enter = await this.converse(
      story,
      async (talk) =>
        (await talk.say(story.waking[scene])) &&
        scene !== "bright" &&
        this.offerDream(talk, story),
      scene,
    );
    if (visit !== this.visit) return;
    if (enter) await this.enterDream(patient, enter);
    else if (endingIsDue(this.progress)) await this.playEnding();
  }

  /** Runs one conversation from open to close. Resolves true when it ends in the dream. */
  private async converse(
    { id, name }: PatientStory,
    script: (talk: Conversation) => Promise<WayIn | false>,
    waking?: WakingScene,
  ): Promise<WayIn | false> {
    const { talk, visit } = this;
    if (!talk || talk.isOpen) return false;
    talk.open(name, `portrait_${id}`);
    if (waking) this.sound.wake(id, waking);
    else this.sound.talk(id);
    this.refresh();
    if (this.onStreet) this.stage?.focus(id);
    const enter = await script(talk);
    if (visit !== this.visit) return false;
    talk.close();
    this.refresh();
    if (enter) return enter;
    this.updateStage();
    if (!endingIsDue(this.progress)) this.sound.leave(id, this.listOpen);
    this.settleFocus(id);
    return false;
  }

  /** Questions in any order; after the first answer the player may ask to look. */
  private async askAround(talk: Conversation, { id: patient, questions }: PatientStory): Promise<boolean> {
    const asked = new Set<string>();
    for (;;) {
      const chosen = await talk.choose(
        [
          ...questions.map(({ id, ask }) => ({ id, label: ask, asked: asked.has(id) })),
          { id: "look", label: "May I look?", disabled: asked.size === 0, primary: asked.size > 0 },
        ],
        true,
      );
      if (chosen === "look") {
        this.sound.ask();
        return true;
      }
      const question = questions.find(({ id }) => id === chosen);
      if (!question) return false;
      if (question.id === "dream") this.telling = patient;
      const heard = await talk.say(question.answer);
      if (this.telling) this.showDream(patient, null);
      if (!heard) return false;
      asked.add(question.id);
    }
  }

  /** The way back into a dream that is still open, or into a new one instead. */
  private async offerWayBack(talk: Conversation, story: PatientStory, later: string): Promise<WayIn | false> {
    const chosen = await talk.choose([
      { id: "continue", label: "Continue the dream", primary: true },
      { id: "new", label: "Begin a new dream" },
      { id: "later", label: later },
    ]);
    if (chosen === "continue") return "back";
    return chosen === "new" && this.offerDream(talk, story);
  }

  /** The way in: with one of the patient's two memories, or not now. */
  private async offerDream(talk: Conversation, { id, offer }: PatientStory): Promise<WayIn | false> {
    this.keep(talked(this.progress, id));
    if (!(await talk.say(offer))) return false;
    talk.showPicture(`entry_${id}`);
    this.sound.offer(id);
    const chosen = await talk.choose([
      ...PATIENT_DECKS[id].carry.map((memory) => ({
        id: memory,
        label: `Enter with “${memoryName(id, memory)}”`,
        primary: true,
      })),
      { id: "later", label: "Not right now" },
    ]);
    if (chosen === null || chosen === "later") return false;
    this.keep(carrying(this.progress, id, chosen));
    return "new";
  }

  private async enterDream(patient: PatientId, way: WayIn): Promise<void> {
    const { visit, stage } = this;
    this.sound.asleep(patient);
    // Whoever goes back into an open dream is asleep already.
    if (stage && this.onStreet && !this.reducedMotion && way === "new") {
      const hud = this.part(".town__hud");
      hud.inert = true;
      this.root!.dataset.asleep = "true";
      this.options.onFallAsleep?.();
      await stage.fallAsleep();
      if (visit !== this.visit) return;
      hud.inert = false;
      delete this.root!.dataset.asleep;
    }
    this.stage?.suspend();
    this.options.onDream(patient, way);
  }

  private async playEnding(): Promise<void> {
    const { talk, visit } = this;
    if (!talk) return;
    this.ending = true;
    this.endingLine = 0;
    this.sound.ending();
    if (this.loading) {
      // The town is worth a wait, but the ending is not lost without it.
      this.refresh();
      await Promise.race([this.built, new Promise((resolve) => setTimeout(resolve, LONGEST_WAIT))]);
      if (visit !== this.visit) return;
    }
    talk.open("Before dawn", "portrait_banisher", "Skip");
    this.refresh();
    await talk.say(CAMPAIGN_ENDING);
    if (visit !== this.visit) return;
    this.endingLine = CAMPAIGN_ENDING.length;
    this.updateStage();
    this.keep(endingSeen(this.progress));
    const chosen = await talk.choose([
      { id: "title", label: "Back to the title", primary: true },
      { id: "stay", label: "Walk the night again" },
    ]);
    if (visit !== this.visit) return;
    talk.close();
    this.ending = false;
    if (chosen === "title") {
      this.options.onTitle();
      return;
    }
    this.updateStage();
    this.sound.arrive(this.listOpen);
    this.refresh();
    this.settleFocus();
  }

  /** What is heard, and in the street also seen, as a line begins. */
  private readonly onLine = (line: StoryLine): void => {
    if (line.sound) this.sound.line(line.sound);
    else this.sound.voice(line.who);
    if (this.ending) {
      this.endingLine = CAMPAIGN_ENDING.indexOf(line);
      this.updateStage();
    }
    if (!this.onStreet) return;
    if (this.telling) {
      const { answer } = PATIENT_STORIES[this.telling].questions.find(({ id }) => id === "dream")!;
      this.showDream(this.telling, answer.indexOf(line));
    }
    if (line.sound === "sits") this.stage?.settle("mariam");
    if (line.sound === "company") this.stage?.settle("kamal");
  };

  // ── The page ────────────────────────────────────────────────────────────────

  private mount(): void {
    const root = document.createElement("section");
    root.id = "town";
    root.tabIndex = -1;
    root.setAttribute("aria-label", "The Banisher");
    root.innerHTML =
      '<div class="town__stage"></div>' +
      '<div class="town__backdrop" aria-hidden="true"></div>' +
      '<header class="town__hud">' +
      '<div class="town__heading"><h1>The Banisher</h1><p class="town__progress"></p></div>' +
      '<div class="town__controls">' +
      '<button type="button" data-action="patients"></button>' +
      '<button type="button" data-action="mute"></button>' +
      '<button type="button" data-action="options">Options</button>' +
      '<button type="button" class="ghost" data-action="begin-again">Begin again</button>' +
      '<button type="button" class="ghost" data-action="title">Title</button>' +
      "</div></header>" +
      '<p class="town__loading" role="status"></p>' +
      '<div class="town__list">' +
      '<p class="town__notice" role="status"></p>' +
      '<button type="button" data-action="retry" hidden>Try the street again</button>' +
      '<h2 tabindex="-1"></h2>' +
      '<p class="town__intro">You step into other people\'s nightmares, and only with their clear yes. Hear what keeps them awake, then meet it in their place.</p>' +
      "<ul></ul>" +
      '<button type="button" class="ghost" data-action="ending" hidden>Watch the ending again</button></div>';
    const night = campaignArtUrl("town_night");
    if (night) {
      root.querySelector<HTMLElement>(".town__backdrop")!.style.backgroundImage = `url("${night}")`;
    }
    root.addEventListener("click", this.onClick);
    this.root = root;
    this.talk = new Conversation({
      instant: this.reducedMotion,
      onSpeak: (who) => {
        if (this.onStreet || this.staged) this.stage?.speak(who === "narrator" ? null : who);
      },
      onLine: this.onLine,
      onClick: this.options.onClick,
    });
    root.appendChild(this.talk.element);
    (document.getElementById("app-root") ?? document.body).appendChild(root);
  }

  private part(selector: string): HTMLElement {
    return this.root!.querySelector<HTMLElement>(selector)!;
  }

  private refresh(): void {
    this.refreshBar();
    this.refreshNotice();
    this.refreshList();
  }

  private refreshNotice(): void {
    if (!this.root) return;
    this.part(".town__notice").textContent =
      this.missing === "never"
        ? "This device could not draw the town. Everything can still be played from this list."
        : this.missing === "lost"
          ? "The picture of the town was lost. Everything can still be played from this list."
          : "";
    this.part('[data-action="retry"]').hidden = this.missing !== "lost";
  }

  private refreshBar(): void {
    if (!this.root) return;
    const talking = this.talk?.isOpen ?? false;
    const waiting = this.loading && (this.ending ? !talking : !this.listOpen);
    this.root.dataset.view = this.onStreet || this.staged ? "street" : "page";
    if (this.staged) this.root.dataset.scene = "ending";
    else if (this.telling && this.onStreet) this.root.dataset.scene = "dream";
    else delete this.root.dataset.scene;
    this.root.dataset.talking = String(talking);
    this.part(".town__stage").inert = !this.onStreet || talking;
    this.part(".town__progress").textContent =
      `${healedCount(this.progress)}/${PATIENT_IDS.length} at peace`;
    this.part(".town__loading").textContent = waiting ? (this.ending ? "Walking down to the river…" : "Walking into town…") : "";

    const patients = this.part('[data-action="patients"]');
    patients.hidden = talking || this.ending || !(this.stage || this.loading);
    patients.textContent = this.listOpen ? "The street" : "Patients";
    this.part('[data-action="begin-again"]').hidden = talking || this.ending || !hasStarted(this.progress);
    this.showSound(this.options.isMuted());
  }

  private refreshList(): void {
    if (!this.root) return;
    const allAsleep = healedCount(this.progress) === PATIENT_IDS.length;
    const list = this.part(".town__list");
    list.hidden = (this.talk?.isOpen ?? false) || this.ending || !this.listOpen;
    list.querySelector("h2")!.textContent = allAsleep
      ? "Both minds are at rest tonight"
      : "Who cannot sleep tonight";
    this.part(".town__intro").hidden = allAsleep;
    this.part('[data-action="ending"]').hidden = !(allAsleep && this.progress.endingSeen);
    list.querySelector("ul")!.innerHTML = PATIENT_IDS.map((id) => this.patientMarkup(id)).join("");
  }

  private patientMarkup(id: PatientId): string {
    const { name, role, place, rumour, keepsake } = PATIENT_STORIES[id];
    const { status, lastWaking, carry, dream } = this.progress.patients[id];
    const portrait = campaignArtUrl(`portrait_${id}`);
    const state =
      status === "healed"
        ? "At peace"
        : status === "new"
          ? "Not met yet"
          : dream
            ? "Their dream is still open. It waits for you."
            : lastWaking === "dark"
            ? "You woke troubled. The dream is still open."
            : lastWaking === "tie"
              ? "You woke unsure. The dream is still open."
              : `Trusted you with ${keepsake}`;
    const talkFirst = status === "new";
    return (
      `<li class="patient" data-patient="${id}" data-status="${status}">` +
      (portrait ? `<img src="${escapeHtml(portrait)}" alt="">` : "") +
      '<div class="patient__body">' +
      `<h3>${escapeHtml(name)}</h3>` +
      `<p class="patient__role">${escapeHtml(role)} · ${escapeHtml(place)}</p>` +
      (talkFirst ? `<p class="patient__rumour">${escapeHtml(rumour)}</p>` : "") +
      `<p class="patient__state">${escapeHtml(state)}</p>` +
      (talkFirst || dream
        ? ""
        : `<p class="patient__carry">${escapeHtml(
            carry
              ? `You carry “${memoryName(id, carry)}”. Talk to change it.`
              : "You carry no memory in yet. Talk to choose one.",
          )}</p>`) +
      '<div class="row">' +
      `<button type="button"${talkFirst ? ' class="go"' : ""} data-action="talk" aria-label="Talk to ${escapeHtml(name)}">Talk</button>` +
      (dream
        ? `<button type="button" class="go" data-action="dream" aria-label="Continue the dream of ${escapeHtml(name)}">Continue the dream</button>`
        : status === "healed"
          ? `<button type="button" class="ghost" data-action="dream" aria-label="Walk the dream of ${escapeHtml(name)} again">Dream again</button>`
          : `<button type="button" data-action="dream" aria-label="Enter the dream of ${escapeHtml(name)}"${
              talkFirst ? ' disabled title="Talk first"' : ' class="go"'
            }>Enter dream</button>`) +
      "</div></div></li>"
    );
  }

  private showSound(muted: boolean): void {
    const button = this.part('[data-action="mute"]');
    button.textContent = muted ? "Sound: Muted" : "Sound: On";
    button.setAttribute("aria-pressed", String(muted));
  }

  /** Puts the keyboard where the player will want it next. */
  private settleFocus(patient?: PatientId): void {
    const row = patient && this.root?.querySelector(`[data-patient="${patient}"]`);
    const target =
      this.onStreet || this.loading
        ? this.root
        : ((row && (row.querySelector<HTMLElement>(".go") ?? row.querySelector("button"))) ??
          this.root?.querySelector<HTMLElement>(".town__list h2"));
    target?.focus();
  }

  private readonly onClick = (event: MouseEvent): void => {
    const button =
      event.target instanceof Element ? event.target.closest<HTMLElement>("[data-action]") : null;
    const patient = button?.closest<HTMLElement>("[data-patient]")?.dataset.patient as PatientId;
    switch (button?.dataset.action) {
      case "talk":
        this.options.onClick();
        void this.talkTo(patient);
        break;
      case "dream":
        this.options.onClick();
        void this.enterDream(patient, this.openDream(patient) ? "back" : "new");
        break;
      case "patients":
        this.toggleList();
        break;
      case "options":
        this.options.onClick();
        void this.openOptions();
        break;
      case "retry":
        this.options.onClick();
        this.missing = null;
        this.listOpen = false;
        if (this.options.createTown) this.built = this.buildStage(this.options.createTown);
        this.refresh();
        this.settleFocus();
        break;
      case "ending":
        this.options.onClick();
        void this.playEnding();
        break;
      case "mute":
        this.showSound(this.options.onMute());
        break;
      case "begin-again":
        this.options.onClick();
        void this.beginAgain();
        break;
      case "title":
        this.options.onClick();
        this.options.onTitle();
        break;
    }
  };

  private toggleList(): void {
    this.listOpen = !this.listOpen;
    this.sound.turnPage(this.listOpen);
    this.updateStage();
    this.refresh();
    this.settleFocus();
  }

  private async openOptions(): Promise<void> {
    const visit = this.visit;
    // A talk keeps its close-up; starting the street again would let the hero walk out of it.
    const talking = this.talk?.isOpen ?? false;
    if (!talking) this.stage?.suspend();
    await this.options.onOptions();
    if (visit !== this.visit || talking) return;
    this.updateStage();
    this.refreshBar();
  }

  /** Start on a gamepad opens the options from anywhere, and closes whatever dialog is open. */
  private onStart(): boolean {
    const veil = document.getElementById("veil");
    if (veil && !veil.hidden) return false;
    if (this.present && !this.root?.dataset.asleep) void this.openOptions();
    return true;
  }

  /** What a gamepad works on: a dialog, a talk or this page, and nothing while the player walks. */
  private page(): HTMLElement | null {
    const veil = document.getElementById("veil");
    if (veil && !veil.hidden) return veil;
    if (!this.root || !this.present) return null;
    if (this.talk?.isOpen) return this.talk.element;
    return this.onStreet ? null : this.root;
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.defaultPrevented || !this.present || this.talk?.isOpen) return;
    const veil = document.getElementById("veil");
    if ((veil && !veil.hidden) || this.root?.dataset.asleep) return;
    event.preventDefault();
    if (this.listOpen && this.stage) this.toggleList();
    else void this.openOptions();
  };

  private async beginAgain(): Promise<void> {
    const visit = this.visit;
    this.stage?.suspend();
    const answer = await chooseOption(
      "Begin again?",
      [
        {
          id: "restart",
          label: "Forget this night",
          detail: "Nobody has met you, and nobody is at peace yet.",
        },
      ],
      {
        cancelable: true,
        cancelLabel: "Keep my progress",
        dismissible: true,
        focusCancel: true,
      },
    );
    if (visit !== this.visit) return;
    if (answer === "restart") {
      this.keep(restart());
      this.chats.clear();
      this.sound.turnPage(this.listOpen);
    }
    this.updateStage();
    this.refresh();
    this.settleFocus();
  }
}
