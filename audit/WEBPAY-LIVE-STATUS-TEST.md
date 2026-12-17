# Consulta directa de Webpay — entorno TEST

- `Actualizar estado`, el retorno a la pestaña y el sondeo visible cada 30 segundos consultan primero el registro del cliente. Si el pago sigue pendiente, llaman a `webpay-status` y vuelven a leer el registro.
- El endpoint exige sesión válida y propiedad del pedido, utiliza solo la integración Webpay TEST, verifica referencias, monto y estado/código del proveedor, limita consultas repetidas a una cada 20 segundos por pago y no devuelve tokens ni secretos.
- No se crea una nueva transacción ni se llama a commit. Solo se consulta GET; las funciones existentes confirman o rechazan un pago pendiente cuando Webpay devuelve un resultado definitivo con referencias válidas. Los pagos previamente aprobados no se modifican.
- Si el formulario original sigue abierto y vigente, el usuario puede completarlo allí. No se promete reabrir un token que pudo caducar; no se libera ni duplica un pago ambiguo. La revisión automática y el cierre TEST existente de 24 h se mantienen.
- Pruebas: `node --test tests/webpay-status.test.cjs tests/flows.test.cjs`. La prueba de navegador usa un fixture y jamás contacta Webpay real.
