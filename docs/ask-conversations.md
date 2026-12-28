# Ask conversations

Saved chats belong to one signed-in user in one organization. Opening Ask selects the most recent visible chat for that view. Saved chats lets users switch to another view and chat together. New chat starts empty. Start new chat from this answer creates a separate copy of the selected evidence answer in its original scope. The server derives the source and destination and never copies pending actions. Existing scope-only histories remain available.

## What reaches the model

A follow-up can refer to the selected answer and up to three related questions. The latest 20 pairs are available when reopening a conversation. The selected answer supplies run IDs. Prior answers are context only and require matching call, run, turn, speaker and text before reuse. A single verified buyer cue with a visible reply can add one practice hint. The independent reviewer sees only source evidence. Sales status uses authorized CRM records. A multi-call answer cannot supply a unique deal for “Did this close?”

For a topic search outside a specific report or call, the handler looks past a full recent page using at most six search terms and eight additional matching run IDs. The database checks the latest visible run per call. Retrieval still samples up to six calls within 26,000 transcript characters. A sampled answer cannot establish an organization-wide rate. Descriptive openings and CRM queries use separate paths.

## Release order

1. Apply the additive 20261228000124_ask_threads.sql migration after the existing Ask history and reviewed-action migrations. Verify both invoker functions with two signed-in users and revoked call access.
2. Release coaching-ask and coaching-practice with their shared dependencies before the browser bundle. Older handlers do not isolate thread IDs. If rolling back, take the new UI out of service first. Preserve stored history.
3. Check opening a prior chat, selecting an older question, asking a short follow-up, branching and returning to the original. Check an unlinked CRM call, a withdrawn permission and a contact restriction. Monitor latency of the archive lookup on larger workspaces.

## Local checks

Run the application test suite with Vitest, the TypeScript build, and the Node 24 handler smoke test with `node --experimental-transform-types scripts/ask-openings-smoke.mjs`. The storage tests execute the migration in PGlite with fixture permissions. The smoke test uses a local client double and rejects external requests.

## Partial answers and follow-ups

Ask resolves the requested rep before selecting a sample. A cited follow-up must still match the authorized transcript. A request about an earlier suggestion is handled as a historical question. An explicit rewrite request can include a proposed line. For a plain factual question, remove unsolicited script segments before the evidence review.

The existing second model request checks whether each example independently answers the question. If one claim lacks sufficient evidence, a self-contained observation from one call can survive with its original source IDs. A contradiction, an incomplete review, a duplicate verdict or a mismatched quote invalidates the draft. Recommendations and comparisons require the complete verified answer. Only the returned examples and citations enter saved history. The review flag belongs to Ask alone and does not change the behavior evidence schema.

When testing, verify that contact restrictions take priority, a change of representative clears the previous sample, and selecting an older answer reopens its own evidence. Test the two-question flow with a factual question about a specific buyer concern followed by “How could I respond to that?” A draft response must stay distinct from historical speech.
