-- PROPOSED TEST migration. Explicit approval required before live deployment.
-- Move existing function objects without rewriting their business logic.
BEGIN;
CREATE SCHEMA antigaspi_order_private;
REVOKE ALL ON SCHEMA antigaspi_order_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA antigaspi_order_private TO authenticated, service_role;
ALTER FUNCTION public.reserve_offer(uuid,integer) SET SCHEMA antigaspi_order_private;
ALTER FUNCTION public.cancel_order(uuid) SET SCHEMA antigaspi_order_private;
REVOKE ALL ON FUNCTION antigaspi_order_private.reserve_offer(uuid,integer), antigaspi_order_private.cancel_order(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION antigaspi_order_private.reserve_offer(uuid,integer), antigaspi_order_private.cancel_order(uuid) TO authenticated, service_role;
CREATE FUNCTION public.reserve_offer(p_offer_id uuid,p_quantity integer)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT antigaspi_order_private.reserve_offer(p_offer_id,p_quantity);
$$;
CREATE FUNCTION public.cancel_order(p_order_id uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT antigaspi_order_private.cancel_order(p_order_id);
$$;
REVOKE ALL ON FUNCTION public.reserve_offer(uuid,integer), public.cancel_order(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.reserve_offer(uuid,integer), public.cancel_order(uuid) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
