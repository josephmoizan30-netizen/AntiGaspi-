-- TEST only: deployed to AntiGaspi on 2026-12-17 as enable_secure_test_pickup.
-- Kept here for repeatable isolated tests. Never deploy to production.
-- New private schema; no changes to existing payment rows.
BEGIN;
CREATE SCHEMA antigaspi_pickup_private;
REVOKE ALL ON SCHEMA antigaspi_pickup_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA antigaspi_pickup_private TO authenticated;
CREATE TABLE antigaspi_pickup_private.codes(
  order_id uuid PRIMARY KEY REFERENCES public.orders(id),
  code uuid UNIQUE,
  issued_at timestamptz NOT NULL DEFAULT now(),
  collected_at timestamptz,
  collected_by uuid,
  CHECK ((code IS NOT NULL AND collected_at IS NULL AND collected_by IS NULL)
      OR (code IS NULL AND collected_at IS NOT NULL AND collected_by IS NOT NULL))
);
ALTER TABLE antigaspi_pickup_private.codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE antigaspi_pickup_private.codes FROM PUBLIC, anon, authenticated, service_role;

-- Only the owning customer can obtain/retrieve a code for an eligible, paid TEST order.
CREATE FUNCTION antigaspi_pickup_private.issue_code(p_order_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid(); v_code uuid;
BEGIN
  IF v_user IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id=v_user AND role='customer'
  ) THEN RAISE EXCEPTION 'Retiro no disponible'; END IF;
  PERFORM o.id FROM public.orders o
  JOIN public.offers f ON f.id=o.offer_id
  WHERE o.id=p_order_id AND o.customer_id=v_user AND o.status='paid'
    AND f.pickup_end>now() FOR UPDATE OF o;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.payments p JOIN public.orders o ON o.id=p.order_id
    WHERE o.id=p_order_id AND p.provider='webpay' AND p.status='approved'
      AND p.buy_order LIKE 'AGTEST-%' AND p.amount=o.total_amount
  ) THEN RAISE EXCEPTION 'Retiro no disponible'; END IF;
  INSERT INTO antigaspi_pickup_private.codes(order_id,code)
    VALUES (p_order_id,pg_catalog.gen_random_uuid()) ON CONFLICT(order_id) DO NOTHING;
  SELECT code INTO v_code FROM antigaspi_pickup_private.codes WHERE order_id=p_order_id;
  IF v_code IS NULL THEN RAISE EXCEPTION 'Retiro no disponible'; END IF;
  RETURN v_code;
END $$;

-- Merchant must own the business, know the code, and be within the pickup window.
-- Lock order first, then consume code. No payment or stock update is performed.
CREATE FUNCTION antigaspi_pickup_private.collect_code(p_order_id uuid,p_code uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid:=auth.uid();
BEGIN
  IF v_user IS NULL OR p_code IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id=v_user AND role='merchant'
  ) THEN RETURN false; END IF;
  PERFORM o.id FROM public.orders o JOIN public.offers f ON f.id=o.offer_id
    JOIN public.businesses b ON b.id=f.business_id
  WHERE o.id=p_order_id AND b.owner_id=v_user AND o.status='paid'
    AND f.pickup_start<=now() AND f.pickup_end>now() FOR UPDATE OF o;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.payments p JOIN public.orders o ON o.id=p.order_id
    WHERE o.id=p_order_id AND p.provider='webpay' AND p.status='approved'
      AND p.buy_order LIKE 'AGTEST-%' AND p.amount=o.total_amount
  ) THEN RETURN false; END IF;
  UPDATE antigaspi_pickup_private.codes
    SET code=NULL,collected_at=now(),collected_by=v_user
    WHERE order_id=p_order_id AND code=p_code AND collected_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.orders SET status='collected' WHERE id=p_order_id AND status='paid';
  IF NOT FOUND THEN RAISE EXCEPTION 'Retiro no disponible'; END IF;
  RETURN true;
END $$;

-- Public API wrappers are SECURITY INVOKER. Keep private schema out of exposed schemas.
CREATE FUNCTION public.issue_test_pickup_code(p_order_id uuid)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT antigaspi_pickup_private.issue_code(p_order_id);
$$;
CREATE FUNCTION public.collect_test_pickup(p_order_id uuid,p_code uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
 SELECT antigaspi_pickup_private.collect_code(p_order_id,p_code);
$$;
REVOKE ALL ON FUNCTION antigaspi_pickup_private.issue_code(uuid), antigaspi_pickup_private.collect_code(uuid,uuid), public.issue_test_pickup_code(uuid), public.collect_test_pickup(uuid,uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION antigaspi_pickup_private.issue_code(uuid), antigaspi_pickup_private.collect_code(uuid,uuid), public.issue_test_pickup_code(uuid), public.collect_test_pickup(uuid,uuid) TO authenticated;
COMMIT;
