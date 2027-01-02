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

## Regla comercial del +15 %

El precio mensual y el anual se comparan por separado con la tarifa pública que usa como referencia el catálogo. Los precios trimestrales son tres veces el mensual, sin descuento trimestral adicional.

| Plan Isabella | Referencia mensual | Cálculo mensual | Referencia anual | Cálculo anual |
|---|---|---:|---|---:|
| Plus | ChatGPT Plus: US$20/mes | US$20 × 1.15 = US$23 | Claude Pro: US$200/año | US$200 × 1.15 = US$230 |
| Devs | ChatGPT Business/Claude Team estándar: US$25/mes | US$25 × 1.15 = US$28.75 | Asiento estándar: US$240/año (US$20/mes efectivo) | US$240 × 1.15 = US$276 |
| VIP | ChatGPT Pro o Claude Max: US$100/mes | US$100 × 1.15 = US$115 | Referencia anualizada: US$100 × 12 = US$1,200/año | US$1,200 × 1.15 = US$1,380 |
| Enterprise | Asiento premium: US$125/mes | US$125 × 1.15 = US$143.75 | Asiento premium: US$1,200/año (US$100/mes efectivo) | US$1,200 × 1.15 = US$1,380 |

Estas cifras son una regla de posicionamiento de precio, **no una comparación equivalente de prestaciones**. Plus, Devs y VIP son ofertas Isabella propias; las tablas de competidores sirven solo como referencia numérica. No se debe afirmar que Isabella sea “15 % mejor” o funcionalmente superior por cobrar 15 % más: esa afirmación requiere pruebas comparables de calidad, límites, privacidad, rendimiento, soporte y disponibilidad.

## Base externa consultada
- ChatGPT Plus: US$20/mes; ChatGPT Pro desde US$100/mes. https://help.openai.com/en/articles/6950777-what-is-chatgpt-plus
- ChatGPT Business: asiento estándar US$20/mes al año o US$25/mes; premium US$100/mes al año o US$125/mes. https://openai.com/business/pricing/
- Claude Pro: US$20/mes o US$200 facturados anualmente; Claude Max desde US$100/mes. https://claude.com/pricing
- Claude Team: estándar US$20/mes al año o US$25/mes; premium US$100/mes al año o US$125/mes. https://claude.com/pricing
- Claude Team, precios oficiales por asiento: https://support.claude.com/en/articles/9266767-what-is-the-team-plan

Los precios se contrastan con páginas oficiales consultadas para esta revisión. ChatGPT Pro tiene ahora niveles de US$100, US$200 y US$500 al mes; para la referencia VIP se utiliza únicamente Pro 100. Los precios y paquetes de terceros pueden cambiar, depender de país/plataforma, no incluir impuestos y no ser funcionalmente equivalentes. Volver a contrastar antes de cada lanzamiento. No anunciar superioridad de prestaciones hasta medirla.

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
- BILLING_WORKER_DATABASE_URL con login separado, miembro únicamente de isabella_billing_worker.
- RESEND_API_KEY y BILLING_FROM_EMAIL con remitente/dominio verificado, o proveedor alternativo que entregue los avisos.
- BILLING_CRON_TOKEN y la tarea diaria protegida con prueba de entrega.
- BILLING_LEGAL_REVIEW_APPROVED=true solo después de revisión jurídica mexicana y aprobación formal.
- Migración aplicada, RLS verificado con dos tenants y rol de aplicación no superusuario.
- CI ejecutada en el SHA release candidate; typecheck, lint, tests, SAST, auditoría de dependencias y build aprobados.
