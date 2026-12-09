import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { cancelTangem } from "../key/walletConnect.js";

const android = /Android/i.test(navigator.userAgent);
const tangemLink = (path) => android ? `intent://${path}#Intent;scheme=tangem;package=com.tangem.wallet;end` : `tangem://${path}`;

export default function WcSheet() {
  const [st, setSt] = useState(null);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const on = (e) => {
      const d = e.detail;
      if (d.mode === "done") return setSt(null);
      setSt((s) => ({ ...s, ...d, uri: d.uri ?? s?.uri ?? "" }));
      setCopied(false);
    };
    window.addEventListener("humankey:wc", on);
    return () => window.removeEventListener("humankey:wc", on);
  }, []);

  useEffect(() => {
    if (st?.uri) QRCode.toDataURL(st.uri, { margin: 1, width: 260 }).then(setQr);
    else setQr("");
  }, [st?.uri]);

  if (!st) return null;
  const enc = encodeURIComponent(st.uri || "");
  const pairing = st.mode === "pair";
  return (
    <div className="overlay" style={{ zIndex: 60 }}>
      <div className="sheet">
        <h2>{pairing ? "🔐 Conecta tu Tangem" : "🔐 Firma en tu Tangem"}</h2>
        {pairing ? (
          <>
            <p className="muted center">En otro dispositivo: escanea el QR desde la app de Tangem (WalletConnect). En este celular: toca «Abrir en la app de Tangem».</p>
            {qr ? <img className="wc-qr" src={qr} alt="QR de WalletConnect" /> : <p className="muted center"><span className="spinner" /> Generando QR…</p>}
            {st.uri && (
              <>
                <a className="btn primary big" href={tangemLink(`wc?uri=${enc}`)}>Abrir en la app de Tangem</a>
                <a className="btn ghost big" href={st.uri}>Abrir con otra app de cartera</a>
                <button className="ghost big" onClick={async () => { await navigator.clipboard.writeText(st.uri); setCopied(true); }}>{copied ? "Enlace copiado ✓" : "Copiar enlace de WalletConnect"}</button>
              </>
            )}
          </>
        ) : (
          <>
            <p className="muted center">Abre la app de Tangem, revisa lo que vas a firmar, mantén presionado «Tap and hold» y acerca tu tarjeta a la parte de atrás del celular (NFC encendido). La firma regresa sola a HumanKey.</p>
            <a className="btn primary big" href={tangemLink("")}>Abrir la app de Tangem</a>
          </>
        )}
        <button className="ghost big" onClick={cancelTangem}>Cancelar</button>
      </div>
    </div>
  );
}
