import { DOMAIN, TYPES } from "./humanKey.js";

// Tangem real: la app de Tangem firma por WalletConnect (eth_signTypedData_v4). La llave nunca sale de la tarjeta.
export const WC_PROJECT_ID = import.meta.env.VITE_WC_PROJECT_ID || "";
export const TANGEM_DOMAIN = { ...DOMAIN, chainId: 1 };
const DOMAIN_TYPE = [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }];

const emit = (detail) => window.dispatchEvent(new CustomEvent("humankey:wc", { detail }));
let cancelCurrent = null;
export function cancelTangem() { cancelCurrent?.(); }

let provider;
async function getProvider() {
  if (!WC_PROJECT_ID) throw new Error("Falta el Project ID de WalletConnect");
  if (provider) return provider;
  const { EthereumProvider } = await import("@walletconnect/ethereum-provider");
  provider = await EthereumProvider.init({
    projectId: WC_PROJECT_ID,
    optionalChains: [1, 137],
    showQrModal: false,
    methods: ["eth_signTypedData_v4", "personal_sign"],
    events: ["accountsChanged", "chainChanged"],
    metadata: { name: "HumanKey", description: "Tu IA propone. Tu llave humana decide.", url: window.location.origin, icons: [] },
  });
  provider.on("display_uri", (uri) => emit({ mode: "pair", uri }));
  return provider;
}

function cancellable(promise, message) {
  return Promise.race([
    promise,
    new Promise((_, reject) => { cancelCurrent = () => reject(new Error(message)); }),
  ]).finally(() => { cancelCurrent = null; emit({ mode: "done" }); });
}

async function session() {
  const p = await getProvider();
  if (!p.session) {
    emit({ mode: "pair", uri: "" });
    try {
      await cancellable(p.connect(), "Cerraste la conexión con Tangem. No se firmó nada.");
    } catch (e) {
      const msg = String(e?.message || e);
      throw new Error(/Cerraste|reset|closed|rejected|User/i.test(msg) ? "Cerraste la conexión con Tangem. No se firmó nada." : `No se pudo conectar con Tangem: ${msg}`);
    }
  }
  return p;
}

export async function connectTangem() {
  const p = await session();
  const [address] = await p.request({ method: "eth_requestAccounts" });
  if (!address) throw new Error("La app de Tangem no compartió una dirección");
  return address;
}

export async function signTypedTangem(address, kind, value) {
  const p = await session();
  const chainId = [1, 137].includes(Number(p.chainId)) ? Number(p.chainId) : 1;
  const data = { types: { EIP712Domain: DOMAIN_TYPE, [kind]: TYPES[kind] }, domain: { ...TANGEM_DOMAIN, chainId }, primaryType: kind, message: value };
  emit({ mode: "sign" });
  try {
    return await cancellable(p.request({ method: "eth_signTypedData_v4", params: [address, JSON.stringify(data)] }), "Cancelaste la firma en Tangem. No se firmó nada.");
  } catch (e) {
    const msg = String(e?.message || e);
    throw new Error(/Cancelaste|reject|denied|User/i.test(msg) ? "Cancelaste la firma en Tangem. No se firmó nada." : `Tangem no firmó: ${msg}`);
  }
}

export async function disconnectTangem() {
  if (provider?.session) await provider.disconnect();
}
