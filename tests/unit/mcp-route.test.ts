import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GET } from "@/app/.well-known/oauth-protected-resource/api/mcp/route";
import { POST } from "@/app/api/mcp/route";

const auth = vi.hoisted(() => ({ getClaims: vi.fn(), from: vi.fn() }));
vi.mock("@supabase/supabase-js", () => ({
  createClient: () => ({ auth, from: auth.from }),
}));
const resource = "https://compass.example/api/mcp";
const issuer = "https://db.example/auth/v1";
const claims = { sub: "owner", role: "compass_mcp_reader", aud: resource, client_id: "assistant", iss: issuer };
function rpc(method: string, params = {}, headers = { authorization: "Bearer example" }) {
  return POST(new Request(resource, { method: "POST", headers: {
    accept: "application/json, text/event-stream", "content-type": "application/json", ...headers,
  }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }));
}
beforeEach(() => {
  vi.stubEnv("COMPASS_STORE", "supabase");
  vi.stubEnv("COMPASS_MCP_RESOURCE", resource);
  vi.stubEnv("COMPASS_MCP_CLIENT_ID", claims.client_id);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "publishable");
  auth.getClaims.mockResolvedValue({ data: { claims } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });

it("advertises discovery to an assistant without a browser session", async () => {
  const response = await rpc("tools/list", {}, { authorization: "" });
  expect(response.status).toBe(401);
  expect(response.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource/api/mcp");
  expect(await GET().json()).toMatchObject({ resource, authorization_servers: [issuer] });
});

it.each([{ aud: "authenticated" }, { client_id: "other" }, { iss: "other" }, { role: "authenticated" }])(
  "rejects tokens with mismatched claims %o", async override => {
    auth.getClaims.mockResolvedValue({ data: { claims: { ...claims, ...override } } });
    expect((await rpc("tools/list")).status).toBe(401);
    expect(auth.from).not.toHaveBeenCalled();
  });

it("initializes and advertises only the Today read tool", async () => {
  const init = await rpc("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  expect((await init.json()).result.serverInfo.name).toBe("compass");
  const list = await rpc("tools/list");
  expect((await list.json()).result.tools.map((t: { name: string }) => t.name)).toEqual(["get_today"]);
});

it("returns the character date and handles a missing next step", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-06T23:00:00Z"));
  auth.from.mockImplementation((table: string) => {
    const data = table === "profiles" ? { timezone: "Europe/Moscow", dev_day_offset: 1 } :
      table === "quests" ? [{ id: "q", title: "Learn piano" }] : null;
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
      order: () => ({ data }), maybeSingle: () => ({ data }) };
    return query;
  });
  try {
    const result = await rpc("tools/call", { name: "get_today", arguments: {} });
    expect((await result.json()).result.structuredContent).toEqual({
      date: "2026-12-08", mainQuests: [{ id: "q", title: "Learn piano" }], nextStep: null,
    });
  } finally { vi.restoreAllMocks(); }
});

it("reports each blocking setting without echoing its value", async () => {
  vi.stubEnv("COMPASS_MCP_CLIENT_ID", "");
  vi.stubEnv("COMPASS_MCP_RESOURCE", "invalid-private-value");
  const response = GET();
  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  const body = await response.text();
  expect(body).toContain("COMPASS_MCP_CLIENT_ID");
  expect(body).toContain("COMPASS_MCP_RESOURCE");
  expect(body).not.toContain("invalid-private-value");
});
