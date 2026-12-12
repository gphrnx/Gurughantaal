-- Phase F12: Security & Production-Readiness Hardening
-- 1. Pin search_path on helper/trigger functions flagged by Supabase security advisor.
-- 2. Revoke direct PUBLIC/anon/authenticated EXECUTE on internal SECURITY DEFINER helper & trigger functions.

ALTER FUNCTION public.set_updated_at() SET search_path = public;
ALTER FUNCTION public.next_order_number() SET search_path = public;
ALTER FUNCTION public._infer_indian_state_from_pin(text) SET search_path = public;

REVOKE ALL ON FUNCTION public._resolve_shipping_rule(text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.trg_sync_low_stock_on_movement() FROM PUBLIC, anon, authenticated;
