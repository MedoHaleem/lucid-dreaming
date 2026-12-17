import type {
  DreamAnswer,
  DreamChoice,
  DreamEvent,
  DreamHost,
  DreamSnapshot,
} from "./types";

export type HeadlessResponder = (
  request: DreamChoice,
  snapshot: DreamSnapshot,
) => DreamAnswer | Promise<DreamAnswer>;

/**
 * Test adapter for DreamHost: records every presentation event and every
 * choice request, while a scripted responder supplies answers. It also makes
 * a useful trace for understanding a game without a browser.
 */
export class HeadlessHost implements DreamHost {
  readonly events: DreamEvent[] = [];
  readonly choices: DreamChoice[] = [];
  readonly answers: DreamAnswer[] = [];

  constructor(
    private readonly readSnapshot: () => DreamSnapshot,
    private readonly respond: HeadlessResponder,
  ) {}

  present(event: DreamEvent): void {
    this.events.push(event);
  }

  async choose(request: DreamChoice): Promise<DreamAnswer> {
    this.choices.push(request);
    const snapshot = this.readSnapshot();
    const answer = await this.respond(request, snapshot);
    this.answers.push(answer);
    return answer;
  }
}
