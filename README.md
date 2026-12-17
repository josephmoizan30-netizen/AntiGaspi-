# AntiGaspi Chile

Aplicación contra el desperdicio alimentario.

## Desarrollo y pruebas

- Entrada principal: `index.html`.
- Resultado de pago: `payment-result.html`.
- Webpay sigue en modo TEST. Los accesos antiguos solo enlazan a la página principal.
- Pruebas locales sin credenciales, cobros ni base de datos: `node --test tests/*.test.cjs`.
- Los flujos de pago y sesión se prueban con sustitutos del SDK y del navegador, sin conexiones externas.
- Abrir `index.html` desde un servidor HTTP(S) de desarrollo, no directamente como archivo local; en producción use HTTPS.

## Auditoría

- [Borrador de cierre seguro de pagos TEST abandonados](audit/WEBPAY-TEST-CLOSURE.md). No desplegado; prueba SQL aislada pendiente.

Consultar [audit/SECURITY-REVIEW.md](audit/SECURITY-REVIEW.md) y el diagnóstico propuesto [audit/supabase-read-only.sql](audit/supabase-read-only.sql).
La seguridad del servidor, las políticas RLS y las funciones Edge deben verificarse antes del despliegue. No incluir claves secretas ni datos personales en el repositorio.
