# Shared match fixtures

These JSON files are consumed directly by both the Flutter and TypeScript test
suites. They do not depend on language-specific random seeds.

- `fixtures/commands.json`: protocol version, the approved 30-second duration,
  3â€“7 player limits, valid play/declaration/draw envelopes, and malformed or forbidden fields.
- `fixtures/shootout.json`: explicit card comparisons, repeated lower responses,
  Thulla outcomes, last-card wins and invalid action ordering.

Run from `mobile`: `flutter test test/shared_fixtures_test.dart`.
Run from `server`: `npm test`, then `npm run build`.

JSON integer values may be written as `2` or `2.0`; both decoders accept integral,
finite values within JavaScript's safe integer range and canonicalize them.
Fractional ranks, versions, turn IDs and draw indexes are rejected. Identifiers
contain only ASCII letters, digits, underscore and hyphen, with bounded lengths.
Unknown fields are rejected, including client-supplied actor/winner fields.

These fixtures cover the command format and shoot-out comparison component.
They do not yet prove parity for the entire TypeScript game engine. Full deals,
Thulla pile ownership, concealed violations, snapshots and recovery traces must
be added when that engine is implemented. Authentication, card ownership and
atomic turn/version/action-ID enforcement remain the server authority's job;
successful decoding alone does not authorize a move.
