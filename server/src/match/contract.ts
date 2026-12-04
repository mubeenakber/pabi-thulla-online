export const PROTOCOL_VERSION = 1;
export const TURN_SECONDS = 30;
export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 7;
export type Suit = 'clubs' | 'diamonds' | 'spades' | 'hearts';
export type Card = Readonly<{ suit: Suit; rank: number }>;
type Envelope = Readonly<{ matchId: string; turnId: number; version: number; actionId: string }>;
export type MatchCommand = Envelope & (
  | Readonly<{ type: 'play' | 'declareWrong'; card: Card }>
  | Readonly<{ type: 'draw'; index: number }>
);

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function integer(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}
function token(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !/[^a-zA-Z0-9_-]/.test(value);
}
export function decodeCard(value: unknown): Card {
  if (!object(value) || Object.keys(value).length !== 2 ||
    Object.keys(value).some(k => k !== 'suit' && k !== 'rank') ||
    !['clubs', 'diamonds', 'spades', 'hearts'].includes(value.suit as string) ||
    !integer(value.rank) || value.rank < 2 || value.rank > 14) {
    throw new Error('Invalid card');
  }
  return Object.freeze({ suit: value.suit as Suit, rank: value.rank });
}

/** Validation only. The room authority must still verify actor and state. */
export function decodeCommand(value: unknown): MatchCommand {
  if (!object(value) || !['play', 'declareWrong', 'draw'].includes(value.type as string)) {
    throw new Error('Invalid match command');
  }
  const allowed = new Set(['type', 'matchId', 'turnId', 'version', 'actionId',
    value.type === 'draw' ? 'index' : 'card']);
  if (Object.keys(value).length !== allowed.size || Object.keys(value).some(k => !allowed.has(k)) ||
    !token(value.matchId, 128) || !token(value.actionId, 64) ||
    !integer(value.turnId) || !integer(value.version)) throw new Error('Invalid match command');
  const base = { matchId: value.matchId, turnId: value.turnId, version: value.version, actionId: value.actionId };
  if (value.type === 'draw') {
    if (!integer(value.index) || value.index >= 52) throw new Error('Invalid match command');
    return Object.freeze({ ...base, type: 'draw', index: value.index });
  }
  return Object.freeze({ ...base, type: value.type as 'play' | 'declareWrong', card: decodeCard(value.card) });
}
