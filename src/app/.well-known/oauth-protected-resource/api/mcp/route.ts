import { mcpConfig } from "@/lib/mcp/config";

export function GET() {
  const config = mcpConfig();
  if (!config) return new Response(null, { status: 503 });
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
  });
}
