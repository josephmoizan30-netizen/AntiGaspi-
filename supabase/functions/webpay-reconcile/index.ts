
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { isTestEnvironment, decidePayment, closeAbandonedTest } from "./policy.mjs";

Deno.serve(async (req) => {

  const json = (body: object, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store"
      }
    });

  try {

    if (req.method !== "POST") {
      return json({
        success: false,
        message: "Metodo no permitido"
      }, 405);
    }

    const secret = Deno.env.get(
      "WEBPAY_RECONCILE_SECRET"
    );

    if (
      !secret ||
      req.headers.get("x-reconcile-secret") !== secret
    ) {
      return json({
        success: false,
        message: "Acceso no autorizado"
      }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const commerceCode = Deno.env.get("WEBPAY_COMMERCE_CODE");
    const apiKey = Deno.env.get("WEBPAY_API_KEY");
    const baseUrl = Deno.env.get("WEBPAY_BASE_URL");

    if (
      !supabaseUrl ||
      !serviceKey ||
      !apiKey ||
      !commerceCode ||
      !baseUrl ||
      !isTestEnvironment(commerceCode, baseUrl)
    ) {
      return json({
        success: false,
        message: "Configuracion TEST invalida"
      }, 500);
    }

    const admin = createClient(
      supabaseUrl,
      serviceKey,
      {
        auth: {
          persistSession: false,
          autoRefreshToken: false
        }
      }
    );

    const now = Date.now();

    const cutoff = new Date(
      now - 15 * 60 * 1000
    ).toISOString();

    const reviewCutoff = new Date(
      now - 30 * 60 * 1000
    ).toISOString();

    let checked = 0;
    let approved = 0;
    let rejected = 0;
    let pending = 0;
    let abandoned_test_closed = 0;
    let skipped = 0;
    let errors = 0;

    const { error: reviewError } = await admin
      .from("payments")
      .update({
        review_required: true,
        review_reason: "PAGO_PENDIENTE_30_MINUTOS",
        review_requested_at: new Date().toISOString()
      })
      .eq("provider", "webpay")
      .eq("status", "pending")
      .eq("review_required", false)
      .lte("created_at", reviewCutoff);

    if (reviewError) {
      errors++;
      console.log("REVIEW_UPDATE_ERROR");
    }

    const { data: payments, error: queryError } =
      await admin
        .from("payments")
        .select(
          "id, amount, transaction_id, buy_order, session_id, created_at, review_required"
        )
        .eq("provider", "webpay")
        .eq("status", "pending")
        .not("transaction_id", "is", null)
        .lte("created_at", cutoff)
        .order("updated_at", { ascending: true })
        .limit(5);

    if (queryError) {
      return json({
        success: false,
        message: "Error consultando pagos"
      }, 500);
    }

    for (const payment of payments || []) {

      checked++;

      try {

        const endpoint =
          baseUrl +
          "/rswebpaytransaction/api/webpay/v1.2/transactions/" +
          encodeURIComponent(payment.transaction_id);

        const response = await fetch(endpoint, {
          method: "GET",
          headers: {
            "Tbk-Api-Key-Id": commerceCode,
            "Tbk-Api-Key-Secret": apiKey,
            "Content-Type": "application/json"
          },
          signal: AbortSignal.timeout(8000)
        });

        if (!response.ok) {
          throw new Error("WEBPAY_HTTP_ERROR");
        }

        const data = await response.json();

        console.log("WEBPAY_STATUS", {
          status: data.status,
          response_code: data.response_code
        });

        const decision = decidePayment(payment, data, now, commerceCode, baseUrl);
        if (decision === "invalid_reference" || decision === "invalid_config") {
          throw new Error("REFERENCES_OR_CONFIG_MISMATCH");
        }

        if (decision === "approve") {

          const { data: confirmedId, error } =
            await admin.rpc("confirm_payment", {
              p_token: payment.transaction_id,
              p_buy_order: data.buy_order,
              p_session_id: data.session_id,
              p_amount: data.amount
            });

          if (error || !confirmedId) {
            throw new Error("CONFIRM_PAYMENT_ERROR");
          }

          approved++;

        } else if (decision === "reject") {

          const { data: rejectedOk, error } =
            await admin.rpc("reject_payment", {
              p_payment_id: payment.id
            });

          if (error || rejectedOk !== true) {
            throw new Error("REJECT_PAYMENT_ERROR");
          }

          rejected++;

        } else if (decision === "close_abandoned_test") {

          const result = await closeAbandonedTest(admin, payment, data, now, commerceCode, baseUrl);
          if (result === "closed") {
            abandoned_test_closed++;
            console.log("TEST_ABANDONED_LOCAL_CLOSURE");
          } else if (result === "already_closed") {
            skipped++;
          } else {
            pending++;
          }

        } else {

          pending++;

        }

      } catch {

        errors++;
        console.log("RECONCILE_PAYMENT_ERROR");

      }

      const { error: touchError } = await admin
        .from("payments")
        .update({
          updated_at: new Date().toISOString()
        })
        .eq("id", payment.id)
        .eq("status", "pending");

      if (touchError) {
        errors++;
      }

    }

    const { error: clearError } = await admin
      .from("payments")
      .update({
        review_required: false,
        review_reason: null,
        review_requested_at: null
      })
      .eq("provider", "webpay")
      .in("status", ["approved", "rejected"])
      .eq("review_required", true);

    if (clearError) {
      errors++;
    }

    const { count, error: countError } = await admin
      .from("payments")
      .select("id", {
        count: "exact",
        head: true
      })
      .eq("provider", "webpay")
      .eq("status", "pending")
      .eq("review_required", true);

    if (countError) {
      errors++;
    }

    return json({
      success: true,
      app: "AntiGaspi Chile",
      mode: "TEST",
      checked,
      approved,
      rejected,
      abandoned_test_closed,
      skipped,
      pending,
      errors,
      manual_review: countError ? null : count
    });

  } catch {

    console.log("RECONCILE_FATAL_ERROR");

    return json({
      success: false,
      message: "Error interno"
    }, 500);

  }

});
