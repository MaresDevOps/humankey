# HumanKey — Tu IA propone. Tu llave humana decide.

**Subtítulo:** Agentes de IA que compran por ti dentro de límites firmados con tu tarjeta Tangem, con un Guardián Gemini que detiene trampas y estafas.

**Demo en vivo:** https://d152dfou0habul.cloudfront.net
**Código:** https://github.com/MaresDevOps/humankey
**Firma real de Tangem verificable:** https://d152dfou0habul.cloudfront.net/?cert=0xf26949b1a0d0ef8a25082cf460283b940f5560bf_052d0aa2-6a1d-419d-ad4d-6c0a05f34182

## El problema
Las IAs ya pagan, hablan con tu voz y se pueden engañar con texto escondido en una página (prompt injection). Si tu agente gastó $5,000 anoche, ¿quién lo decidió: tú o él? Hoy no hay una prueba de que un humano de verdad autorizó algo.

## La solución
HumanKey convierte una tarjeta Tangem en tu "sello humano":
1. **Delegar:** le das a tu agente un permiso firmado con tu Tangem: tiendas, máximo total, máximo por compra y vigencia, sin transferencias. Lo pides en lenguaje natural (Gemini lo arma) o lo armas tú.
2. **Proteger, dos candados:**
   - **Firma:** AWS verifica la firma EIP-712 en cada compra; aunque engañen a la IA, no puede salirse del límite.
   - **Guardián Gemini:** analiza cada acción del agente, detecta instrucciones escondidas y explica el riesgo en español.

   Lo que rompe el permiso se detiene hasta que tú lo apruebas con tu Tangem.
3. **Verificar:** ante un audio con voz clonada ("Mamá, me asaltaron"), Gemini detecta la estafa y HumanKey le manda un reto a la llave de la persona real.
4. **Apagar:** un toque revoca todos los permisos de todos tus agentes.
5. **Certificado tipo NFT:** cada permiso firmado genera una credencial con número, QR y página pública de verificación. No cuesta gas, no se puede transferir porque va atada a la firma, y el navegador de quien la abre vuelve a verificar la firma EIP-712 por su cuenta.

## Cómo usa cada tecnología
- **Tangem:**
  - Firma electrónica real de permisos, aprobaciones y apagado desde la app de Tangem (WalletConnect, `eth_signTypedData_v4`).
  - Conexión al **Tangem MCP oficial** por OAuth 2.1 para ver la cartera y preparar envíos que se confirman en la app.
  - Simulador como respaldo para la demo.
- **Gemini (3.5 Flash):**
  - Agente de compras multi-tienda.
  - Guardián anti-prompt-injection.
  - Generador de permisos a partir de lenguaje natural.
  - Análisis de audio contra deepfakes de voz.
- **AWS (us-east-2):**
  - Lambda + API Gateway.
  - DynamoDB: permisos, nonces anti-replay, límites atómicos y bitácora.
  - SNS: alertas.
  - S3 + CloudFront: la app.

## Cómo usamos Devin (Cognition)
Construimos HumanKey en 6 horas con Devin como IDE y equipo:
- Devin escribió el frontend (React + Vite), el backend en Lambda y los scripts de despliegue a AWS.
- Hizo pruebas de punta a punta contra el despliegue real y corrigió los fallos que encontró: CORS, doble clic, carreras de gasto y diseño responsivo.
- Un agente de QA de Devin probó todos los flujos en el navegador y grabó el video con voz.

## Desafíos superados
- **Tangem real en móvil:** el QR de WalletConnect abría "All Wallets" en Android, así que hicimos un QR propio y aceptamos Ethereum o Polygon. La firma se manda directo por la sesión aprobada, porque el método genérico fallaba en la app de Tangem. El resultado: una firma real de Tangem verificada en AWS, que autorizó una compra de $275 dentro de un límite de $400.
- **Cuotas de Gemini:** pasamos a Gemini 2.5 Flash sin "thinking" cuando 3.5 Flash marca 429, y si todos los modelos fallan, un planificador determinista arma la compra con el catálogo. El agente nunca se queda colgado.
- **Sobre Gemma 4:** el núcleo de IA usa la API de Gemini (Google DeepMind) por su soporte de audio y JSON estructurado en la nube. La capa de IA está aislada en `backend/src/gemini.js`, así que se puede cambiar por Gemma 4 sin tocar la lógica de seguridad.

## Seguridad
- Nonces de un solo uso.
- Descuento atómico del gasto, para que el agente no rebase el total firmado.
- Las aprobaciones firman el resumen y el monto exactos.
- La firma debe ser del dueño, si no se rechaza.
- Si Gemini falla, reglas fijas bloquean cualquier transferencia que el dueño no pidió.
- 20 pruebas de punta a punta contra el despliegue real.

## Guion del video (3 min)
- **0:00:** "Si tu IA gastó $5,000 anoche, ¿quién lo decidió?"
- **0:20:** Entrar con la Tangem y crear un permiso de 2 tiendas firmado con la tarjeta.
- **0:50:** El agente compra en dos tiendas solo.
- **1:20:** Trampa escondida: transferencia de $4,999 en rojo, bloqueada.
- **1:50:** Audio de voz clonada: estafa detectada y reto a la llave del familiar real.
- **2:30:** Botón de apagado.
- **2:45:** "La IA puede ser engañada. Tu HumanKey no."

## Limitaciones honestas
- El dinero y las tiendas son de demostración.
- La firma con Tangem real depende de que la app de Tangem acepte la solicitud WalletConnect.
- El MCP de Tangem está en beta.
