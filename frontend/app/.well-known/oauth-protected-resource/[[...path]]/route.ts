import { json, origin } from "@/lib/oauth";

// RFC 9728: tells an MCP client which authorization server guards /mcp.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const o = origin(request);
  return json({ resource: `${o}/mcp`, authorization_servers: [o], bearer_methods_supported: ["header"], scopes_supported: ["liquidate"], resource_name: "Praetor" });
}
