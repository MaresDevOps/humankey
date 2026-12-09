import { Wallet } from "ethers";

// Simulador de la tarjeta Tangem: firma EIP-712 con una llave secp256k1 guardada en el navegador.
// Con la tarjeta real, signTyped se reemplaza por la firma del SDK de Tangem (la llave nunca sale del chip).
const KEY = "humankey.cards";
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const load = () => JSON.parse(localStorage.getItem(KEY) || "[]");
const save = (cards) => localStorage.setItem(KEY, JSON.stringify(cards));
if (!localStorage.getItem("humankey.sinMama")) {
  save(load().filter((c) => !(c.type !== "tangem" && c.alias === "Mamá")));
  localStorage.setItem("humankey.sinMama", "1");
}

export const DOMAIN = { name: "HumanKey", version: "1", chainId: 80002 };
export const TYPES = {
  Mandate: [
    { name: "owner", type: "address" }, { name: "agent", type: "string" }, { name: "category", type: "string" },
    { name: "merchants", type: "string" }, { name: "maxPerTx", type: "uint256" }, { name: "maxTotal", type: "uint256" },
    { name: "expiresAt", type: "uint256" }, { name: "nonce", type: "string" },
  ],
  Approval: [
    { name: "owner", type: "address" }, { name: "actionId", type: "string" }, { name: "summary", type: "string" },
    { name: "amount", type: "uint256" }, { name: "nonce", type: "string" },
  ],
  Revoke: [{ name: "owner", type: "address" }, { name: "scope", type: "string" }, { name: "issuedAt", type: "uint256" }, { name: "nonce", type: "string" }],
  Presence: [{ name: "signer", type: "address" }, { name: "challengeId", type: "string" }, { name: "statement", type: "string" }, { name: "nonce", type: "string" }],
};

export const humanKey = {
  list() {
    return load().map(({ cardId, alias, address, type }) => ({ cardId, alias, address, type }));
  },
  create(alias) {
    const w = Wallet.createRandom();
    const card = { cardId: `HK-${w.address.slice(2, 8).toUpperCase()}`, alias, address: w.address, pk: w.privateKey };
    save([...load(), card]);
    return { cardId: card.cardId, alias, address: card.address };
  },
  addTangem(alias, address) {
    const found = load().find((c) => c.address.toLowerCase() === address.toLowerCase());
    if (found) return { cardId: found.cardId, alias: found.alias, address: found.address, type: found.type };
    const card = { cardId: `TG-${address.slice(2, 8).toUpperCase()}`, alias, address, type: "tangem" };
    save([...load(), card]);
    return card;
  },
  remove(cardId) {
    save(load().filter((c) => c.cardId !== cardId));
  },
  async signTyped(cardId, kind, value) {
    if (load().find((c) => c.cardId === cardId)?.type !== "tangem") await delay(900);
    const card = load().find((c) => c.cardId === cardId);
    if (!card) throw new Error("No se detectó la HumanKey");
    if (card.type === "tangem") {
      const { signTypedTangem } = await import("./walletConnect.js");
      return signTypedTangem(card.address, kind, value);
    }
    return new Wallet(card.pk).signTypedData(DOMAIN, { [kind]: TYPES[kind] }, value);
  },
};
