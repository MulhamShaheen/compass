# Compass MCP handover

## Starting point · 7 December 2026

The hosted ChatGPT plugin completed an authenticated `get_today` call against production. The result contained `date`, `mainQuests` and `nextStep`. Use that call as the smoke test before and after the next change. Production consent and token exchange succeeded. Hosted revocation and isolation between two real test accounts still need verification. The current tool catalog contains one read tool.

## Next change · complete a saved step

The user should be able to ask “What’s my next step?”, do it, and say “I finished it in 30 minutes.” Deliver that one write before expanding to general checkpoint creation.

1. **Define write authorization first.** The current hook issues `compass_mcp_reader`, and the consent page promises read access. Design an explicit write grant and updated consent for completing the user's own saved step. A previously authorized reader must keep reader-only privileges until the user grants write access. Verify enforcement both at the tool and at the database.
2. **Reuse checkpoint semantics.** Start with `createCheckpoint` in [quests.ts](../src/lib/actions/quests.ts), its persistence in [store.ts](../src/lib/db/store.ts), and the [atomic next-step SQL operation](../supabase/migrations/20261124010000_today_next_step.sql). The existing RPC can also set or clear steps. Limit the assistant’s database permission to the completion operation. Share the underlying rules with the web action and preserve validation, scoring and unlock processing.
3. **Implement the tool.** Register `complete_next_step` alongside [get_today](../src/app/api/mcp/route.ts). Take the observed step ID, quest ID and minutes. Resolve the owner from the verified token, use the stored step title and Compass clock, and return the checkpoint ID. On a stale step, tell the assistant to read Today again. An identical retry after success should return the original checkpoint ID even though the saved step has been cleared.
4. **Verify before rollout.** Test an empty step, invalid minutes, concurrent completions, a retry after a lost response, and a phone edit between read and write. Confirm a single checkpoint, the correct points and minutes, and preservation of a replacement step. Check that reader tokens cannot write and a second account cannot complete the first account’s step. Run the existing unit and type checks, apply the new migration before enabling the tool, then exercise the conversation with a write-enabled test account. Compare the refreshed Today view and logbook with the assistant’s result.

For environment setup, diagnosis and later feature groups, see the [rollout guide](MCP_ROLLOUT.md).

## Write authorization implementation

The writer identity uses a separate OAuth registration so approving the reader or refreshing an existing reader token continues to grant read access. The migration defaults every existing client to reader. The endpoint checks the verified client ID and role together. The writer inherits the Today read permissions and can execute the completion RPC. Only writer connections see the completion tool.

Apply both December 7 migrations before deploying the endpoint with a writer client configured. Register a fresh confidential OAuth client with the assistant callback. Set its UUID as `COMPASS_MCP_WRITER_CLIENT_ID`, and insert a new row in `compass_private.mcp_clients` with that ID, the canonical resource and `completion_client = true`. Keep the original reader registration. Connect the new client and review the completion permission on its consent screen. Verify the old client can still read Today and that a refreshed reader token cannot invoke the completion RPC directly.

## Completion verification

The tool accepts the observed step ID, quest ID and minutes. PostgreSQL uses the signed-in owner, saved title and shifted Compass clock. The completion reuses the web app’s atomic next-step operation. An identical retry returns the committed checkpoint ID. A stale step returns an instruction to read Today again.

Run the database regression against a fresh disposable PostgreSQL cluster using `MCP_TEST_DATABASE_URL` and `node tests/postgres/mcp-completion.mjs`. It creates database roles and a synthetic Auth schema. It exercises concurrent connections, reader denial, account isolation, stale and empty steps, minute limits, retries, point thresholds and unlock log entries.

Hosted verification still requires a write-enabled test account. Complete a saved test step, compare its title, minutes and points in Today and the logbook, then repeat the call and confirm a single checkpoint. Revoke the test connection and verify refresh fails. Recheck isolation with two hosted accounts.
