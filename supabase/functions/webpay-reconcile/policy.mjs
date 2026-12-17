// TEST-only reconciliation decision. No database or network side effects.
export const ABANDONED_TEST_AGE_MS = 24 * 60 * 60 * 1000;
export function isTestEnvironment(commerceCode, baseUrl) {
  return commerceCode === "597055555532" &&
    baseUrl === "https://webpay3gint.transbank.cl";
}
export function decidePayment(payment, data, now, commerceCode, baseUrl) {
  if (!isTestEnvironment(commerceCode, baseUrl)) return "invalid_config";
  if (!payment || !data ||
      typeof payment.transaction_id !== "string" || !payment.transaction_id ||
      typeof payment.buy_order !== "string" || !payment.buy_order ||
      typeof payment.session_id !== "string" || !payment.session_id ||
      !Number.isSafeInteger(payment.amount) || payment.amount <= 0 ||
      data.buy_order !== payment.buy_order ||
      data.session_id !== payment.session_id || data.amount !== payment.amount) {
    return "invalid_reference";
  }
  // A confirmed provider decision always takes precedence over the local TEST cleanup.
  if (data.status === "AUTHORIZED" && data.response_code === 0) return "approve";
  if (data.status === "FAILED" && Number.isInteger(data.response_code) &&
      data.response_code !== 0) return "reject";
  const created = typeof payment.created_at === "string" ? Date.parse(payment.created_at) : NaN;
  if (data.status === "INITIALIZED" &&
      (data.response_code === -2 || data.response_code == null) &&
      payment.buy_order.startsWith("AGTEST-") &&
      payment.review_required === true &&
      Number.isFinite(now) && Number.isFinite(created) &&
      now - created >= ABANDONED_TEST_AGE_MS) {
    return "close_abandoned_test";
  }
  // Unknown states, including any unexpected response code, remain pending.
  return "pending";
}
export async function closeAbandonedTest(admin, payment, data, now, commerceCode, baseUrl) {
  if (decidePayment(payment, data, now, commerceCode, baseUrl) !== "close_abandoned_test") {
    return "not_eligible";
  }
  const {data: result, error} = await admin.rpc("close_abandoned_test_payment", {
    p_payment_id: payment.id,
    p_token: payment.transaction_id,
    p_buy_order: data.buy_order,
    p_session_id: data.session_id,
    p_amount: data.amount,
    p_provider_status: data.status,
    p_response_code: data.response_code ?? null
  });
  if (error || !["closed", "already_closed", "not_eligible"].includes(result)) {
    throw new Error("TEST_CLOSURE_RPC_ERROR");
  }
  return result;
}
