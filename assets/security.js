'use strict';
// Only the publishable key is used by the browser. Server/RLS authorization is mandatory.
const AntiGaspiSecurity = Object.freeze((() => {
    const dbUrl = 'https://umubnryqnnsdifmhyjxu.supabase.co';
    const publicKey = 'sb_publishable_-RIBKO4rUvXOOaC8nN_ScQ_XuAjlxOB';
    const uuid = v => typeof v === 'string' &&
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
    const validAmount = v => typeof v === 'number' && Number.isSafeInteger(v) &&
        v > 0 && v <= 2147483647;
    const paymentStatuses = ['pending','approved','rejected','refunded'];
    class UserError extends Error {}
    const errorMessage = e => e instanceof UserError ? e.message :
        'No se pudo completar la operación. Intenta nuevamente desde AntiGaspi.';
    function validatePaymentResponse(p, order) {
        if (!order || !uuid(order.id) || !validAmount(order.total_amount) ||
            order.status !== 'pending' || !p || p.success !== true ||
            p.mode !== 'TEST' || p.order_id !== order.id || !uuid(p.payment_id) ||
            !validAmount(p.amount) || p.amount !== order.total_amount ||
            typeof p.token !== 'string' || p.token.length > 512 || !p.token.trim() ||
            /\s/.test(p.token) || typeof p.url !== 'string') {
            throw new UserError('Respuesta de pago no válida.');
        }
        let target;
        try { target = new URL(p.url); } catch {
            throw new UserError('Destino Webpay no autorizado.');
        }
        if (target.origin !== 'https://webpay3gint.transbank.cl' ||
            target.username || target.password || target.hash) {
            throw new UserError('Destino Webpay no autorizado.');
        }
        return target.href;
    }
    // No dependency on AbortSignal.timeout (older Android browsers).
    async function withTimeout(fn, ms = 20000) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), ms);
        try { return await fn(controller.signal); }
        finally { clearTimeout(timer); }
    }
    function validatePayments(rows, orderId, userId) {
        if (!uuid(orderId) || !uuid(userId) || !Array.isArray(rows) || !rows.every(p =>
            uuid(p.id) && p.order_id === orderId && p.orders?.customer_id === userId &&
            validAmount(p.amount) && paymentStatuses.includes(p.status))) {
            throw new UserError('No se pudo verificar el estado de los pagos.');
        }
        return rows;
    }
    function paymentResultIsConsistent(payment, userId, paymentId) {
        const order = payment?.orders;
        return uuid(userId) && !!payment && payment.id === paymentId && uuid(payment.id) &&
            uuid(payment.order_id) && order?.customer_id === userId &&
            validAmount(payment.amount) && payment.amount === order.total_amount &&
            paymentStatuses.includes(payment.status) &&
            (payment.status !== 'approved' || ['paid', 'collected'].includes(order.status)) &&
            (payment.status !== 'pending' || order.status === 'pending');
    }
    return {dbUrl, publicKey, uuid, validAmount, paymentStatuses, UserError, errorMessage,
        validatePaymentResponse, withTimeout, validatePayments, paymentResultIsConsistent};
})());
