export function mcpConsentPath(authorizationId: unknown): string | null {
  if (typeof authorizationId !== "string" || !/^[a-zA-Z0-9_-]{1,256}$/.test(authorizationId)) return null;
  return "/mcp/consent?" + new URLSearchParams({ authorization_id: authorizationId });
}
