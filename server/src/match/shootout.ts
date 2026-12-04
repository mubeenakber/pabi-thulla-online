import type { Card } from './contract.js';
export type ShootoutOutcome = 'continuePlaying' | 'drawerWins' | 'holderWins' | 'thulla';

/** Direct counterpart of Dart ShootoutHandler. Match authority owns hands,
 * validation and terminal state; this class only compares the public cards. */
export class ShootoutHandler {
  readonly drawer: number;
  readonly holder: number;
  #challenge: Card | null;
  #previousResponse: Card | null = null;
  constructor(drawer: number, holder: number, initialChallenge: Card | null = null) {
    this.drawer = drawer;
    this.holder = holder;
    this.#challenge = initialChallenge ? Object.freeze({ ...initialChallenge }) : null;
  }
  get challenge(): Card | null { return this.#challenge; }
  get previousResponse(): Card | null { return this.#previousResponse; }
  get awaitingDraw(): boolean { return this.#challenge === null; }
  static lower(card: Card, against: Card): boolean {
    return card.suit === against.suit && card.rank < against.rank;
  }
  isLowerResponse(card: Card): boolean {
    return this.#challenge !== null && ShootoutHandler.lower(card, this.#challenge);
  }
  draw(card: Card, remainingCards: number): ShootoutOutcome {
    if (!this.awaitingDraw) throw new Error('A response is required before drawing.');
    this.#challenge = Object.freeze({ ...card });
    if (this.#previousResponse && ShootoutHandler.lower(card, this.#previousResponse)) return 'drawerWins';
    return remainingCards === 0 ? 'holderWins' : 'continuePlaying';
  }
  respond(card: Card, remainingCards: number): ShootoutOutcome {
    if (this.awaitingDraw) throw new Error('A card must be drawn before responding.');
    if (!this.isLowerResponse(card)) return 'thulla';
    this.#previousResponse = Object.freeze({ ...card });
    this.#challenge = null;
    return remainingCards === 0 ? 'holderWins' : 'continuePlaying';
  }
}
