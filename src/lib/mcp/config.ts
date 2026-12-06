import { isLocalMode, supabaseEnv } from "@/lib/supabase/env";

export function mcpConfig() {
  const resource = process.env.COMPASS_MCP_RESOURCE?.trim();
  const clientId = process.env.COMPASS_MCP_CLIENT_ID?.trim();
  const writerClientId = process.env.COMPASS_MCP_WRITER_CLIENT_ID?.trim();
  const problems: string[] = [];
  if (isLocalMode()) problems.push("COMPASS_STORE is set to local.");
  if (!clientId) problems.push("COMPASS_MCP_CLIENT_ID is missing.");
  if (writerClientId && writerClientId === clientId) problems.push("The writer needs a separate OAuth client registration.");
  const endpoint = resource ? URL.parse(resource) : null;
  if (!resource) problems.push("COMPASS_MCP_RESOURCE is missing.");
  else if (endpoint?.protocol !== "https:" || resource !== endpoint.origin + "/api/mcp") {
    problems.push("COMPASS_MCP_RESOURCE must be the canonical HTTPS origin followed by /api/mcp.");
  }
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL) problems.push("NEXT_PUBLIC_SUPABASE_URL is missing.");
  if (!process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) problems.push("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY is missing.");
  if (problems.length || !clientId || !endpoint || !resource) return { problems } as const;

  const { url, key } = supabaseEnv();
  return { resource, clientId, writerClientId, url, key, issuer: url.replace(/\/$/, "") + "/auth/v1",
    metadata: endpoint.origin + "/.well-known/oauth-protected-resource/api/mcp" } as const;
}

export function unavailable(problems: string[]) {
  return Response.json({ error: "Compass MCP configuration is incomplete.", problems }, {
    status: 503, headers: { "Cache-Control": "no-store" },
  });
}
