-- AntiGaspi TEST: whole-kilo / unit / pack sales. Existing quantities are packs.
-- Apply before deploying the updated frontend. No payment data is changed.
BEGIN;
ALTER TABLE public.offers ADD COLUMN sale_unit text NOT NULL DEFAULT 'pack'
  CHECK (sale_unit IN ('kg','unit','pack'));
ALTER TABLE public.orders ADD COLUMN sale_unit text NOT NULL DEFAULT 'pack'
  CHECK (sale_unit IN ('kg','unit','pack'));
-- Existing table-level INSERT/SELECT privileges and ownership RLS remain intact.
-- Do not grant UPDATE on sale_unit: one offer keeps its stock denomination.
REVOKE UPDATE (sale_unit) ON public.offers FROM PUBLIC, anon, authenticated;

CREATE FUNCTION antigaspi_order_private.reserve_offer_with_unit(p_offer_id uuid,p_quantity integer,p_sale_unit text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_price integer; v_order_id uuid; v_sale_unit text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Debes iniciar sesion'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id=auth.uid() AND role='customer')
    THEN RAISE EXCEPTION 'Cliente no autorizado'; END IF;
  IF p_quantity IS NULL OR p_quantity<=0 THEN RAISE EXCEPTION 'Cantidad invalida'; END IF;
  IF p_sale_unit IS NULL OR p_sale_unit NOT IN ('kg','unit','pack')
    THEN RAISE EXCEPTION 'Modalidad de venta invalida'; END IF;
  UPDATE public.offers AS o SET quantity=o.quantity-p_quantity
    WHERE o.id=p_offer_id AND o.quantity>=p_quantity
    AND o.sale_unit=p_sale_unit AND o.is_active=true AND o.pickup_end>now()
    AND EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=o.business_id AND b.is_active=true)
    RETURNING o.sale_price,o.sale_unit INTO v_price,v_sale_unit;
  IF NOT FOUND THEN RAISE EXCEPTION 'Oferta no disponible'; END IF;
  INSERT INTO public.orders(customer_id,offer_id,quantity,total_amount,status,sale_unit)
    VALUES(auth.uid(),p_offer_id,p_quantity,v_price*p_quantity,'pending',v_sale_unit)
    RETURNING id INTO v_order_id;
  RETURN v_order_id;
END;
$$;
REVOKE ALL ON FUNCTION antigaspi_order_private.reserve_offer_with_unit(uuid,integer,text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION antigaspi_order_private.reserve_offer_with_unit(uuid,integer,text) TO authenticated,service_role;
CREATE FUNCTION public.reserve_offer_with_unit(p_offer_id uuid,p_quantity integer,p_sale_unit text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT antigaspi_order_private.reserve_offer_with_unit(p_offer_id,p_quantity,p_sale_unit);
$$;
REVOKE ALL ON FUNCTION public.reserve_offer_with_unit(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.reserve_offer_with_unit(uuid,integer,text) TO authenticated,service_role;
-- Old open tabs can reserve packs only; they cannot misinterpret a kilo/unit offer.
CREATE OR REPLACE FUNCTION antigaspi_order_private.reserve_offer(p_offer_id uuid,p_quantity integer)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path='' AS $$
  SELECT antigaspi_order_private.reserve_offer_with_unit(p_offer_id,p_quantity,'pack');
$$;
NOTIFY pgrst,'reload schema';
COMMIT;
