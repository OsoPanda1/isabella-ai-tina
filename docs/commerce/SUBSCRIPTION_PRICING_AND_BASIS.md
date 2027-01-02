# Isabella Genesis — catálogo de suscripciones y base de precios

**Versión de política:** ISABELLA-BILLING-POLICY-1.0.0  
**Moneda publicada:** USD, antes de impuestos aplicables.  
**Fecha de contraste de referencia:** 1 de enero de 2027.  
**Estado:** los precios del catálogo están definidos; el cobro real permanece deshabilitado hasta configurar Stripe, impuestos, avisos de renovación, migración y pruebas. Este documento no es asesoría legal.

## Catálogo canónico

| Plan | Mensual | Trimestral (cada 3 meses) | Anual (por año) | Unidad / condición |
|---|---:|---:|---:|---|
| Free | US$0 | No aplica | No aplica | Cuenta gratuita con cuotas limitadas |
| Plus | US$23.00 | US$69.00 | US$230.00 | Por cuenta |
| Devs | US$28.75 | US$86.25 | US$276.00 | Por cuenta |
| VIP | US$115.00 | US$345.00 | US$1,380.00 | Por cuenta |
| Enterprise | US$143.75 | US$431.25 | US$1,380.00 | Precio de referencia por asiento; multiusuario aún no habilitado |
| Custom | Cotización | Cotización | Cotización | Sin checkout automático |

Los precios trimestrales son tres veces el precio mensual. El precio anual de Plus se compara con Claude Pro anual; Devs/Enterprise con planes anuales de equipo comparables; VIP con el precio anualizado de un plan de US$100/mes. Se trata de referencias comerciales, no de una medición de equivalencia de prestaciones.

## Base externa consultada
- ChatGPT Plus: US$20/mes; ChatGPT Pro desde US$100/mes. https://chatgpt.com/es-419/pricing/
- ChatGPT Business: asiento estándar US$20/mes al año o US$25/mes; premium US$100/mes al año o US$125/mes. https://chatgpt.com/pricing/?type=team
- Claude Pro: US$20/mes o US$200 facturados anualmente; Claude Max desde US$100/mes. https://claude.com/
- Claude Team: estándar US$20/mes al año o US$25/mes; premium US$100/mes al año o US$125/mes. https://claude.com/pricing

Los precios y paquetes de terceros pueden cambiar, depender de país/plataforma, no incluir impuestos y no ser funcionalmente equivalentes. Volver a contrastar antes de cada lanzamiento. No anunciar superioridad de prestaciones hasta medirla.

## Política de cobro y consentimiento
1. Antes de contratar se muestran plan, importe total, moneda, intervalo, próxima renovación, impuestos, límites de uso y condiciones.
2. Renovación automática requiere consentimiento expreso e informado registrado con versiones de términos/privacidad, plan, importe, moneda, intervalo, usuario, tenant y fecha.
3. Checkout se bloquea sin consentimiento, precio Stripe exacto, clave idempotente y servicios operativos requeridos.
4. El cliente no puede establecer importe, price ID, estado de pago, estado de suscripción ni plan efectivo.
5. Los webhooks verifican firma, deduplican el ID del evento y actualizan la autoridad durable antes de confirmar procesamiento.
6. Cancelación autenticada desactiva la renovación futura y entrega un comprobante; acceso ya pagado puede continuar hasta el cierre del período salvo exigencia legal o contractual.
7. Avisos de renovación se entregan al menos cinco días naturales antes cuando corresponda. Producción queda bloqueada si no existe un servicio de notificaciones operativo y prueba de entrega.
8. Enterprise muestra una tarifa de referencia por asiento, pero checkout permanece deshabilitado hasta integrar asignación y administración multiusuario.
9. Custom exige evaluación, contrato y límites específicos.
10. No se declara cumplimiento legal certificado. Asesoría mexicana debe revisar términos, impuestos, privacidad, reembolsos y atención antes de habilitar cobros.

## Requisitos para activar producción
- Stripe Price IDs para las 9 combinaciones auto-serve de Plus, Devs y VIP (mensual, trimestral y anual). Enterprise y Custom no usan checkout automático.
- Stripe Tax configurado y STRIPE_AUTOMATIC_TAX_ENABLED=true.
- STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET y BILLING_CHECKOUT_BASE_URL configurados.
- BILLING_NOTIFICATION_WEBHOOK_URL, BILLING_NOTIFICATION_WEBHOOK_SECRET y BILLING_CRON_TOKEN con receptor real de avisos.
- Migración aplicada, RLS verificado con dos tenants y rol de aplicación no superusuario.
- CI ejecutada en el SHA release candidate; typecheck, lint, tests, SAST, auditoría de dependencias y build aprobados.
