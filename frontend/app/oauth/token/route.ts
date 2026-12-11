import { ACCESS_TTL, clientTag, json, open, REFRESH_TTL, s256, seal } from "@/lib/oauth";

// Exchanges a code (with its PKCE verifier) or a refresh token for an access token
// that carries the signed-in wallet address.
export const dynamic = "force-dynamic";

const fail = (error: string, error_description: string) => json({ error, error_description }, 400);

export async function POST(request: Request) {
  const type = request.headers.get("content-type") ?? "";
  const raw = await request.text();
  const p = type.includes("json") ? new Map(Object.entries(JSON.parse(raw || "{}")).map(([k, v]) => [k, String(v)])) : new URLSearchParams(raw);
  const clientId = p.get("client_id") ?? "";
  let address: string;
  if (p.get("grant_type") === "authorization_code") {
    const code = open<{ a: string; c: string; r: string; ch: string }>("code", p.get("code"));
    if (!code) return fail("invalid_grant", "The code is invalid or expired");
    if (code.c !== clientTag(clientId)) return fail("invalid_grant", "The code was issued to another client");
    if (code.r !== p.get("redirect_uri")) return fail("invalid_grant", "redirect_uri does not match");
    if (s256(p.get("code_verifier") ?? "") !== code.ch) return fail("invalid_grant", "PKCE verification failed");
    address = code.a;
  } else if (p.get("grant_type") === "refresh_token") {
    const refresh = open<{ a: string; c: string }>("refresh", p.get("refresh_token"));
    if (!refresh || refresh.c !== clientTag(clientId)) return fail("invalid_grant", "The refresh token is invalid or expired");
    address = refresh.a;
  } else {
    return fail("unsupported_grant_type", "Use authorization_code or refresh_token");
  }
  const c = clientTag(clientId);
  return json({
    access_token: seal("access", { a: address, c }, ACCESS_TTL),
    token_type: "Bearer",
    expires_in: ACCESS_TTL,
    refresh_token: seal("refresh", { a: address, c }, REFRESH_TTL),
    scope: "liquidate",
  });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } });
