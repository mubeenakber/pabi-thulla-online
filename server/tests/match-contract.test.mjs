import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeCommand, PROTOCOL_VERSION, TURN_SECONDS, MIN_PLAYERS, MAX_PLAYERS } from '../src/match/contract.ts';
const fixture = JSON.parse(readFileSync(new URL('../../shared/fixtures/commands.json', import.meta.url)));
test('shared protocol and 30-second deadline', () => {
  assert.equal(PROTOCOL_VERSION, fixture.schemaVersion);
  assert.equal(TURN_SECONDS, fixture.turnSeconds);
  assert.equal(MIN_PLAYERS, fixture.minPlayers);
  assert.equal(MAX_PLAYERS, fixture.maxPlayers);
});
fixture.valid.forEach((value, i) => test(`shared valid command ${i}`, () => {
  const command = decodeCommand(value);
  assert.deepEqual(command, value);
  assert.ok(Object.isFrozen(command));
  if (command.card) assert.ok(Object.isFrozen(command.card));
}));
fixture.invalid.forEach((value, i) => test(`shared invalid command ${i}`, () => {
  assert.throws(() => decodeCommand(value));
}));
