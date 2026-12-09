# HumanKey — Tu IA propone. Tu llave humana decide.

**Subtítulo:** Agentes de IA que compran por ti dentro de límites firmados con tu tarjeta Tangem, con un Guardián Gemini que detiene trampas y estafas.

**Demo en vivo:** https://d152dfou0habul.cloudfront.net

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
