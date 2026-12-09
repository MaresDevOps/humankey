import { DOMAIN, TYPES } from "./humanKey.js";

// Tangem real: la app de Tangem firma por WalletConnect (eth_signTypedData_v4). La llave nunca sale de la tarjeta.
export const WC_PROJECT_ID = import.meta.env.VITE_WC_PROJECT_ID || "";
export const TANGEM_DOMAIN = { ...DOMAIN, chainId: 1 };
const DOMAIN_TYPE = [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }];

let provider;
async function getProvider() {
  if (!WC_PROJECT_ID) throw new Error("Falta el Project ID de WalletConnect");
  if (provider) return provider;
  const { EthereumProvider } = await import("@walletconnect/ethereum-provider");
  provider = await EthereumProvider.init({
    projectId: WC_PROJECT_ID,
    chains: [1],
    optionalChains: [137],
    showQrModal: true,
    methods: ["eth_signTypedData_v4", "personal_sign"],
    events: ["accountsChanged", "chainChanged"],
    metadata: { name: "HumanKey", description: "Tu IA propone. Tu llave humana decide.", url: window.location.origin, icons: [] },
  });
  return provider;
}

async function session() {
  const p = await getProvider();
  if (!p.session) {
    try {
      await p.connect();
    } catch (e) {
      provider = null;
      const msg = String(e?.message || e);
      throw new Error(/reset|closed|rejected|User/i.test(msg) ? "Cerraste la conexión con Tangem. No se firmó nada." : `No se pudo conectar con Tangem: ${msg}`);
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
  const data = { types: { EIP712Domain: DOMAIN_TYPE, [kind]: TYPES[kind] }, domain: TANGEM_DOMAIN, primaryType: kind, message: value };
  return p.request({ method: "eth_signTypedData_v4", params: [address, JSON.stringify(data)] });
}

export async function disconnectTangem() {
  if (provider?.session) await provider.disconnect();
}
