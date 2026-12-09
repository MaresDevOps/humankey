import { api } from "../api.js";
import { humanKey } from "./humanKey.js";
import { connectTangem } from "./walletConnect.js";

export async function connectTangemUser(alias = "Mi Tangem") {
  const address = await connectTangem();
  const card = humanKey.addTangem(alias, address);
  await api.register(card.address, card.alias);
  localStorage.setItem("humankey.me", card.cardId);
  window.dispatchEvent(new CustomEvent("humankey:me", { detail: card.cardId }));
  return card;
}
