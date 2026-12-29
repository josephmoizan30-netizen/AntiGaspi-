# AntiGaspi Chile

Aplicación contra el desperdicio alimentario.

## Desarrollo y pruebas

- Entrada principal: `index.html`.
- Resultado de pago: `payment-result.html`.
- Webpay sigue en modo TEST. Los accesos antiguos solo enlazan a la página principal.
- Pruebas locales sin credenciales, cobros ni base de datos: `node --test tests/*.test.cjs`.
- Los flujos de pago y sesión se prueban con sustitutos del SDK. GitHub Actions también ejecuta pruebas de la interfaz en un navegador Chromium con pantalla móvil (360 × 800), interceptando todas las peticiones externas. No usa cuentas ni pagos reales.
- Abrir `index.html` desde un servidor HTTP(S) de desarrollo, no directamente como archivo local; en producción use HTTPS.

## Auditoría

- [Cierre seguro de pagos TEST abandonados](audit/WEBPAY-TEST-CLOSURE.md). Migración y reconciliación TEST desplegadas y verificadas el 17 de diciembre de 2026; no habilitadas para producción.

Consultar [audit/SECURITY-REVIEW.md](audit/SECURITY-REVIEW.md) y el diagnóstico propuesto [audit/supabase-read-only.sql](audit/supabase-read-only.sql).
La seguridad del servidor, las políticas RLS y las funciones Edge deben verificarse antes del despliegue. No incluir claves secretas ni datos personales en el repositorio.

## Mapa de comercios (TEST)

La pantalla de ofertas incluye un mapa interactivo bajo demanda, con marcadores de comercios y sus packs. Solo se muestran coordenadas públicas guardadas por el comercio; la ubicación del cliente se usa localmente para ordenar y calcular distancias en línea recta. Los comercios sin coordenadas siguen en la lista. Las teselas de OpenStreetMap se solicitan únicamente al abrir el mapa, sin precarga ni caché independiente y con atribución visible; servicio comunitario sin garantía de disponibilidad. Revisar capacidad y política de uso antes de un lanzamiento masivo: https://operations.osmfoundation.org/policies/tiles/.

## Avisos del teléfono (TEST)

Desde **Notificaciones**, el usuario autenticado puede activar voluntariamente avisos en el dispositivo y enviar un aviso de prueba. Solo funcionan con la aplicación abierta y visible; se desactivan al cerrar sesión o recargar. Se verifican los pedidos autorizados cada minuto, se avisa de cambios nuevos (sin repetir estados anteriores ni cada actualización) y del retiro próximo. Las ofertas cercanas se avisan al actualizar el catálogo con GPS activo. No se almacenan suscripciones ni GPS; el aviso del sistema es genérico y no contiene información del pedido. No se ha habilitado Web Push para la aplicación cerrada; necesita un emisor de servidor, claves privadas, consentimiento por dispositivo, caducidad y pruebas de entrega.

## Retiro en tienda y búsqueda (TEST)

El lanzamiento contempla exclusivamente retiro en tienda, sin despacho. Busca por comuna, nombre o dirección; tras autorizar GPS, filtra opcionalmente por distancia en línea recta (1, 3, 5, 10 o 20 km). Sin límite se mantienen las ofertas sin coordenadas. El enlace «Cómo llegar» abre un servicio de mapas externo solo al tocarlo y contiene únicamente el destino público del comercio; no envía el GPS del cliente. La ruta por dirección sin coordenadas puede ser aproximada.

Para el retiro, el cliente muestra su código único de un pedido pagado TEST; el comerciante dueño del local valida el código en el horario acordado. El servidor consume el código una sola vez, sin modificar pagos ni stock. No se requiere QR.

## Modalidades de venta (TEST)

Las ofertas admiten `pack` (por defecto para ofertas anteriores), `kg` (kilos enteros) y `unit` (unidades enteras). Cada precio es por la modalidad elegida; el servidor conserva la unidad en el pedido, calcula el total CLP y descuenta/restaura el stock de forma transaccional. No se admiten fracciones de kg en esta versión. Desplegar primero `supabase/migrations-drafts/sale-units-test.sql`. Los clientes antiguos solo pueden reservar packs.

## Centro de Comunicaciones (TEST)
En Enterprise, prepara campañas para comerciantes, comerciantes aprobados o clientes. La vista previa y confirmación son obligatorias en la interfaz. El historial privado conserva hasta 50 registros visibles por cuenta; las fechas se interpretan en America/Santiago. El estado de fecha cumplida es solo informativo. Se pueden cancelar programaciones futuras. No existe emisor, cola, cron, destinatarios reales ni Web Push; ninguna campaña puede enviar mensajes. Aplicar primero `supabase/migrations-drafts/communication-campaigns-test.sql`. No introducir datos personales.

## Buzón privado de comunicaciones (TEST)
Aplicar `supabase/migrations-drafts/communication-client-inbox-test.sql` después de la migración de campañas. Desde Notificaciones, un cliente autenticado puede generar un código de un uso (15 minutos). En Enterprise, registra una simulación inmediata para clientes, pega ese código en su historial y confirma la prueba privada. La campaña solo admite un destino; no hay push, correo, SMS, envíos por segmento ni automatización. RLS limita el buzón al destinatario; el historial muestra depósito, no lectura. Las campañas programadas siguen siendo simulaciones sin envío.
