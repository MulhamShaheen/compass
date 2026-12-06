import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import type { Database } from "@/lib/db/types";
import { mcpConfig, unavailable } from "@/lib/mcp/config";
import { checkpointMinutes } from "@/lib/game/checkpoint-minutes";
import { dayKey } from "@/lib/time";

export async function POST(request: Request) {
  console.info("Compass MCP: received POST");
  const config = mcpConfig();
  if (config.problems) return unavailable(config.problems);
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(config.resource).origin) return new Response(null, { status: 403 });

  function unauthorized(reason: string) {
    console.info("Compass MCP: authentication challenge", reason);
    return new Response(null, {
      status: 401,
      headers: { "WWW-Authenticate": `Bearer resource_metadata="${config.metadata}"`, "Cache-Control": "no-store" },
    });
  }
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return unauthorized("missing bearer token");

  const db = createClient<Database>(config.url, config.key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await db.auth.getClaims(token);
  const claims = data?.claims;
  if (error || !claims?.sub) return unauthorized("token verification failed");
  if (claims.iss !== config.issuer) return unauthorized("issuer mismatch");
  if (claims.aud !== config.resource) return unauthorized("audience mismatch");
  const reader = claims.client_id === config.clientId && claims.role === "compass_mcp_reader";
  const writer = !!config.writerClientId && claims.client_id === config.writerClientId && claims.role === "compass_mcp_writer";
  if (!reader && !writer) return unauthorized("client or role mismatch");

  const userId = claims.sub;
  const server = new McpServer({ name: "compass", version: "0.1.0" });
  server.registerTool("get_today", {
    description: "Read the Compass local date, active main quests and saved next step.",
    inputSchema: z.object({}).strict(),
    annotations: { readOnlyHint: true },
  }, async () => {
    const [profile, quests, step] = await Promise.all([
      db.from("profiles").select("timezone, dev_day_offset").eq("user_id", userId).maybeSingle(),
      db.from("quests").select("id, title").eq("user_id", userId).eq("type", "main").eq("status", "active").order("id"),
      db.from("today_next_steps").select("id, questId:quest_id, title, day").eq("user_id", userId).maybeSingle(),
    ]);
    if (profile.error || quests.error || step.error) {
      return { isError: true, content: [{ type: "text", text: "Compass could not load Today." }] };
    }
    const now = new Date(Date.now() + (profile.data?.dev_day_offset ?? 0) * 86400000);
    const today = { date: dayKey(now, profile.data?.timezone ?? "UTC"), mainQuests: quests.data, nextStep: step.data };
    return { structuredContent: today, content: [{ type: "text", text: JSON.stringify(today) }] };
  });
  if (writer) {
    server.registerTool("complete_next_step", {
      description: "Complete the saved step observed in get_today with the minutes the user reports.",
      inputSchema: z.object({ stepId: z.uuid(), questId: z.uuid(), minutes: checkpointMinutes }).strict(),
      annotations: { readOnlyHint: false, idempotentHint: true },
    }, async ({ stepId, questId, minutes }) => {
      const { data: checkpointId, error } = await db.rpc("mcp_complete_next_step", {
        p_step: stepId, p_quest: questId, p_minutes: minutes,
      });
      if (error || !checkpointId) {
        const text = error ? "Compass could not confirm completion. Retry with the same arguments."
          : "The saved step changed or the completion differs. Read Today again before recording anything.";
        return { isError: true, content: [{ type: "text", text }] };
      }
      return { structuredContent: { checkpointId }, content: [{ type: "text", text: checkpointId }] };
    });
  }
  const transport = new WebStandardStreamableHTTPServerTransport({ enableJsonResponse: true });
  await server.connect(transport);
  try {
    const response = await transport.handleRequest(request);
    console.info("Compass MCP: authenticated response", response.status);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } finally {
    await server.close();
  }
}
