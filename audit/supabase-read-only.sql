-- AntiGaspi Chile: security inventory only. Run in Supabase SQL Editor after review.
-- No writes, function calls with side effects, secrets, tokens or customer data.
BEGIN TRANSACTION READ ONLY;

-- 1. RLS must be enabled on every exposed table.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       c.relforcerowsecurity AS force_rls
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','businesses','offers','orders','payments')
ORDER BY c.relname;

-- 2. Inspect row policies and both USING and WITH CHECK. Do not assume enabled RLS is sufficient.
SELECT tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname='public'
  AND tablename IN ('profiles','businesses','offers','orders','payments')
ORDER BY tablename, policyname;

-- 3. Effective table privileges, including inherited/public grants.
SELECT c.relname AS table_name, r.role_name,
       has_table_privilege(r.role_name,c.oid,'SELECT') AS can_select,
       has_table_privilege(r.role_name,c.oid,'INSERT') AS can_insert,
       has_table_privilege(r.role_name,c.oid,'UPDATE') AS can_update,
       has_table_privilege(r.role_name,c.oid,'DELETE') AS can_delete
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
CROSS JOIN (VALUES ('anon'),('authenticated'),('service_role')) AS r(role_name)
WHERE n.nspname='public' AND c.relname IN ('profiles','businesses','offers','orders','payments')
ORDER BY c.relname,r.role_name;

-- 4. Sensitive column privileges (even if table-level SELECT/UPDATE are revoked).
SELECT c.relname AS table_name,a.attname AS column_name,r.role_name,
       has_column_privilege(r.role_name,c.oid,a.attnum,'SELECT') AS can_select,
       has_column_privilege(r.role_name,c.oid,a.attnum,'UPDATE') AS can_update,
       has_column_privilege(r.role_name,c.oid,a.attnum,'INSERT') AS can_insert
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
JOIN pg_attribute a ON a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
CROSS JOIN (VALUES ('anon'),('authenticated')) AS r(role_name)
WHERE n.nspname='public' AND (
    (c.relname='profiles' AND a.attname IN ('id','role')) OR
    (c.relname='businesses' AND a.attname IN ('owner_id','is_active')) OR
    (c.relname='offers' AND a.attname IN ('business_id','quantity','sale_price','is_active')) OR
    (c.relname='orders' AND a.attname IN ('customer_id','offer_id','quantity','total_amount','status')) OR
    (c.relname='payments' AND a.attname IN ('order_id','amount','status','transaction_id','buy_order','session_id','review_required','review_reason')))
ORDER BY c.relname,a.attname,r.role_name;

-- 5. All public functions: execution permissions and SECURITY DEFINER context.
SELECT p.proname,pg_get_function_identity_arguments(p.oid) AS signature,
       p.prosecdef AS security_definer,p.proconfig AS function_settings,
       has_function_privilege('anon',p.oid,'EXECUTE') AS anon_execute,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_execute,
       has_function_privilege('service_role',p.oid,'EXECUTE') AS service_role_execute
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.prokind='f'
ORDER BY p.proname,signature;

-- 6. Constraints, uniqueness and trigger protection.
SELECT c.relname AS table_name,k.conname,pg_get_constraintdef(k.oid) AS definition
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('profiles','businesses','offers','orders','payments')
ORDER BY 1,2;

SELECT tablename,indexname,indexdef FROM pg_indexes WHERE schemaname='public'
  AND tablename IN ('profiles','businesses','offers','orders','payments')
ORDER BY 1,2;

SELECT c.relname AS table_name,t.tgname,t.tgenabled,pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND NOT t.tgisinternal
  AND c.relname IN ('profiles','businesses','offers','orders','payments')
ORDER BY 1,2;

-- 7. Aggregate consistency only; never expose individual payment tokens/IDs or client information.
SELECT o.status AS order_status,p.status AS payment_status,count(*) AS count
FROM public.orders o LEFT JOIN public.payments p ON p.order_id=o.id
GROUP BY o.status,p.status ORDER BY 1,2;

SELECT count(*) FILTER (WHERE p.status='pending' AND p.created_at<now()-interval '30 minutes') AS pending_over_30min,
       count(*) FILTER (WHERE p.status='approved' AND o.status NOT IN ('paid','collected')) AS approved_order_mismatch,
       count(*) FILTER (WHERE p.amount<>o.total_amount) AS amount_mismatch,
       count(*) FILTER (WHERE p.status='pending' AND o.status='cancelled') AS pending_cancelled_order
FROM public.payments p JOIN public.orders o ON o.id=p.order_id;

ROLLBACK;
