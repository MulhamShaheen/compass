# Compass MCP rollout

The first release supports one conversation from start to finish. Ask “What’s my next step?”, do the work, then say “I finished it in 30 minutes.” The assistant records the checkpoint and Compass shows the result in Today. An existing next step gives this first write a stable identifier and lets the release reuse Compass’s retry and conflict handling.

## First release

1. **Connect one assistant and ship the read.** Serve MCP Streamable HTTP over HTTPS at `/api/mcp` on the hosted Compass app. Authorize the assistant with OAuth and run its requests as the signed-in Supabase user. Verify row-level access with two accounts. Register `get_today` and return the character's local date, main quest ID and title, and optional next-step ID and text. Try the tool from the intended assistant as soon as it can answer the first question.
2. **Add one write.** Register `complete_next_step` with quest ID, observed step ID, and minutes. Use the observed step text as the checkpoint title and default the timestamp to the current Compass time. Share the checkpoint operation in [quests.ts](../src/lib/actions/quests.ts) and extract only the context it needs from [run.ts](../src/lib/actions/run.ts). Preserve validation, scoring, unlocks and persistence for both callers. Return the checkpoint ID. If the step changed, refresh Today and show the new step to the user before recording anything.
3. **Verify the conversation and release.** Start with a character that has a next step. Confirm the assistant can read it, complete it, and read the updated Today. Open Compass and verify the checkpoint, minutes, points and cleared step. Replay the completion and verify one checkpoint and one points award. Change the step in Compass between reading and completing it and verify the replacement survives. Also check the empty state so the assistant can say when there is no next step.

## Expand in independently releasable groups

| Order | User workflow | Deliverable |
| --- | --- | --- |
| 1 | “Set my next step” and “Log work on another quest” | Add quest lookup, next-step editing and general checkpoint logging. Handle ambiguous quest names and give general checkpoint writes a retry key before release. |
| 2 | “Check off my habit” and “Help me reflect on my week” | Add daily habits, inner weather, journal and reflection, then weekly review and quest management. Reuse each action's existing unlock and date rules. |
| 3 | “Find a free hour” and “Put this event on my calendar” | Add availability and event tools. Expose publishing to Google as a distinct action with its own permission and use the existing browser consent flow. |
| 4 | Onboarding, profile, export and remaining workflows | Walk the product screens and record the tool or direct app handoff for each user-facing action. |

For each group, run a representative request in the assistant and verify the result in Compass. The first release is usable on its own and can ship before any expansion group.

## Connect the hosted read milestone

1. Apply the MCP reader migration with the existing migration runner. In Supabase, register your assistant as an OAuth client with its exact callback URL. Configure the OAuth Server consent path as `/mcp/consent` on the Compass site. Keep dynamic client registration disabled.
2. Set `COMPASS_MCP_RESOURCE` to the canonical HTTPS URL ending in `/api/mcp` and `COMPASS_MCP_CLIENT_ID` to the registered client UUID. Insert those same values into `compass_private.mcp_clients (client_id, resource)` using the SQL editor.
3. Enable the Custom Access Token hook `public.compass_access_token_hook` before connecting the assistant. It leaves browser sessions alone and issues audience-bound reader tokens for registered clients. It rejects unlisted OAuth clients. For projects with an existing token hook or other OAuth clients, integrate the Compass branch into the existing hook before enabling the client.
4. Configure the assistant with the resource URL, the registered client ID and its secret if the client is confidential. Start authorization. If prompted to sign in, paste the email link or enter the email code on the Compass consent page. Approve the connection and ask “What’s my next step?” The public discovery document is at `/.well-known/oauth-protected-resource/api/mcp`.
5. Before hosted release, exercise consent and revocation and compare results for two distinct test accounts. The write tool remains a subsequent milestone.
