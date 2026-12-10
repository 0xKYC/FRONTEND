import { ENV } from "env";
import Web3 from "web3";

import { sanctionABI } from "core/web3/abis/sanction";
import { AbiItem } from "web3-utils";

// Legacy Chainalysis sanctions oracle on Ethereum mainnet (stopped updating March 2026).
const DEFAULT_SANCTIONS_ORACLE = "0x40c57923924b5c5c5455c48d93317139addac8fb";

async function checkWalletSanctionedViaApi(
  walletAddress: string,
  rawApiUrl: string,
): Promise<boolean> {
  let base: URL;
  try {
    base = new URL(rawApiUrl.trim());
  } catch {
    throw new Error("REACT_APP_SANCTIONS_API_URL must be a valid https:// URL");
  }
  if (base.protocol !== "https:" || base.username || base.password) {
    throw new Error(
      "REACT_APP_SANCTIONS_API_URL must use an https:// origin without credentials",
    );
  }
  const basePath = base.pathname.replace(/\/+$/, "");
  const endpoint = new URL(base.origin);
  endpoint.pathname = `${basePath}/v1/check/${encodeURIComponent(walletAddress)}`;
  endpoint.searchParams.set("only", "sanctions");

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(endpoint.toString(), {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Sanctions API returned HTTP ${res.status}`);
    }
    const payload = (await res.json()) as {
      sanctions?: { complete?: unknown; status?: unknown };
    };
    if (payload?.sanctions?.complete !== true) {
      throw new Error("Sanctions API response was incomplete");
    }
    if (payload.sanctions.status === "SANCTIONED") return true;
    if (
      payload.sanctions.status === "NONE" ||
      payload.sanctions.status === "UNSANCTIONED"
    ) {
      return false;
    }
    throw new Error("Sanctions API returned an unrecognized status");
  } finally {
    clearTimeout(timer);
  }
}

export const isWalletSanctioned = async (walletAddress: string) => {
  const apiUrl = process.env.REACT_APP_SANCTIONS_API_URL?.trim();
  if (apiUrl) {
    try {
      return await checkWalletSanctionedViaApi(walletAddress, apiUrl);
    } catch (err) {
      console.error(err);
      return undefined;
    }
  }

  const web3Sanctions = new Web3(ENV.REACT_APP_MAINNET_INFURA_URL);
  const blacklistContractAddress =
    process.env.REACT_APP_SANCTIONS_ORACLE_ADDRESS?.trim() ||
    DEFAULT_SANCTIONS_ORACLE;
  const OFACBlacklistContract = new web3Sanctions.eth.Contract(
    sanctionABI as AbiItem[],
    blacklistContractAddress,
  );

  try {
    const isSanctioned: boolean = await OFACBlacklistContract.methods
      .isSanctioned(walletAddress)
      .call();
    return isSanctioned;
  } catch (err) {
    console.error(err);
  }
};
