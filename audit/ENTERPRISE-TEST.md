# AntiGaspi Enterprise — entorno TEST

Entrada: `admin.html`, inicio de sesión independiente sin persistencia. Solo usuarios autorizados mediante una lista privada de UUID y correo confirmado. No usar metadatos editables para otorgar acceso. Altas y bajas únicamente por operador de la base; nunca publicar identificadores o correos.

La migración `supabase/migrations-drafts/enterprise-test-ledger.sql` fue aplicada al proyecto TEST el 17/12/2026. No volver a ejecutarla sobre esa base. No hay backfill: las ventas aprobadas antes de la instalación quedan fuera. Los endpoints Webpay existentes requieren la URL y código de comercio de integración, y generan referencias AGTEST. El trigger registra únicamente nuevas transiciones pending→approved con esa referencia; 15% redondeado al peso entero y el resto para el comercio. El cambio approved→refunded registra un reverso total exacto, no procesa reembolsos externos ni soporta parciales. Restricción única por pago/evento. No habilitar en producción sin revisión de la integración y conciliación.

Reportes en CLP, fechas de Santiago, extracto paginado y exportación CSV por página. Simulación de liquidación = parte del comercio para ventas del período con retiro confirmado, pago aprobado y sin reverso; no es saldo real, no registra liquidaciones pagadas ni descontará costos, impuestos o transferencias. Activación de comercios mediante RPC con auditoría.

Validaciones en Supabase: permisos de anon y authenticated sobre esquema/registro, denegación de RPC a usuario no autorizado, venta de 3333 CLP (500/2833), repetición de aprobación, reverso total repetido; pruebas sintéticas revertidas en subtransacción. Huella de 3 pagos aprobados preexistentes intacta. No se realizó cobro ni transferencia. Para una prueba de sesión completa, entrar con la cuenta autorizada y hacer una compra nueva con Webpay TEST.

Antes de operación real: MFA para administración, conciliación bancaria y fiscal, autorización de reembolsos (incluidos parciales), proveedor de reparto y controles de liquidación reales. No cambiar Webpay a producción con este módulo.
