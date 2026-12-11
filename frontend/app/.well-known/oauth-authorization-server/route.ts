import { json, origin } from "@/lib/oauth";

// RFC 8414: where to register, log in (sign with your wallet) and get a token.
export const dynamic = "force-dynamic";

export function GET(request: Request) {
  const o = origin(request);
  return json({
    issuer: o,
    authorization_endpoint: `${o}/app/authorize`,
    token_endpoint: `${o}/oauth/token`,
    registration_endpoint: `${o}/oauth/register`,
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: ["liquidate"],
  });
}
