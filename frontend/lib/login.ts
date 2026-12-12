/**
 * The text a wallet signs to sign in to the hosted MCP server. Browser and server build it the same way.
 * It names where the agent gets sent back to and carries the agent's PKCE challenge, so a signature
 * only works for this one sign-in: replayed for another client, its code can't be redeemed.
 */
export function loginMessage(o: { client: string; address: string; issuedAt: string; returnsTo: string; challenge: string }) {
  return [
    "Sign in to Praetor",
    "",
    `${o.client} wants to liquidate trades on Praetor for you. Its fees go to this wallet.`,
    "This is not a transaction and costs nothing.",
    "",
    `Wallet: ${o.address}`,
    `Returns to: ${o.returnsTo}`,
    `Request: ${o.challenge}`,
    `Issued: ${o.issuedAt}`,
  ].join("\n");
}
