/** The text a wallet signs to sign in to the hosted MCP server. Browser and server build it the same way. */
export function loginMessage(o: { client: string; address: string; issuedAt: string }) {
  return [
    "Sign in to Praetor",
    "",
    `${o.client} wants to liquidate trades on Praetor for you. Its fees go to this wallet.`,
    "This is not a transaction and costs nothing.",
    "",
    `Wallet: ${o.address}`,
    `Issued: ${o.issuedAt}`,
  ].join("\n");
}
