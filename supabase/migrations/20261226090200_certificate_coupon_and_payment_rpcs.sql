-- =============================================================================
-- CERTIFICATE COUPON, PAYMENT, ADMIN AND WEBHOOK RPCs
-- DATE: 2026-12-26
-- =============================================================================
-- All functions are SECURITY DEFINER with a fixed search_path. Identity is
-- always derived from auth.uid() inside the database. Clients never pass an
-- amount, student id, order status or entitlement status.
--
-- Service-role-only functions (attach/fail order creation and record webhook
-- payment events) are executable ONLY by service_role.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Required task count helper (also defined idempotently in 090400 so this
-- migration can gate payment-order creation before 090400 is applied).
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_required_task_count(
  p_domain_slug text,
  p_duration text
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '1 Month' THEN 5
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '2 Months' THEN 7
    WHEN p_domain_slug IN ('artificial-intelligence', 'full-stack') AND p_duration = '3 Months' THEN 10
    WHEN p_duration = '1 Month' THEN 3
    WHEN p_duration = '2 Months' THEN 4
    ELSE 5
  END;
$$;

REVOKE ALL ON FUNCTION public.certificate_required_task_count(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.certificate_required_task_count(text, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- Internal state serializer (no auth checks; callers must authorize first)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_state_json(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_ent      public.certificate_entitlements;
  v_checkout jsonb;
  v_now      timestamptz := now();
  v_approved integer := 0;
  v_required integer := 0;
  v_domain   text;
  v_duration text;
BEGIN
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.internship_id = p_internship_id;
  IF NOT FOUND THEN
    v_ent := public.certificate_ensure_entitlement(p_internship_id);
  END IF;

  SELECT d.slug, i.duration
    INTO v_domain, v_duration
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id;

  SELECT count(*) INTO v_approved
    FROM public.submissions s
    WHERE s.internship_id = p_internship_id
      AND s.status = 'approved';

  v_required := GREATEST(COALESCE(public.certificate_required_task_count(v_domain, v_duration), 0), 0);

  -- Only surface an existing checkout session to a student who is currently
  -- eligible to pay. If required task approvals are later withdrawn, the
  -- server-side initiation gate must not be bypassed by a stale session hint.
  IF v_ent.status = 'payable' AND v_required > 0 AND v_approved >= v_required THEN
    SELECT jsonb_build_object(
             'merchant_order_id', o.merchant_order_id,
             'payment_session_id', o.payment_session_id,
             'amount_paise', o.amount_paise,
             'currency', o.currency,
             'expires_at', o.expires_at
           )
      INTO v_checkout
      FROM public.certificate_payment_orders o
      WHERE o.entitlement_id = v_ent.id
        AND o.status = 'pending'
        AND o.payment_session_id IS NOT NULL
        AND o.expires_at > v_now
      ORDER BY o.created_at DESC
      LIMIT 1;
  END IF;

  RETURN jsonb_build_object(
    'entitlement_id', v_ent.id,
    'internship_id', v_ent.internship_id,
    'cohort', v_ent.cohort,
    'pricing_policy_id', v_ent.pricing_policy_id,
    'list_amount_paise', v_ent.list_amount_paise,
    'discount_paise', v_ent.discount_paise,
    'amount_payable_paise', v_ent.amount_payable_paise,
    'amount_paid_paise', v_ent.amount_paid_paise,
    'currency', v_ent.currency,
    'status', v_ent.status,
    'settlement_source', v_ent.settlement_source,
    'settled_at', v_ent.settled_at,
    'coupon_code', v_ent.coupon_code_snapshot,
    'coupon_redeemed_at', v_ent.coupon_redeemed_at,
    'payment_reference', v_ent.payment_reference,
    'issuance_ready', (v_ent.status = 'settled'),
    'payment_required', (v_ent.status = 'payable'),
    'fee_waived', (v_ent.discount_paise > 0),
    'tasks_approved', v_approved,
    'tasks_required', v_required,
    'tasks_remaining', GREATEST(v_required - v_approved, 0),
    'tasks_complete', (v_required > 0 AND v_approved >= v_required),
    'payment_allowed', (v_ent.status = 'payable' AND v_required > 0 AND v_approved >= v_required),
    'checkout', v_checkout,
    'server_time', v_now
  );
END $$;

REVOKE ALL ON FUNCTION public.certificate_state_json(uuid) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Student: read own certificate payment/waiver state
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_certificate_payment_state(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.internships i
    WHERE i.id = p_internship_id AND i.student_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Internship not found for this account' USING ERRCODE = 'insufficient_privilege';
  END IF;

  PERFORM public.certificate_ensure_entitlement(p_internship_id);
  RETURN public.certificate_state_json(p_internship_id);
END $$;

REVOKE ALL ON FUNCTION public.get_my_certificate_payment_state(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_certificate_payment_state(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- Student: redeem a 100% waiver coupon for own payable entitlement
--   * Only a payable entitlement can consume a coupon.
--   * Coupon validity is evaluated once, transactionally, under row locks.
--   * The waiver snapshot on the entitlement is permanent and independent of
--     any later coupon edit, expiry, exhaustion or disabling.
--   * Any open local payment order is cancelled; no Cashfree order is created.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.apply_certificate_coupon(
  p_internship_id uuid,
  p_coupon_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_ent       public.certificate_entitlements;
  v_coupon    public.certificate_coupons;
  v_code      text;
  v_now       timestamptz := now();
  v_unavail   jsonb := jsonb_build_object(
    'ok', false,
    'error_code', 'COUPON_UNAVAILABLE',
    'error', 'This coupon is invalid, expired, exhausted, or disabled.'
  );
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.internships i
    WHERE i.id = p_internship_id AND i.student_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Internship not found for this account' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_ent := public.certificate_ensure_entitlement(p_internship_id);

  -- Serialize all entitlement financial transitions.
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_ent.id
    FOR UPDATE;

  v_code := upper(btrim(coalesce(p_coupon_code, '')));

  IF v_ent.status = 'settled' THEN
    IF v_ent.settlement_source = 'coupon'
       AND v_ent.coupon_code_snapshot = v_code THEN
      RETURN jsonb_build_object(
        'ok', true,
        'applied', false,
        'already_applied', true,
        'state', public.certificate_state_json(p_internship_id)
      );
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'applied', false,
      'already_covered', true,
      'message', 'The certificate fee is already covered for this internship. No coupon was consumed.',
      'state', public.certificate_state_json(p_internship_id)
    );
  END IF;

  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' THEN
    RETURN v_unavail;
  END IF;

  SELECT c.* INTO v_coupon
    FROM public.certificate_coupons c
    WHERE c.code = v_code
    FOR UPDATE;

  IF NOT FOUND
     OR v_coupon.disabled
     OR v_now < v_coupon.valid_from
     OR (v_coupon.expires_at IS NOT NULL AND v_now >= v_coupon.expires_at)
     OR v_coupon.redemption_count >= v_coupon.max_redemptions THEN
    RETURN v_unavail;
  END IF;

  UPDATE public.certificate_entitlements
    SET discount_paise       = v_ent.list_amount_paise,
        amount_payable_paise = 0,
        status               = 'settled',
        settlement_source    = 'coupon',
        settled_at           = v_now,
        coupon_id            = v_coupon.id,
        coupon_code_snapshot = v_coupon.code,
        coupon_redeemed_at   = v_now,
        updated_at           = v_now
    WHERE id = v_ent.id;

  INSERT INTO public.certificate_coupon_redemptions (
    coupon_id, entitlement_id, internship_id, student_id,
    coupon_code_snapshot, discount_paise, redeemed_at
  )
  VALUES (
    v_coupon.id, v_ent.id, v_ent.internship_id, v_ent.student_id,
    v_coupon.code, v_ent.list_amount_paise, v_now
  );

  UPDATE public.certificate_coupons
    SET redemption_count = redemption_count + 1,
        updated_at = v_now
    WHERE id = v_coupon.id;

  -- A payable entitlement has never been paid, so any local in-flight order
  -- must be closed. A late provider success is ledgered as duplicate_payment.
  UPDATE public.certificate_payment_orders
    SET status = 'cancelled',
        failure_code = 'COUPON_APPLIED',
        failure_reason = 'Coupon applied before payment completed.',
        updated_at = v_now
    WHERE entitlement_id = v_ent.id
      AND status IN ('creating', 'pending');

  RETURN jsonb_build_object(
    'ok', true,
    'applied', true,
    'already_applied', false,
    'state', public.certificate_state_json(p_internship_id)
  );
END $$;

REVOKE ALL ON FUNCTION public.apply_certificate_coupon(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.apply_certificate_coupon(uuid, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- Student: prepare (or reuse) a local Cashfree order intent
--   The server then calls Cashfree POST /orders and attaches the resulting
--   payment_session_id through the service-role-only RPC below.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prepare_certificate_payment_order(p_internship_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid       uuid := auth.uid();
  v_ent       public.certificate_entitlements;
  v_order     public.certificate_payment_orders;
  v_now       timestamptz := now();
  v_merchant  text;
  v_approved  integer := 0;
  v_required  integer := 0;
  v_domain    text;
  v_duration  text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.internships i
    WHERE i.id = p_internship_id AND i.student_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Internship not found for this account' USING ERRCODE = 'insufficient_privilege';
  END IF;

  v_ent := public.certificate_ensure_entitlement(p_internship_id);

  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_ent.id
    FOR UPDATE;

  IF v_ent.status = 'settled' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'ALREADY_SETTLED',
      'error', 'The certificate fee is already covered. No payment is required.'
    );
  END IF;

  IF v_ent.amount_payable_paise <= 0 OR v_ent.list_amount_paise <= 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'NOT_PAYABLE',
      'error', 'No certificate fee is payable for this internship.'
    );
  END IF;

  -- Trusted server-side payment initiation gate. Payment can only begin once
  -- every domain/duration-aware required internship task has been approved in
  -- the database. Blocked students cannot prepare or reuse any payment order;
  -- their coupon redemption and any already-settled entitlement remain intact.
  SELECT d.slug, i.duration
    INTO v_domain, v_duration
    FROM public.internships i
    LEFT JOIN public.domains d ON d.id = i.domain_id
    WHERE i.id = p_internship_id;

  SELECT count(*) INTO v_approved
    FROM public.submissions s
    WHERE s.internship_id = p_internship_id
      AND s.status = 'approved';

  v_required := public.certificate_required_task_count(v_domain, v_duration);
  IF v_required IS NULL OR v_required < 1 THEN
    v_required := 5;
  END IF;

  IF v_approved < v_required THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'TASKS_INCOMPLETE',
      'retryable', false,
      'error', format(
        'Complete and get approval for all %s required internship tasks before paying for your certificate (%s of %s approved).',
        v_required, v_approved, v_required
      ),
      'approved_tasks', v_approved,
      'required_tasks', v_required,
      'remaining_tasks', v_required - v_approved
    );
  END IF;

  -- Retire stale local attempts. A late verified provider success can still
  -- settle a payable entitlement regardless of the local order's old status.
  UPDATE public.certificate_payment_orders o
    SET status = CASE WHEN o.status = 'creating' THEN 'failed' ELSE 'expired' END,
        failure_code = CASE WHEN o.status = 'creating' THEN 'CREATION_TIMED_OUT' ELSE 'ORDER_EXPIRED' END,
        failure_reason = CASE
          WHEN o.status = 'creating' THEN 'Cashfree order session was not attached in time.'
          ELSE 'The local checkout window expired.'
        END,
        updated_at = v_now
    WHERE o.entitlement_id = v_ent.id
      AND (
        (o.status = 'creating' AND o.created_at < v_now - interval '2 minutes')
        OR (o.status = 'pending' AND (
          o.payment_session_id IS NULL
          OR o.expires_at IS NULL
          OR o.expires_at <= v_now
        ))
      );

  -- Reuse an unexpired checkout session if one already exists.
  SELECT o.* INTO v_order
    FROM public.certificate_payment_orders o
    WHERE o.entitlement_id = v_ent.id
      AND o.status = 'pending'
      AND o.payment_session_id IS NOT NULL
      AND o.expires_at > v_now
    ORDER BY o.created_at DESC
    LIMIT 1;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'ok', true,
      'reused', true,
      'order', jsonb_build_object(
        'merchant_order_id', v_order.merchant_order_id,
        'cf_order_id', v_order.cf_order_id,
        'payment_session_id', v_order.payment_session_id,
        'amount_paise', v_order.amount_paise,
        'currency', v_order.currency,
        'expires_at', v_order.expires_at
      )
    );
  END IF;

  -- A very recent unattached attempt is probably mid-flight in another tab.
  IF EXISTS (
    SELECT 1 FROM public.certificate_payment_orders o
    WHERE o.entitlement_id = v_ent.id
      AND o.status = 'creating'
      AND o.created_at >= v_now - interval '2 minutes'
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'PAYMENT_ORDER_IN_PROGRESS',
      'retryable', true,
      'error', 'A payment session is already being prepared. Please wait a moment and try again.'
    );
  END IF;

  v_merchant := 'YRN-CERT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 18));

  INSERT INTO public.certificate_payment_orders (
    entitlement_id, internship_id, student_id,
    merchant_order_id, amount_paise, currency,
    status, expires_at, created_at, updated_at
  )
  VALUES (
    v_ent.id, v_ent.internship_id, v_ent.student_id,
    v_merchant, v_ent.amount_payable_paise, v_ent.currency,
    'creating', v_now + interval '5 minutes', v_now, v_now
  )
  RETURNING * INTO v_order;

  RETURN jsonb_build_object(
    'ok', true,
    'reused', false,
    'order', jsonb_build_object(
      'merchant_order_id', v_order.merchant_order_id,
      'cf_order_id', v_order.cf_order_id,
      'payment_session_id', v_order.payment_session_id,
      'amount_paise', v_order.amount_paise,
      'currency', v_order.currency,
      'expires_at', v_order.expires_at
    )
  );
END $$;

REVOKE ALL ON FUNCTION public.prepare_certificate_payment_order(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.prepare_certificate_payment_order(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- Service role only: attach Cashfree order/session to a local intent
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.attach_certificate_payment_order(
  p_merchant_order_id text,
  p_cf_order_id text,
  p_payment_session_id text,
  p_expires_at timestamptz DEFAULT NULL,
  p_provider_status text DEFAULT 'ACTIVE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order        public.certificate_payment_orders;
  v_cf_order_id  text := nullif(btrim(coalesce(p_cf_order_id, '')), '');
  v_session_id   text := nullif(btrim(coalesce(p_payment_session_id, '')), '');
  v_status       text := COALESCE(nullif(btrim(coalesce(p_provider_status, '')), ''), 'ACTIVE');
  v_expires      timestamptz := COALESCE(p_expires_at, now() + interval '15 minutes');
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'This function is restricted to the service role' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_cf_order_id IS NULL OR v_session_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_PROVIDER_RESPONSE',
      'error', 'Cashfree did not return a usable order session.');
  END IF;

  SELECT o.* INTO v_order
    FROM public.certificate_payment_orders o
    WHERE o.merchant_order_id = p_merchant_order_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'ORDER_NOT_FOUND', 'error', 'Payment order not found.');
  END IF;

  IF v_order.status = 'pending'
     AND v_order.cf_order_id = v_cf_order_id
     AND v_order.payment_session_id = v_session_id THEN
    RETURN jsonb_build_object('ok', true, 'already_attached', true,
      'order', jsonb_build_object(
        'merchant_order_id', v_order.merchant_order_id,
        'cf_order_id', v_order.cf_order_id,
        'payment_session_id', v_order.payment_session_id,
        'amount_paise', v_order.amount_paise,
        'currency', v_order.currency,
        'expires_at', v_order.expires_at
      ));
  END IF;

  IF v_order.status <> 'creating' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'ORDER_NOT_ATTACHABLE',
      'error', 'Payment order is no longer awaiting a provider session.');
  END IF;

  UPDATE public.certificate_payment_orders
    SET cf_order_id = v_cf_order_id,
        payment_session_id = v_session_id,
        status = 'pending',
        provider_status = v_status,
        expires_at = v_expires,
        failure_code = NULL,
        failure_reason = NULL,
        updated_at = now()
    WHERE id = v_order.id
    RETURNING * INTO v_order;

  RETURN jsonb_build_object(
    'ok', true,
    'already_attached', false,
    'order', jsonb_build_object(
      'merchant_order_id', v_order.merchant_order_id,
      'cf_order_id', v_order.cf_order_id,
      'payment_session_id', v_order.payment_session_id,
      'amount_paise', v_order.amount_paise,
      'currency', v_order.currency,
      'expires_at', v_order.expires_at
    )
  );
END $$;

REVOKE ALL ON FUNCTION public.attach_certificate_payment_order(text, text, text, timestamptz, text) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Service role only: mark a local intent failed after provider error
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fail_certificate_payment_order_creation(
  p_merchant_order_id text,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_order public.certificate_payment_orders;
  v_reason text := left(COALESCE(nullif(btrim(coalesce(p_reason, '')), ''), 'Cashfree order creation failed.'), 500);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'This function is restricted to the service role' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT o.* INTO v_order
    FROM public.certificate_payment_orders o
    WHERE o.merchant_order_id = p_merchant_order_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'ORDER_NOT_FOUND', 'error', 'Payment order not found.');
  END IF;

  IF v_order.status = 'creating' THEN
    UPDATE public.certificate_payment_orders
      SET status = 'failed',
          failure_code = 'ORDER_CREATION_FAILED',
          failure_reason = v_reason,
          updated_at = now()
      WHERE id = v_order.id;
    RETURN jsonb_build_object('ok', true, 'changed', true);
  END IF;

  RETURN jsonb_build_object('ok', true, 'changed', false, 'status', v_order.status);
END $$;

REVOKE ALL ON FUNCTION public.fail_certificate_payment_order_creation(text, text) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Admin helpers: coupon serialization and authorization
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.certificate_admin_coupon_json(c public.certificate_coupons)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'id', c.id,
    'code', c.code,
    'description', c.description,
    'waiver_percent', c.waiver_percent,
    'max_redemptions', c.max_redemptions,
    'redemption_count', c.redemption_count,
    'valid_from', c.valid_from,
    'expires_at', c.expires_at,
    'disabled', c.disabled,
    'disabled_at', c.disabled_at,
    'created_at', c.created_at,
    'updated_at', c.updated_at,
    'effective_status', CASE
      WHEN c.disabled THEN 'disabled'
      WHEN now() < c.valid_from THEN 'scheduled'
      WHEN c.expires_at IS NOT NULL AND now() >= c.expires_at THEN 'expired'
      WHEN c.redemption_count >= c.max_redemptions THEN 'exhausted'
      ELSE 'active'
    END
  );
$$;

REVOKE ALL ON FUNCTION public.certificate_admin_coupon_json(public.certificate_coupons) FROM PUBLIC, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Admin: create a 100% waiver coupon
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_create_certificate_coupon(
  p_code text,
  p_expires_at timestamptz,
  p_max_redemptions integer DEFAULT 1,
  p_description text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_code  text := upper(btrim(coalesce(p_code, '')));
  v_desc  text := nullif(left(btrim(coalesce(p_description, '')), 500), '');
  v_max   integer := COALESCE(p_max_redemptions, 1);
  v_now   timestamptz := now();
  v_c     public.certificate_coupons;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can manage certificate coupons' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,31}$' THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_CODE',
      'error', 'Coupon code must be 3-32 characters using letters, numbers, hyphens or underscores.');
  END IF;
  IF p_expires_at IS NOT NULL AND p_expires_at <= v_now THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_EXPIRY',
      'error', 'Coupon expiry must be a future date and time when provided.');
  END IF;
  IF v_max < 1 OR v_max > 100000 THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_MAX_REDEMPTIONS',
      'error', 'Maximum redemptions must be between 1 and 100000.');
  END IF;

  BEGIN
    INSERT INTO public.certificate_coupons (
      code, description, waiver_percent, max_redemptions, redemption_count,
      valid_from, expires_at, disabled, created_by, created_at, updated_at
    )
    VALUES (
      v_code, v_desc, 100, v_max, 0,
      v_now, p_expires_at, false, v_uid, v_now, v_now
    )
    RETURNING * INTO v_c;

    RETURN jsonb_build_object('ok', true, 'coupon', public.certificate_admin_coupon_json(v_c));
  EXCEPTION WHEN unique_violation THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'COUPON_EXISTS',
      'error', 'A coupon with this code already exists.');
  END;
END $$;

REVOKE ALL ON FUNCTION public.admin_create_certificate_coupon(text, timestamptz, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_certificate_coupon(text, timestamptz, integer, text) TO authenticated;

-- -----------------------------------------------------------------------------
-- Admin: change expiry, redemption limit or disabled state only
--   Existing redemptions are never touched. Lowering max_redemptions below the
--   current count simply blocks further use; previously waived entitlements
--   remain permanently valid.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_update_certificate_coupon(
  p_coupon_id uuid,
  p_expires_at timestamptz,
  p_max_redemptions integer,
  p_disabled boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_c   public.certificate_coupons;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can manage certificate coupons' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT c.* INTO v_c
    FROM public.certificate_coupons c
    WHERE c.id = p_coupon_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'COUPON_NOT_FOUND', 'error', 'Coupon not found.');
  END IF;

  IF p_disabled IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_DISABLED', 'error', 'Disabled state is required.');
  END IF;
  IF p_expires_at IS NOT NULL AND p_expires_at <= v_c.valid_from THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_EXPIRY',
      'error', 'Expiry must be after the coupon validity start when provided.');
  END IF;
  IF p_max_redemptions IS NULL OR p_max_redemptions < 1 OR p_max_redemptions > 100000 THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'INVALID_MAX_REDEMPTIONS',
      'error', 'Maximum redemptions must be between 1 and 100000.');
  END IF;

  UPDATE public.certificate_coupons
    SET expires_at = p_expires_at,
        max_redemptions = p_max_redemptions,
        disabled = p_disabled,
        disabled_at = CASE WHEN p_disabled THEN COALESCE(disabled_at, now()) ELSE NULL END,
        updated_at = now()
    WHERE id = v_c.id
    RETURNING * INTO v_c;

  RETURN jsonb_build_object('ok', true, 'coupon', public.certificate_admin_coupon_json(v_c));
END $$;

REVOKE ALL ON FUNCTION public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_certificate_coupon(uuid, timestamptz, integer, boolean) TO authenticated;

-- -----------------------------------------------------------------------------
-- Admin: list coupons with effective state
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_certificate_coupons()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_coupons jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can view certificate coupons' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT COALESCE(jsonb_agg(public.certificate_admin_coupon_json(c) ORDER BY c.created_at DESC), '[]'::jsonb)
    INTO v_coupons
    FROM public.certificate_coupons c;

  RETURN jsonb_build_object('ok', true, 'coupons', v_coupons);
END $$;

REVOKE ALL ON FUNCTION public.admin_list_certificate_coupons() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_certificate_coupons() TO authenticated;

-- -----------------------------------------------------------------------------
-- Admin: certificate finance overview (entitlements, orders, event ledger)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_certificate_payment_records()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_result jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can view certificate payment records' USING ERRCODE = 'insufficient_privilege';
  END IF;

  WITH latest_orders AS (
    SELECT DISTINCT ON (o.entitlement_id) o.*
      FROM public.certificate_payment_orders o
      ORDER BY o.entitlement_id, o.created_at DESC, o.id DESC
  ),
  entitlement_rows AS (
    SELECT jsonb_build_object(
      'id', e.id,
      'internship_id', e.internship_id,
      'student_id', e.student_id,
      'student_name', p.full_name,
      'student_email', p.email,
      'internship_code', i.internship_code,
      'domain_name', d.name,
      'cohort', e.cohort,
      'pricing_policy_id', e.pricing_policy_id,
      'list_amount_paise', e.list_amount_paise,
      'discount_paise', e.discount_paise,
      'amount_payable_paise', e.amount_payable_paise,
      'amount_paid_paise', e.amount_paid_paise,
      'currency', e.currency,
      'status', e.status,
      'settlement_source', e.settlement_source,
      'settled_at', e.settled_at,
      'coupon_code', e.coupon_code_snapshot,
      'coupon_redeemed_at', e.coupon_redeemed_at,
      'payment_reference', e.payment_reference,
      'created_at', e.created_at,
      'latest_order_status', lo.status,
      'latest_merchant_order_id', lo.merchant_order_id,
      'latest_cf_order_id', lo.cf_order_id,
      'latest_cf_payment_id', lo.cf_payment_id,
      'latest_order_created_at', lo.created_at,
      'has_payment_history', (lo.id IS NOT NULL)
    ) AS obj
    FROM public.certificate_entitlements e
    JOIN public.profiles p ON p.id = e.student_id
    JOIN public.internships i ON i.id = e.internship_id
    LEFT JOIN public.domains d ON d.id = i.domain_id
    LEFT JOIN latest_orders lo ON lo.entitlement_id = e.id
    ORDER BY e.created_at DESC
  ),
  order_rows AS (
    SELECT jsonb_build_object(
      'id', o.id,
      'entitlement_id', o.entitlement_id,
      'internship_id', o.internship_id,
      'student_id', o.student_id,
      'merchant_order_id', o.merchant_order_id,
      'cf_order_id', o.cf_order_id,
      'amount_paise', o.amount_paise,
      'currency', o.currency,
      'status', o.status,
      'provider_status', o.provider_status,
      'failure_code', o.failure_code,
      'failure_reason', o.failure_reason,
      'cf_payment_id', o.cf_payment_id,
      'paid_amount_paise', o.paid_amount_paise,
      'created_at', o.created_at,
      'updated_at', o.updated_at,
      'expires_at', o.expires_at,
      'paid_at', o.paid_at
    ) AS obj
    FROM (
      SELECT * FROM public.certificate_payment_orders
      ORDER BY created_at DESC, id DESC
      LIMIT 500
    ) o
  ),
  event_rows AS (
    SELECT jsonb_build_object(
      'id', ev.id,
      'event_type', ev.event_type,
      'order_id', ev.order_id,
      'merchant_order_id', ev.merchant_order_id,
      'cf_order_id', ev.cf_order_id,
      'cf_payment_id', ev.cf_payment_id,
      'payment_status', ev.payment_status,
      'amount_paise', ev.amount_paise,
      'currency', ev.currency,
      'outcome', ev.outcome,
      'detail', ev.detail,
      'received_at', ev.received_at,
      'processed_at', ev.processed_at
    ) AS obj
    FROM (
      SELECT * FROM public.certificate_payment_events
      ORDER BY received_at DESC, id DESC
      LIMIT 500
    ) ev
  ),
  summary AS (
    SELECT jsonb_build_object(
      'total_entitlements', count(*),
      'payable', count(*) FILTER (WHERE e.status = 'payable'),
      'settled', count(*) FILTER (WHERE e.status = 'settled'),
      'legacy_free', count(*) FILTER (WHERE e.settlement_source = 'legacy_free'),
      'policy_free', count(*) FILTER (WHERE e.settlement_source = 'policy_free'),
      'coupon_waived', count(*) FILTER (WHERE e.settlement_source = 'coupon'),
      'paid_cashfree', count(*) FILTER (WHERE e.settlement_source = 'cashfree_payment'),
      'collected_paise', COALESCE(sum(e.amount_paid_paise) FILTER (WHERE e.settlement_source = 'cashfree_payment'), 0),
      'open_orders', (SELECT count(*) FROM public.certificate_payment_orders WHERE status IN ('creating', 'pending')),
      'duplicate_review_orders', (SELECT count(*) FROM public.certificate_payment_orders WHERE status = 'duplicate_review')
    ) AS obj
    FROM public.certificate_entitlements e
  )
  SELECT jsonb_build_object(
    'ok', true,
    'entitlements', COALESCE((SELECT jsonb_agg(obj) FROM entitlement_rows), '[]'::jsonb),
    'orders', COALESCE((SELECT jsonb_agg(obj) FROM order_rows), '[]'::jsonb),
    'events', COALESCE((SELECT jsonb_agg(obj) FROM event_rows), '[]'::jsonb),
    'summary', COALESCE((SELECT obj FROM summary), '{}'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION public.admin_list_certificate_payment_records() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_certificate_payment_records() TO authenticated;

-- -----------------------------------------------------------------------------
-- Admin: transition-safe student removal
--   Replaces the old browser-side multi-table delete. Refuses to erase any
--   student with payment orders/events, paid entitlements or coupon
--   redemptions so financial history is always retained. For students with no
--   financial activity, removes the same student records as before in one
--   transaction.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_remove_student(p_student_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_profile public.profiles;
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    RAISE EXCEPTION 'Only admins can remove students' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_student_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'STUDENT_NOT_FOUND', 'error', 'Student not found.');
  END IF;

  SELECT p.* INTO v_profile
    FROM public.profiles p
    WHERE p.id = p_student_id
    FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'STUDENT_NOT_FOUND', 'error', 'Student not found.');
  END IF;

  IF public.has_role(p_student_id, 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'error_code', 'CANNOT_REMOVE_ADMIN',
      'error', 'Admin accounts cannot be removed from the student list.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.certificate_payment_orders o WHERE o.student_id = p_student_id)
     OR EXISTS (SELECT 1 FROM public.certificate_coupon_redemptions r WHERE r.student_id = p_student_id)
     OR EXISTS (
       SELECT 1 FROM public.certificate_entitlements e
       WHERE e.student_id = p_student_id
         AND (e.settlement_source IN ('cashfree_payment', 'coupon') OR e.amount_paid_paise > 0)
     ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'error_code', 'FINANCIAL_HISTORY_EXISTS',
      'error', 'This student has certificate payment or coupon records, which must be retained. Do not delete the account; revoke the certificate or suspend access instead.'
    );
  END IF;

  DELETE FROM public.submissions s
    WHERE s.internship_id IN (
      SELECT i.id FROM public.internships i WHERE i.student_id = p_student_id
    );

  DELETE FROM public.certificate_entitlements e WHERE e.student_id = p_student_id;
  DELETE FROM public.internships i WHERE i.student_id = p_student_id;
  DELETE FROM public.user_roles r WHERE r.user_id = p_student_id;
  DELETE FROM public.profiles p WHERE p.id = p_student_id;

  RETURN jsonb_build_object('ok', true, 'removed', true, 'student_id', p_student_id);
END $$;

REVOKE ALL ON FUNCTION public.admin_remove_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_student(uuid) TO authenticated;

-- -----------------------------------------------------------------------------
-- Service role only: append and process a verified Cashfree payment event
--   * dedupe_key makes provider retries and reconciliation retries idempotent.
--   * Only PAYMENT_SUCCESS_WEBHOOK (HMAC-verified webhook) or
--     PAYMENT_SUCCESS_RECONCILIATION (verified against Cashfree GET /orders)
--     with payment_status = 'SUCCESS' and exact matching amount/currency can
--     settle a payable entitlement, exactly once.
--   * Local order status (including expired/cancelled/failed) never blocks a
--     genuine late success; settlement depends on the entitlement state.
--   * A success after the entitlement is already settled (including after a
--     coupon waiver or another payment) is ledgered as duplicate_payment and
--     never settles twice.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_certificate_payment_event(
  p_dedupe_key text,
  p_event_type text,
  p_merchant_order_id text,
  p_cf_order_id text,
  p_cf_payment_id text,
  p_payment_status text,
  p_amount_paise integer,
  p_currency text,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id     uuid;
  v_order_id     uuid;
  v_order        public.certificate_payment_orders;
  v_ent          public.certificate_entitlements;
  v_dedupe       text := btrim(coalesce(p_dedupe_key, ''));
  v_event_type   text := nullif(btrim(coalesce(p_event_type, '')), '');
  v_merchant     text := nullif(btrim(coalesce(p_merchant_order_id, '')), '');
  v_cf_order     text := nullif(btrim(coalesce(p_cf_order_id, '')), '');
  v_cf_payment   text := nullif(btrim(coalesce(p_cf_payment_id, '')), '');
  v_pay_status   text := nullif(btrim(coalesce(p_payment_status, '')), '');
  v_currency     text := upper(nullif(btrim(coalesce(p_currency, '')), ''));
  v_payload      jsonb := COALESCE(p_payload, '{}'::jsonb);
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'This function is restricted to the service role' USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF v_dedupe = '' OR length(v_dedupe) > 300 THEN
    RAISE EXCEPTION 'A valid webhook dedupe key is required' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.certificate_payment_events (
    dedupe_key, event_type, merchant_order_id, cf_order_id, cf_payment_id,
    payment_status, amount_paise, currency, outcome, payload, received_at
  )
  VALUES (
    v_dedupe, v_event_type, v_merchant, v_cf_order, v_cf_payment,
    v_pay_status, p_amount_paise, v_currency, 'received', v_payload, now()
  )
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_event_id;

  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'duplicate_event', true, 'outcome', 'duplicate_event');
  END IF;

  -- Resolve the local order by merchant order id first, then Cashfree order id.
  -- The full order snapshot is required for the order/currency/amount checks
  -- and to locate the entitlement that must be locked next.
  IF v_merchant IS NOT NULL THEN
    SELECT o.* INTO v_order
      FROM public.certificate_payment_orders o
      WHERE o.merchant_order_id = v_merchant;
    v_order_id := v_order.id;
  END IF;

  IF v_order_id IS NULL AND v_cf_order IS NOT NULL THEN
    SELECT o.* INTO v_order
      FROM public.certificate_payment_orders o
      WHERE o.cf_order_id = v_cf_order;
    v_order_id := v_order.id;
  END IF;

  IF v_order_id IS NULL THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'unmatched',
          detail = 'No local certificate payment order matches this verified event.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'unmatched');
  END IF;

  UPDATE public.certificate_payment_events
    SET order_id = v_order_id
    WHERE id = v_event_id;

  IF v_event_type IS NULL
     OR v_event_type NOT IN ('PAYMENT_SUCCESS_WEBHOOK', 'PAYMENT_SUCCESS_RECONCILIATION')
     OR v_pay_status IS DISTINCT FROM 'SUCCESS' THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'ignored',
          detail = 'Verified event is not a successful payment and cannot settle an entitlement.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'ignored');
  END IF;

  IF v_cf_payment IS NULL THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'invalid_payment',
          detail = 'Successful event did not include a Cashfree payment id.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'invalid_payment');
  END IF;

  IF v_cf_order IS NOT NULL AND v_order.cf_order_id IS NOT NULL
     AND v_order.cf_order_id IS DISTINCT FROM v_cf_order THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'order_mismatch',
          detail = 'Cashfree order id did not match the local order snapshot.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'order_mismatch');
  END IF;

  IF v_currency IS DISTINCT FROM v_order.currency THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'currency_mismatch',
          detail = 'Payment currency did not match the local order currency.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'currency_mismatch');
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise IS DISTINCT FROM v_order.amount_paise THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'amount_mismatch',
          detail = 'Payment amount did not exactly match the local order amount in paise.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'amount_mismatch');
  END IF;

  -- Consistent lock order everywhere: entitlement first, then order rows.
  SELECT e.* INTO v_ent
    FROM public.certificate_entitlements e
    WHERE e.id = v_order.entitlement_id
    FOR UPDATE;
  IF NOT FOUND THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'conflict',
          detail = 'Matched order has no certificate entitlement.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'conflict');
  END IF;

  SELECT o.* INTO v_order
    FROM public.certificate_payment_orders o
    WHERE o.id = v_order_id
    FOR UPDATE;

  -- Already settled: never settle twice. Identical payment retry is benign;
  -- a different payment (or a payment after a coupon waiver) needs review.
  IF v_ent.status = 'settled' THEN
    IF v_ent.settlement_source = 'cashfree_payment'
       AND v_ent.payment_reference = v_cf_payment THEN
      IF v_order.status <> 'paid' THEN
        UPDATE public.certificate_payment_orders
          SET status = 'paid',
              cf_order_id = COALESCE(cf_order_id, v_cf_order),
              cf_payment_id = v_cf_payment,
              paid_amount_paise = p_amount_paise,
              provider_status = 'PAID',
              paid_at = COALESCE(paid_at, now()),
              failure_code = NULL,
              failure_reason = NULL,
              updated_at = now()
          WHERE id = v_order.id;
      END IF;
      UPDATE public.certificate_payment_events
        SET outcome = 'already_settled',
            detail = 'This same successful payment was already applied to the entitlement.',
            processed_at = now()
        WHERE id = v_event_id;
      RETURN jsonb_build_object('ok', true, 'outcome', 'already_settled');
    END IF;

    IF v_order.status NOT IN ('paid', 'duplicate_review') THEN
      UPDATE public.certificate_payment_orders
        SET status = 'duplicate_review',
            cf_order_id = COALESCE(cf_order_id, v_cf_order),
            cf_payment_id = v_cf_payment,
            paid_amount_paise = p_amount_paise,
            provider_status = 'PAID',
            paid_at = COALESCE(paid_at, now()),
            failure_code = 'DUPLICATE_PAYMENT',
            failure_reason = 'Payment received after the certificate entitlement was already settled. Manual refund review required.',
            updated_at = now()
        WHERE id = v_order.id;
    END IF;
    UPDATE public.certificate_payment_events
      SET outcome = 'duplicate_payment',
          detail = 'Successful payment received after the entitlement was already settled. Review for manual refund.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'duplicate_payment', 'review_required', true);
  END IF;

  IF v_ent.status <> 'payable'
     OR v_ent.amount_payable_paise <= 0
     OR v_ent.amount_payable_paise IS DISTINCT FROM v_order.amount_paise THEN
    UPDATE public.certificate_payment_events
      SET outcome = 'conflict',
          detail = 'Entitlement is not in a valid payable state for this order amount.',
          processed_at = now()
      WHERE id = v_event_id;
    RETURN jsonb_build_object('ok', true, 'outcome', 'conflict');
  END IF;

  -- Single authorized settlement transition for Cashfree payments.
  UPDATE public.certificate_payment_orders
    SET status = 'paid',
        cf_order_id = COALESCE(cf_order_id, v_cf_order),
        cf_payment_id = v_cf_payment,
        paid_amount_paise = p_amount_paise,
        provider_status = 'PAID',
        paid_at = now(),
        failure_code = NULL,
        failure_reason = NULL,
        updated_at = now()
    WHERE id = v_order.id;

  UPDATE public.certificate_entitlements
    SET status = 'settled',
        settlement_source = 'cashfree_payment',
        settled_at = now(),
        amount_paid_paise = p_amount_paise,
        payment_reference = v_cf_payment,
        updated_at = now()
    WHERE id = v_ent.id;

  -- Close other local open intents. A late provider success on any of them is
  -- handled above as duplicate_payment and flagged for manual review.
  UPDATE public.certificate_payment_orders
    SET status = 'cancelled',
        failure_code = 'SETTLED_BY_OTHER_ORDER',
        failure_reason = 'Another verified payment settled this entitlement first.',
        updated_at = now()
    WHERE entitlement_id = v_ent.id
      AND id <> v_order.id
      AND status IN ('creating', 'pending');

  UPDATE public.certificate_payment_events
    SET outcome = 'settled',
        detail = 'Verified Cashfree payment settled the certificate entitlement.',
        processed_at = now()
    WHERE id = v_event_id;

  RETURN jsonb_build_object('ok', true, 'outcome', 'settled');
END $$;

REVOKE ALL ON FUNCTION public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb) FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION
      public.attach_certificate_payment_order(text, text, text, timestamptz, text),
      public.fail_certificate_payment_order_creation(text, text),
      public.record_certificate_payment_event(text, text, text, text, text, text, integer, text, jsonb)
      TO service_role';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
