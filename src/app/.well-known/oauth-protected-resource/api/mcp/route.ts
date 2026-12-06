import { mcpConfig, unavailable } from "@/lib/mcp/config";

export function GET() {
  const config = mcpConfig();
  if (config.problems) return unavailable(config.problems);
  return Response.json({
    resource: config.resource,
    authorization_servers: [config.issuer],
    bearer_methods_supported: ["header"],
  });
}
