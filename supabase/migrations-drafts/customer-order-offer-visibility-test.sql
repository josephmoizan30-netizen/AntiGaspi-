-- TEST only: preserve customer order history and pickup metadata after catalog availability changes.
-- No order, payment, or stock writes. Avoid recursion between orders and offers RLS.
CREATE FUNCTION antigaspi_order_private.customer_has_order_for_offer(p_offer_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.offer_id=p_offer_id AND o.customer_id=auth.uid()
  );
$$;
REVOKE ALL ON FUNCTION antigaspi_order_private.customer_has_order_for_offer(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION antigaspi_order_private.customer_has_order_for_offer(uuid) TO authenticated;
CREATE POLICY offers_customer_order_read ON public.offers FOR SELECT TO authenticated
USING (antigaspi_order_private.customer_has_order_for_offer(id));

-- Verified on AntiGaspi TEST on 2026-12-26: owner can read own hidden offer; unrelated authenticated identity and anon cannot.
