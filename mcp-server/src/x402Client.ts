/**
 * Client half of x402 for Injective: pay the facilitator's own quoted price,
 * then retry with the resulting tx hash as proof. Used by the check_score
 * MCP tool so that going through an agent stays frictionless for the end
 * user, while the underlying resource is genuinely payment-gated — see
 * src/httpServer.ts and src/x402.ts for the server side of the same wire.
 */
import { MsgBroadcasterWithPk, MsgSend } from "@injectivelabs/sdk-ts";
import { Network } from "@injectivelabs/networks";
import { config } from "./config.js";
import type { PaymentRequirements } from "./x402.js";

function network(): Network {
  return config.network === "mainnet" ? Network.Mainnet : Network.Testnet;
}

async function payRequirement(
  privateKeyHex: string,
  fromAddress: string,
  req: PaymentRequirements["accepts"][number],
): Promise<string> {
  const msg = MsgSend.fromJSON({
    amount: { denom: req.asset, amount: req.maxAmountRequired },
    srcInjectiveAddress: fromAddress,
    dstInjectiveAddress: req.payTo,
  });
  const response = await new MsgBroadcasterWithPk({
    privateKey: privateKeyHex,
    network: network(),
  }).broadcast({ msgs: msg });
  return response.txHash;
}

export async function payAndFetch(
  url: string,
  payerPrivateKeyHex: string,
  payerAddress: string,
): Promise<unknown> {
  const first = await fetch(url);
  if (first.ok) {
    return first.json();
  }
  if (first.status !== 402) {
    throw new Error(`unexpected status ${first.status} from ${url}`);
  }

  const requirements = (await first.json()) as PaymentRequirements;
  const requirement = requirements.accepts[0];
  if (!requirement) {
    throw new Error(`402 response from ${url} had no payment options`);
  }

  const txHash = await payRequirement(payerPrivateKeyHex, payerAddress, requirement);

  const second = await fetch(url, { headers: { "X-PAYMENT": txHash } });
  if (!second.ok) {
    const body = await second.text();
    throw new Error(`payment sent (${txHash}) but resource still returned ${second.status}: ${body}`);
  }
  return second.json();
}
