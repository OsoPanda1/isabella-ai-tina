# Aviso de privacidad — datos de facturación (borrador técnico)

**Versión:** BILLING-PRIVACY-2027-01-v1.  
**Estado:** integrar al aviso de privacidad completo y revisar legalmente antes de publicar.

## Datos mínimos
Se procesan identificadores internos de usuario y tenant, plan, período, importe, moneda, estado de suscripción, identificadores de cliente/suscripción del procesador, eventos webhook, versiones aceptadas de términos y fecha de consentimiento. Se podrán registrar hashes de IP y User-Agent como evidencia; no guardar esos valores en claro para esa finalidad.

No almacenar número completo de tarjeta ni CVC. El método de pago se gestiona en el proveedor.

## Finalidades
Administrar la suscripción, limitar capacidades por plan, verificar pagos y renovaciones, evitar webhooks repetidos, emitir avisos, procesar cancelaciones, acreditar consentimiento, resolver reclamaciones y proteger el servicio frente a fraude.

## Minimización y retención
Definir y publicar plazos de retención para obligaciones fiscales, contractuales y reclamaciones. No incluir secretos ni payloads completos de webhook en logs. Eliminar o anonimizar datos cuando termine su finalidad y no haya obligación de conservarlos.

## Encargados y derechos
Antes del lanzamiento identificar legalmente al proveedor de pagos, hosting, base de datos, notificaciones y encargados relevantes; publicar transferencias, bases legales y canales de derechos en el aviso integral. Completar identidad del responsable, domicilio, contacto, procedimiento de solicitudes y autoridades competentes.
