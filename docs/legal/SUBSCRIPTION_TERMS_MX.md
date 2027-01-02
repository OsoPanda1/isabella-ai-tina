# Condiciones de suscripción digital — Isabella Genesis (borrador legal)

**Versión:** MX-SUBSCRIPTIONS-2027-01-v1  
**Estado:** BORRADOR. Completar identidad legal del proveedor y revisión mexicana antes de publicar como contrato.

## Plan, período e importe
La contratación debe mostrar plan, importe exacto, moneda, periodicidad mensual/trimestral/anual, fecha del siguiente cobro, impuestos aplicables, límites y funciones realmente disponibles. Enterprise solo puede venderse por asiento cuando la administración de asientos esté habilitada. Custom requiere contrato aparte.

## Renovación automática
La suscripción se renueva automáticamente al final del período si la persona otorgó consentimiento expreso e informado y no canceló antes de la renovación. El consentimiento se registra con versión de condiciones, aviso de privacidad, plan, importe, moneda, intervalo, usuario, tenant y fecha. La pantalla de éxito no prueba el pago: solo el estado recibido de Stripe mediante un webhook verificado puede otorgar acceso pagado.

## Aviso de renovación
El usuario debe recibir un aviso con importe, moneda, fecha y enlace directo para cancelar al menos cinco días naturales antes cuando así lo exige la ley aplicable. Se conserva evidencia de la entrega o fallo del aviso. Si el sistema no puede confirmar la entrega antes de ese límite, se desactiva la renovación en Stripe para evitar el cargo recurrente, y se informa a la persona consumidora si el canal de correo sigue disponible. Producción no habilita renovaciones automáticas sin un proveedor de notificaciones configurado y probado.

## Cancelación
Debe existir una opción de cancelación autenticada, claramente visible, inmediata en su procesamiento y sin pasos desproporcionados. La cancelación desactiva la renovación futura y emite un comprobante. El acceso pagado puede continuar hasta el fin del período ya cubierto, sin perjuicio de derechos imperativos de cancelación, revocación o reembolso aplicables.

## Pagos y fallos
El procesador de pago determina el resultado. Los fallos no producen acceso activo. Los cambios de estado se procesan de forma idempotente. No almacenar PAN ni CVC. Aplicar una política transparente para pagos fallidos y reembolsos sin ocultar la deuda o crear cobros duplicados.

## Límites de IA
Las respuestas pueden contener errores y no equivalen a asesoría profesional ni a certificación científica. El plan no amplía derechos sobre marcas, modelos, datasets o software de terceros más allá de las licencias aplicables.

## Datos que faltan antes de publicar
Completar entidad y domicilio del proveedor, datos fiscales, atención y quejas, aviso integral de privacidad, política de reembolso, ley aplicable, tratamiento de cambios de precio y datos del responsable. Revisar legalmente impuestos, derechos de consumo, revocación y retención.

## Referencia
La reforma al artículo 76 Bis de la Ley Federal de Protección al Consumidor publicada en diciembre de 2025 aborda información clara sobre cobros recurrentes (monto, periodicidad y fecha), consentimiento expreso e informado, aviso previo a la renovación y mecanismos sencillos de cancelación. Fuente oficial: https://dof.gob.mx/nota_detalle.php?codigo=5775999&fecha=12/12/2025. La reforma entra en vigor el día siguiente a su publicación. La aplicación concreta, otros derechos de consumo, fiscalidad y privacidad deben validarse con asesoría legal mexicana.
