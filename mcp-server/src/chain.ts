/**
 * Injective chain access for the Derby MCP server.
 *
 * IMPORTANT: Injective accounts use eth_secp256k1 keys, not the plain
 * secp256k1 that @cosmjs/proto-signing's DirectSecp256k1HdWallet produces.
 * A wallet built with generic CosmJS would derive a different address and
 * produce signatures the chain rejects. @injectivelabs/sdk-ts's PrivateKey +
 * MsgBroadcasterWithPk handle the correct curve and tx encoding.
 *
 * Custody model (read this before wiring up real funds):
 * This hackathon build derives four demo accounts (oracle/alice/bob/carol)
 * from ONE relayer mnemonic via distinct HD paths, purely so a judge can run
 * the full create -> join -> submit-result -> settle flow from the MCP tools
 * without standing up a frontend wallet integration first. The *contract*
 * itself is genuinely non-custodial — anyone's own wallet can call JoinPool
 * directly. Production Derby would drop the alice/bob/carol demo signers
 * entirely and have each participant sign with their own wallet
 * (Keplr/Leap/MetaMask via Injective's wallet strategies), leaving the MCP
 * server holding only the oracle key needed for SubmitResult.
 */
import { HDNodeWallet } from "ethers";
import {
  ChainGrpcWasmApi,
  MsgBroadcasterWithPk,
  MsgExecuteContractCompat,
  PrivateKey,
} from "@injectivelabs/sdk-ts";
import { Network, getNetworkEndpoints } from "@injectivelabs/networks";
import { config, assertChainConfigured } from "./config.js";

export type DemoRole = "oracle" | "alice" | "bob" | "carol";

const ROLE_INDEX: Record<DemoRole, number> = {
  oracle: 0,
  alice: 1,
  bob: 2,
  carol: 3,
};

function derivationPath(index: number): string {
  // Injective uses the Ethereum coin type (60), same as MetaMask.
  return `m/44'/60'/0'/0/${index}`;
}

function rawPrivateKeyHex(role: DemoRole): string {
  if (!config.relayerMnemonic) {
    throw new Error("RELAYER_MNEMONIC is not set — see .env.example");
  }
  const node = HDNodeWallet.fromPhrase(
    config.relayerMnemonic,
    undefined,
    derivationPath(ROLE_INDEX[role]),
  );
  return node.privateKey;
}

export function getPrivateKeyHex(role: DemoRole = "oracle"): string {
  return rawPrivateKeyHex(role);
}

export function getInjectiveAddress(role: DemoRole = "oracle"): string {
  return PrivateKey.fromHex(rawPrivateKeyHex(role)).toBech32();
}

function network(): Network {
  return config.network === "mainnet" ? Network.Mainnet : Network.Testnet;
}

function wasmApi(): ChainGrpcWasmApi {
  const endpoints = getNetworkEndpoints(network());
  return new ChainGrpcWasmApi(endpoints.grpc);
}

/** Fund coin, as accepted by MsgExecuteContractCompat's `funds` field. */
export interface Fund {
  denom: string;
  amount: string;
}

/**
 * Sign and broadcast one ExecuteMsg variant against the derby-escrow
 * contract as the given demo role.
 *
 * `action` must match the snake_case ExecuteMsg variant name exactly as
 * cw_serde emits it (e.g. "create_pool", "join_pool", "submit_result",
 * "settle_pool", "cancel_pool", "claim_refund") — confirmed against the
 * contract's own serialization in tests/integration.rs.
 */
export async function executeContract(
  role: DemoRole,
  action: string,
  payload: Record<string, unknown>,
  funds: Fund[] = [],
): Promise<{ txHash: string; sender: string }> {
  assertChainConfigured();
  const privateKeyHex = rawPrivateKeyHex(role);
  const sender = getInjectiveAddress(role);

  const msg = MsgExecuteContractCompat.fromJSON({
    contractAddress: config.contractAddress,
    sender,
    exec: {
      action,
      msg: payload,
    },
    funds,
  });

  const response = await new MsgBroadcasterWithPk({
    privateKey: privateKeyHex,
    network: network(),
  }).broadcast({ msgs: msg });

  return { txHash: response.txHash, sender };
}

export async function queryContract<T>(query: Record<string, unknown>): Promise<T> {
  assertChainConfigured();
  const api = wasmApi();
  const response = await api.fetchSmartContractState(config.contractAddress, query);
  const raw = Buffer.from(response.data).toString("utf-8");
  return JSON.parse(raw) as T;
}
