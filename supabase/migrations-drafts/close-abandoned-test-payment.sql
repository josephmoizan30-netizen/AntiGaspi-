-- DRAFT: not deployed. Apply only after review and isolated transaction tests.
-- Local TEST cleanup is NOT evidence of a provider rejection.
BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS local_closure_reason text,
  ADD COLUMN IF NOT EXISTS local_closed_at timestamptz;

CREATE OR REPLACE FUNCTION public.close_abandoned_test_payment(
  p_payment_id uuid,
  p_token text,
  p_buy_order text,
  p_session_id text,
  p_amount integer,
  p_provider_status text,
  p_response_code integer
)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $fn$
DECLARE
  v_order_id uuid;
  v_order public.orders%ROWTYPE;
  v_payment public.payments%ROWTYPE;
  v_count integer;
BEGIN
  -- Trusted service role only; Webpay TEST environment is separately checked by the Edge Function.
  -- Never treat an ambiguous production payment as rejected.
  IF p_payment_id IS NULL OR p_token IS NULL OR btrim(p_token) = ''
     OR p_buy_order IS NULL OR p_buy_order NOT LIKE 'AGTEST-%'
     OR p_session_id IS NULL OR btrim(p_session_id) = ''
     OR p_amount IS NULL OR p_amount <= 0
     OR p_provider_status IS DISTINCT FROM 'INITIALIZED'
     OR (p_response_code IS NOT NULL AND p_response_code <> -2)
  THEN RETURN 'not_eligible'; END IF;

  SELECT order_id INTO v_order_id
  FROM public.payments WHERE id = p_payment_id AND provider = 'webpay';
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;

  -- Same lock order as confirm_payment, prepare_payment and reject_payment.
  SELECT * INTO v_order FROM public.orders WHERE id = v_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;
  SELECT * INTO v_payment FROM public.payments
  WHERE id = p_payment_id AND order_id = v_order_id AND provider = 'webpay'
  FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_eligible'; END IF;

  IF v_payment.transaction_id IS DISTINCT FROM p_token
     OR v_payment.buy_order IS DISTINCT FROM p_buy_order
     OR v_payment.session_id IS DISTINCT FROM p_session_id
     OR v_payment.amount IS DISTINCT FROM p_amount
     OR v_order.total_amount IS DISTINCT FROM p_amount
  THEN RETURN 'not_eligible'; END IF;

  -- Replaying the same request never restores stock a second time.
  IF v_payment.status = 'rejected' AND v_order.status = 'cancelled'
     AND v_payment.local_closed_at IS NOT NULL
     AND v_payment.local_closure_reason IN (
       'TEST_ABANDONED_INITIALIZED_MINUS_2','TEST_ABANDONED_INITIALIZED_NO_CODE'
     )
  THEN RETURN 'already_closed'; END IF;

  IF v_payment.status IS DISTINCT FROM 'pending'
     OR v_order.status IS DISTINCT FROM 'pending'
     OR v_payment.review_required IS DISTINCT FROM TRUE
     OR v_payment.created_at IS NULL
     OR v_payment.created_at > now() - interval '24 hours'
     OR v_order.created_at IS NULL
     OR v_order.created_at > now() - interval '24 hours'
     OR v_order.quantity IS NULL OR v_order.quantity <= 0
     OR EXISTS (
       SELECT 1 FROM public.payments p
       WHERE p.order_id = v_order_id AND p.id <> p_payment_id
       AND p.status IS DISTINCT FROM 'rejected'
     )
  THEN RETURN 'not_eligible'; END IF;

  -- The payment, reservation and stock changes are a single database transaction.
  UPDATE public.payments
  SET status = 'rejected',
      local_closure_reason = CASE WHEN p_response_code = -2
        THEN 'TEST_ABANDONED_INITIALIZED_MINUS_2'
        ELSE 'TEST_ABANDONED_INITIALIZED_NO_CODE' END,
      local_closed_at = now()
  WHERE id = p_payment_id AND status = 'pending';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'TEST payment changed'; END IF;

  UPDATE public.orders SET status = 'cancelled'
  WHERE id = v_order_id AND status = 'pending';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'TEST order changed'; END IF;

  -- Do not change is_active or pickup dates, even if the offer already expired.
  UPDATE public.offers SET quantity = quantity + v_order.quantity
  WHERE id = v_order.offer_id;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'TEST stock restoration failed'; END IF;
  RETURN 'closed';
END;
$fn$;

REVOKE ALL ON FUNCTION public.close_abandoned_test_payment(uuid,text,text,text,integer,text,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.close_abandoned_test_payment(uuid,text,text,text,integer,text,integer)
  TO service_role;

COMMENT ON FUNCTION public.close_abandoned_test_payment(uuid,text,text,text,integer,text,integer)
  IS 'Atomic local closure of verified, old Webpay TEST attempts only; not a production or provider rejection policy.';

COMMIT;
