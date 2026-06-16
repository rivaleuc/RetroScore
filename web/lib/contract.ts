"use client";

import { createClient } from "genlayer-js";
import { testnetBradbury } from "genlayer-js/chains";

export const CONTRACT_ADDRESS = (process.env.NEXT_PUBLIC_CONTRACT_ADDRESS ??
  "0xC6A0deF8eDA43287ACD1e37885A56178345F58B0") as `0x${string}`;

export const FAUCET_URL = "https://testnet-faucet.genlayer.foundation/";
export const EXPLORER_URL = "https://explorer-bradbury.genlayer.com";

export type ClaimSummary = {
  idx: number;
  submitter: string;
  description: string;
  payout_wei: number | bigint;
  score: number;
  approved: boolean;
  assessed: boolean;
  paid: boolean;
};

export type Claim = ClaimSummary & {
  exists: boolean;
  evidence_urls: string;
  reasoning: string;
};

export type Stats = {
  total_claims: number;
  assessed: number;
  approved: number;
  paid: number;
  treasury_wei: number | bigint;
  total_paid_wei: number | bigint;
};

type InjectedProvider = {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  isMetaMask?: boolean;
  providers?: InjectedProvider[];
};

declare global {
  interface Window {
    ethereum?: InjectedProvider;
  }
}

const BRADBURY_CHAIN_ID_HEX = `0x${(4221).toString(16)}`;

function pickProvider(): InjectedProvider | null {
  if (typeof window === "undefined") return null;
  const eth = window.ethereum;
  if (!eth) return null;
  if (Array.isArray(eth.providers) && eth.providers.length) {
    const mm = eth.providers.find((p) => p.isMetaMask);
    if (mm) return mm;
    return eth.providers[0];
  }
  return eth;
}

const NO_WALLET_MSG =
  "No EVM wallet detected. Install MetaMask, Rabby, Coinbase Wallet, Brave Wallet, or any injected wallet to continue.";

async function ensureBradburyChain(provider: InjectedProvider) {
  const current = await provider.request({ method: "eth_chainId" });
  if (current === BRADBURY_CHAIN_ID_HEX) return;
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: BRADBURY_CHAIN_ID_HEX }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902 || code === -32603) {
      await provider.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: BRADBURY_CHAIN_ID_HEX,
            chainName: "GenLayer Bradbury Testnet",
            rpcUrls: ["https://rpc-bradbury.genlayer.com"],
            nativeCurrency: { name: "GEN Token", symbol: "GEN", decimals: 18 },
            blockExplorerUrls: ["https://explorer-bradbury.genlayer.com/"],
          },
        ],
      });
    } else {
      throw err;
    }
  }
}

export async function connectWallet(): Promise<`0x${string}`> {
  const provider = pickProvider();
  if (!provider) throw new Error(NO_WALLET_MSG);
  const accounts = (await provider.request({
    method: "eth_requestAccounts",
  })) as string[];
  if (!accounts?.length) throw new Error("No accounts returned");
  await ensureBradburyChain(provider);
  return accounts[0] as `0x${string}`;
}

function client(account?: `0x${string}`) {
  const provider = pickProvider();
  if (!provider) throw new Error(NO_WALLET_MSG);
  return createClient({
    chain: testnetBradbury,
    account,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    provider: provider as any,
  });
}

// ----- reads -----

export async function getStats(): Promise<Stats> {
  return (await client().readContract({
    address: CONTRACT_ADDRESS,
    functionName: "stats",
    args: [],
  })) as Stats;
}

export async function listClaims(offset: number, limit: number): Promise<ClaimSummary[]> {
  return (await client().readContract({
    address: CONTRACT_ADDRESS,
    functionName: "list_claims",
    args: [offset, limit],
  })) as ClaimSummary[];
}

export async function getClaim(idx: number): Promise<Claim> {
  return (await client().readContract({
    address: CONTRACT_ADDRESS,
    functionName: "get_claim",
    args: [idx],
  })) as Claim;
}

// ----- writes -----

export async function submitClaim(
  account: `0x${string}`,
  description: string,
  evidenceUrls: string,
  payoutWei: bigint,
): Promise<string> {
  return (await client(account).writeContract({
    address: CONTRACT_ADDRESS,
    functionName: "submit_claim",
    args: [description, evidenceUrls, Number(payoutWei)],
    value: BigInt(0),
  })) as string;
}

export async function assessClaim(account: `0x${string}`, idx: number): Promise<string> {
  return (await client(account).writeContract({
    address: CONTRACT_ADDRESS,
    functionName: "assess_claim",
    args: [idx],
    value: BigInt(0),
  })) as string;
}

export async function payOut(account: `0x${string}`, idx: number): Promise<string> {
  return (await client(account).writeContract({
    address: CONTRACT_ADDRESS,
    functionName: "pay_out",
    args: [idx],
    value: BigInt(0),
  })) as string;
}

export async function fundTreasury(account: `0x${string}`, valueWei: bigint): Promise<string> {
  return (await client(account).writeContract({
    address: CONTRACT_ADDRESS,
    functionName: "fund_treasury",
    args: [],
    value: valueWei,
  })) as string;
}

export async function waitForReceipt(account: `0x${string}`, hash: string) {
  return await client(account).waitForTransactionReceipt({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    hash: hash as any,
    interval: 3000,
    retries: 100,
  });
}
