/**
 * x402 for Injective.
 *
 * The official x402 middleware packages (@x402/express, @x402/evm, @x402/svm,
 * @x402/avm) don't ship an Injective/Cosmos scheme as of this build — Base,
 * Solana, Stacks, and Algorand are covered, Injective isn't. Rather than bolt
 * on an unsupported "network" string to a scheme built for a different curve,
 * this implements the x402 wire protocol directly against Injective's LCD:
 *
 *   1. Client requests a protected resource with no X-PAYMENT header.
 *   2. Server replies 402 with an x402-shaped `accepts` array describing the
 *      required payment (asset, amount, payTo, resource).
 *   3. Client pays payTo the required amount in the required denom (a normal
 *      bank-module MsgSend — Injective finalizes in ~1 block, so we verify a
 *      *settled* tx rather than the sign-but-don't-broadcast pattern some
 *      x402 schemes use for slower chains).
 *   4. Client retries with X-PAYMENT: <tx hash>. Server looks the tx up on
 *      the LCD, confirms a transfer event of >= the required amount to
 *      payTo in the required denom, and only then serves the resource.
 *
 * This is the same "receipts, not promises" shape as the rest of Derby: the
 * check is a real chain query, not a signature the server takes on faith.
 */
import { getNetworkEndpoints, Network } from "@injectivelabs/networks";
import { config } from "./config.js";

export interface PaymentRequirements {
  x402Version: 1;
  accepts: Array<{
    scheme: "exact";
    network: string;
    payTo: string;
    asset: string;
    maxAmountRequired: string;
    resource: string;
    description: string;
  }>;
}

function network(): Network {
  return config.network === "mainnet" ? Network.Mainnet : Network.Testnet;
}

function lcdBase(): string {
  return getNetworkEndpoints(network()).rest;
}

/** USDC-on-Injective uses 6 decimals, same as native USDC elsewhere. */
function usdcToBaseUnits(usdc: string): string {
  const [whole, frac = ""] = usdc.split(".");
  const paddedFrac = (frac + "000000").slice(0, 6);
  return (BigInt(whole || "0") * 1_000_000n + BigInt(paddedFrac || "0")).toString();
}

export function buildRequirements(resource: string, description: string): PaymentRequirements {
  return {
    x402Version: 1,
    accepts: [
      {
        scheme: "exact",
        network: config.network === "mainnet" ? "injective-1" : "injective-888",
        payTo: config.payToAddress,
        asset: config.denom,
        maxAmountRequired: usdcToBaseUnits(config.scorePriceUsdc),
        resource,
        description,
      },
    ],
  };
}

interface TxEventAttribute {
  key: string;
  value: string;
}
interface TxEvent {
  type: string;
  attributes: TxEventAttribute[];
}

/**
 * Verify that `txHash` is a settled transaction paying at least
 * `requiredAmount` of `denom` to `payTo`. Throws with a human-readable
 * reason on any failure; callers should treat a throw as "payment not
 * verified" and respond 402 again.
 */
export async function verifyPayment(txHash: string): Promise<void> {
  const url = `${lcdBase()}/cosmos/tx/v1beta1/txs/${encodeURIComponent(txHash)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`could not fetch tx ${txHash} (status ${res.status})`);
  }
  const body = (await res.json()) as {
    tx_response?: { code: number; events?: TxEvent[]; logs?: Array<{ events: TxEvent[] }> };
  };
  const txResponse = body.tx_response;
  if (!txResponse) {
    throw new Error(`tx ${txHash} not found`);
  }
  if (txResponse.code !== 0) {
    throw new Error(`tx ${txHash} failed on-chain (code ${txResponse.code})`);
  }

  const events: TxEvent[] =
    txResponse.events ?? txResponse.logs?.flatMap((l) => l.events) ?? [];
  const required = BigInt(usdcToBaseUnits(config.scorePriceUsdc));

  const paid = events.some((event) => {
    if (event.type !== "transfer") return false;
    const attrs = Object.fromEntries(event.attributes.map((a) => [a.key, a.value]));
    if (attrs.recipient !== config.payToAddress) return false;
    // amount is formatted like "10000<denom>,5000ibc/..." — find our denom's chunk.
    const chunk = (attrs.amount ?? "")
      .split(",")
      .find((c) => c.endsWith(config.denom));
    if (!chunk) return false;
    const amount = BigInt(chunk.slice(0, -config.denom.length));
    return amount >= required;
  });

  if (!paid) {
    throw new Error(
      `tx ${txHash} does not contain a transfer of >= ${config.scorePriceUsdc} ${config.denom} to ${config.payToAddress}`,
    );
  }
}
