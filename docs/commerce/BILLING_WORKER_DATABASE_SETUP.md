# Configuración del trabajador de facturación de Isabella

**Estado:** procedimiento de despliegue; no significa que el rol o las credenciales estén provisionados.  
**Principio:** el runtime web no puede consultar ni modificar suscripciones de otros tenants para enviar avisos.

## 1. Aplicar migraciones

Ejecutar, en orden, desde el pipeline de migraciones autorizado:

1. supabase/migrations/20270102010000_subscription_billing_v1.sql
2. supabase/migrations/20270102020000_billing_open_subscription_index.sql
3. supabase/migrations/20270102030000_subscription_checkout_leases.sql
4. supabase/migrations/20270102040000_renewal_notice_fail_closed.sql

La identidad de migración debe poder crear roles y conceder permisos. No utilizar la URL de migración para el runtime web ni para el worker.

La primera migración crea el rol de grupo isabella_billing_worker sin LOGIN. Le concede USAGE sobre el esquema, lectura de isabella_subscriptions y lectura/escritura de isabella_billing_renewal_notices. RLS permite acceso transversal solo cuando la sesión cambia efectivamente a ese rol restringido. Un valor especial en app.tenant_id no concede acceso global.

## 2. Crear una identidad de login aislada

Después de aplicar las migraciones, generar una contraseña con un gestor de secretos y ejecutar como operador autorizado, sustituyendo el marcador por un secreto real que nunca debe guardarse en Git:

~~~sql
CREATE ROLE isabella_billing_worker_login
  LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT
  PASSWORD '<GENERAR-Y-CONFIGURAR-DESDE-SECRET-MANAGER>';

GRANT isabella_billing_worker TO isabella_billing_worker_login;
~~~

No conceder isabella_billing_worker al usuario de la aplicación web, al usuario de migraciones ni a roles compartidos de aplicación. La identidad del worker solo debe usarse en BILLING_WORKER_DATABASE_URL.

Configurar en Vercel, en los entornos de prueba y producción que correspondan:

- BILLING_WORKER_DATABASE_URL: conexión TLS a la misma base de datos, autenticada como isabella_billing_worker_login.
- DATABASE_URL: conexión normal del runtime; no debe pertenecer al rol de worker.
- CRON_SECRET: secreto aleatorio de al menos 32 caracteres (Vercel lo enviará como Authorization: Bearer). BILLING_CRON_TOKEN puede mantenerse como fallback local; si configuras ambos, usa el mismo valor.
- RESEND_API_KEY y BILLING_FROM_EMAIL: cuenta de correo válida, con dominio/remitente verificado, o proveedor alternativo que entregue el aviso y verifique la firma HMAC.
- BILLING_CHECKOUT_BASE_URL: origen HTTPS del sitio público.
- Stripe Price IDs para Plus, Devs y VIP en los tres intervalos; STRIPE_SECRET_KEY y el secreto específico del endpoint webhook.
- STRIPE_AUTOMATIC_TAX_ENABLED=true solo después de configurar Stripe Tax, ubicación fiscal y precios con comportamiento de impuestos coherente.
- BILLING_LEGAL_REVIEW_APPROVED=true solo después de que el responsable de lanzamiento confirme la revisión jurídica de las condiciones y del aviso de privacidad integral. El valor predeterminado permanece false.

No pegar credenciales en pull requests, logs, documentación ni comandos que queden en historial compartido.

## 3. Verificación técnica previa a activar cobros

1. Verificar que la aplicación web no puede ejecutar SET ROLE isabella_billing_worker, leer registros de otros tenants ni modificar suscripciones.
2. Verificar que el login del worker puede cambiar al rol restringido, leer suscripciones para preparar avisos e insertar/actualizar la cola, y no puede modificar isabella_subscriptions ni realizar operaciones de propietario.
3. Ejecutar el endpoint protegido /api/billing-renewal-notices con CRON_SECRET en staging. Vercel envía el valor como Authorization: Bearer y no reintenta automáticamente una invocación fallida; verificar los logs y ejecutar una repetición controlada cuando sea necesario. Confirmar la llegada de un correo de prueba a un buzón controlado y validar importe, moneda, fecha y enlace de cancelación. Comprobar que la deduplicación impide un envío repetido.
4. Simular fallos de proveedor, timeout, intento pendiente obsoleto, reintento y entrega recuperada. Confirmar que el estado del aviso se recupera sin duplicar el cobro ni registrar envío antes de la aceptación del proveedor.
5. Ejecutar CI completa en el SHA release candidate: typecheck, lint, pruebas unitarias, pruebas de integración PostgreSQL, aislamiento con dos tenants, webhooks Stripe test mode y build de producción.
6. En Stripe test mode, comprobar contratación mensual/trimestral/anual, pago fallido, recuperación, renovación, cancelación al final del período, reentrega del mismo webhook, eventos desordenados y suscripción vencida.
7. Habilitar precios de producción y BILLING_LEGAL_REVIEW_APPROVED=true solo tras los pasos técnicos y la aprobación legal.

## 4. Qué garantiza el código y qué requiere operación

El código hace fail-closed si falta el worker, si el precio recurrente no coincide con el catálogo, si el webhook no tiene firma válida o si faltan puertas de producción. El código no crea secretos, configuración fiscal, registros DNS de correo, avisos legales aprobados ni credenciales en Vercel. Estas operaciones deben realizarse en paneles administrativos y comprobarse con pruebas controladas.
