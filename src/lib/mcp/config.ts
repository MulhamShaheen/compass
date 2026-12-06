import { isLocalMode, supabaseEnv } from "@/lib/supabase/env";

export function mcpConfig() {
  const resource = process.env.COMPASS_MCP_RESOURCE;
  const clientId = process.env.COMPASS_MCP_CLIENT_ID;
  if (isLocalMode() || !resource || !clientId) return null;
  const endpoint = new URL(resource);
  if (endpoint.protocol !== "https:" || resource !== endpoint.origin + "/api/mcp") return null;
  const { url, key } = supabaseEnv();
  return { resource, clientId, url, key, issuer: url.replace(/\/$/, "") + "/auth/v1",
    metadata: endpoint.origin + "/.well-known/oauth-protected-resource/api/mcp" };
}
