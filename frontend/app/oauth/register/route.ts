import { json, seal } from "@/lib/oauth";

// RFC 7591 dynamic client registration. Nothing is stored: the client id itself
// carries the client's name and redirect URIs, signed by us.
export const dynamic = "force-dynamic";

const okRedirect = (u: unknown) => {
  try {
    const url = new URL(String(u));
    return url.protocol === "https:" || (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
  } catch {
    return false;
  }
};

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const redirects: unknown[] = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (!redirects.length || !redirects.every(okRedirect)) return json({ error: "invalid_redirect_uri", error_description: "redirect_uris must be https, or http on localhost" }, 400);
  const name = String(body.client_name ?? "Your AI agent").slice(0, 60);
  const client_id = seal("client", { n: name, r: redirects }, 10 * 365 * 86_400);
  return json(
    { client_id, client_name: name, redirect_uris: redirects, token_endpoint_auth_method: "none", grant_types: ["authorization_code", "refresh_token"], response_types: ["code"] },
    201,
  );
}

export const OPTIONS = () => new Response(null, { status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type", "access-control-allow-methods": "POST" } });
