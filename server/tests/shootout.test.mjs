import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ShootoutHandler } from '../src/match/shootout.ts';
const fixture = JSON.parse(readFileSync(new URL('../../shared/fixtures/shootout.json', import.meta.url)));
test('public comparison cards cannot be mutated by a caller', () => {
  const initial = { suit: 'hearts', rank: 10 };
  const handler = new ShootoutHandler(0, 1, initial);
  initial.rank = 2;
  assert.equal(handler.challenge.rank, 10);
  assert.ok(Object.isFrozen(handler.challenge));
});
for (const entry of fixture.cases) {
  test(`shared shoot-out: ${entry.name}`, () => {
    const handler = new ShootoutHandler(fixture.drawer, fixture.holder, entry.initialChallenge);
    for (const step of entry.steps) {
      const act = () => handler[step.type](step.card, step.remainingCards);
      if (step.error) assert.throws(act, { message: step.error });
      else assert.deepEqual({ outcome: act(), awaitingDraw: handler.awaitingDraw,
        challenge: handler.challenge, previousResponse: handler.previousResponse }, step.expected);
    }
  });
}
