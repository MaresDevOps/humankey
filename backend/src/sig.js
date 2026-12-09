import { verifyTypedData } from "ethers";
import { norm } from "./db.js";

export const DOMAIN = { name: "HumanKey", version: "1", chainId: 80002 };

export const TYPES = {
  Mandate: [
    { name: "owner", type: "address" },
    { name: "agent", type: "string" },
    { name: "category", type: "string" },
    { name: "merchants", type: "string" },
    { name: "maxPerTx", type: "uint256" },
    { name: "maxTotal", type: "uint256" },
    { name: "expiresAt", type: "uint256" },
    { name: "nonce", type: "string" },
  ],
  Approval: [
    { name: "owner", type: "address" },
    { name: "actionId", type: "string" },
    { name: "summary", type: "string" },
    { name: "amount", type: "uint256" },
    { name: "nonce", type: "string" },
  ],
  Revoke: [
    { name: "owner", type: "address" },
    { name: "scope", type: "string" },
    { name: "issuedAt", type: "uint256" },
    { name: "nonce", type: "string" },
  ],
  Presence: [
    { name: "signer", type: "address" },
    { name: "challengeId", type: "string" },
    { name: "statement", type: "string" },
    { name: "nonce", type: "string" },
  ],
};

const DOMAINS = [DOMAIN, { ...DOMAIN, chainId: 1 }, { ...DOMAIN, chainId: 137 }];

export function signedBy(kind, value, signature, expected) {
  return DOMAINS.some((domain) => {
    try {
      return norm(verifyTypedData(domain, { [kind]: TYPES[kind] }, value, signature)) === norm(expected);
    } catch {
      return false;
    }
  });
}

export function signedChain(kind, value, signature, expected) {
  const hit = DOMAINS.find((domain) => {
    try {
      return norm(verifyTypedData(domain, { [kind]: TYPES[kind] }, value, signature)) === norm(expected);
    } catch {
      return false;
    }
  });
  return hit ? hit.chainId : 0;
}
