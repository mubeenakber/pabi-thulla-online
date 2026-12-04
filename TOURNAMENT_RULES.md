# Tournaments and Expert AI

Owner-selected format: 64 or 128 entrants, 5–7 players per table, winning players
advance to the next phase, and the final awards two joint winners. Implemented
interpretation: players who become safe and pass the completed match's violation
review advance; the first two eligible safe players in the final share victory.
There is no invented numeric scoring, entry fee or prize system.

## Participation

The online lobby offers tournaments alongside private rooms. An owner chooses
64/128 entrants and a preferred table size of 5, 6 or 7. Other humans join using
the tournament code. Every joined human must be ready. The owner can start with
missing entrants replaced by Expert AI, or disable filling and wait for humans.
AI never replaces a joined human who has not marked themselves ready.

Bots receive random unique names and are explicitly marked Expert AI. The UI
shows actual human and AI counts separately. AI participates in qualification and
can share the final victory; it is not presented as a real online user.

Private rooms also have an optional owner-controlled Expert AI filling switch,
so one human can start a normal 3–7-seat game against server-controlled bots.

## Phases and the final

- The server shuffles entrants and assigns tables. A remainder of 5/6 players
  forms a smaller table; a remainder below five receives byes to the next phase.
  Entrants with fewer prior byes get priority, with random order for ties.
- Matches run the existing rules and absolute 30-second turn deadlines. No
  player or client submits a winner or qualification result.
- Qualification waits until every table finishes and violation reviews are
  complete. Safe players with hidden violations do not advance. Bypassed
  entrants retain eligibility. The next phase begins after a 10-second break.
- Completed prior-phase tables are removed before new assignments. The mobile
  controller remains bound to its original table, preventing a delayed tap or
  snapshot from affecting the next phase. Return to the tournament lobby for the
  new assignment; it opens automatically when appropriate.
- At seven or fewer eligible entrants, there is one final table. The first two
  safe players after review become joint winners. If only two remain before the
  final, both win directly. Multiple disqualifications can leave an exceptional
  3/4-player final. Fewer than two eligible players cancels the event rather than
  awarding a disqualified player a win.
- If a table has no loser because everyone becomes safe, all eligible safe
  players advance; the phase may repeat without reducing the field.

## Expert strategy

The server Expert strategy samples 48 plausible opponent distributions from its
own hand, public played/cleared cards, public pile transfers, hand counts and
observed suit shortages. It evaluates pile-collection risk, opponents emptying,
and suit exhaustion. It never receives the actual opponent hands as strategy
inputs. It follows suit, handles shoot-out responses, chooses face-down draws
without looking at their faces, and avoids replaying the card it just collected
when another legal card is available.

Human-table AI thinks for approximately 1.5–3.5 seconds. All-AI tables progress
in the background on the server tick. Human timeouts still use the ordinary
legal timeout move policy. This implements the Expert difficulty; it is not a
claim that the AI is unbeatable or that all sampled predictions are correct.

## Pilot limits and deployment

Update BOTH the backend and the mobile app for these features. Older servers do
not understand tournament or Expert-fill requests. Use the updated standalone
server ZIP and the accompanying setup guide.

The pilot retains its existing single-process, in-memory design. Server restart
or redeployment loses events and rooms; app restart loses the guest credential.
Keep the app open. Disconnection does not pause a match. Active entrants cannot
leave to reclaim another hand. Eliminated players can watch standings or leave.

At most two waiting/running tournaments and 100 simultaneous game tables are
permitted as defensive limits. Functional 64/128-entrant simulations are tested,
but those limits are not measured free-host capacity. Real multi-phone traffic,
CPU/memory under internet load and free-plan behavior still require deployment
tests. No paid hosting or resources were created, and no revenue is assumed.

Before a public tournament launch, add persistent event/checkpoint recovery,
verified accounts, app-restart seat recovery, abuse controls and measured load
testing. Keep this version invite-only.
