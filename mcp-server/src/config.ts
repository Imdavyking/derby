import "dotenv/config";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined) {
    throw new Error(`Missing required env var ${name} — copy .env.example to .env and fill it in`);
  }
  return v;
}

export const config = {
  /** "testnet" or "mainnet" — passed straight to @injectivelabs/networks. */
  network: process.env.INJECTIVE_NETWORK ?? "testnet",
  /** Deployed derby-escrow contract address (inj1...). */
  contractAddress: process.env.CONTRACT_ADDRESS ?? "",
  /** Bank denom the contract was instantiated with, e.g. a testnet USDC peg. */
  denom: process.env.DENOM ?? "peggy0xB131f4A55907B10d1F0A50d8ab8FA09EC342cd74",
  /**
   * Mnemonic for the Derby relayer account. This one account plays the
   * oracle role (SubmitResult) and, for this hackathon build, also acts as
   * the demo signer for create/join actions driven through MCP tools —
   * see README "Custody model" for why, and the production plan to move
   * signing to each user's own wallet.
   */
  relayerMnemonic: process.env.RELAYER_MNEMONIC ?? "",
  /** EVM address the x402 facilitator settles score-check payments to. */
  payToAddress: process.env.PAY_TO_ADDRESS ?? "",
  /** Price of one /score call, in USDC, as a decimal string. */
  scorePriceUsdc: process.env.SCORE_PRICE_USDC ?? "0.01",
  /** football-data.org key (optional, free tier) for richer fixture data. */
  footballDataApiKey: process.env.FOOTBALL_DATA_API_KEY ?? "",
  port: Number(process.env.PORT ?? 8787),
};

export function assertChainConfigured() {
  required("CONTRACT_ADDRESS", config.contractAddress || undefined);
  required("RELAYER_MNEMONIC", config.relayerMnemonic || undefined);
}
