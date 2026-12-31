-- =============================================================================
-- ROLLBACK: 20261231090000_manual_upi_certificate_payments.sql
-- =============================================================================
-- Owner approval is required. This rollback is intentionally fail-safe: it
-- refuses to remove payment evidence or a manually settled financial record.
-- Export/archive financial records through an approved process first, then
-- rerun only if an empty rollback is truly intended.
-- =============================================================================

DO $$
BEGIN
  IF to_regclass('public.manual_upi_payments') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.manual_upi_payments) THEN
    RAISE EXCEPTION
      'Refusing rollback: manual_upi_payments contains recorded submissions. Archive/export financial records before rollback.';
  END IF;

  IF to_regclass('public.manual_upi_payment_audit') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.manual_upi_payment_audit) THEN
    RAISE EXCEPTION
      'Refusing rollback: manual_upi_payment_audit contains audit history. Archive/export audit records before rollback.';
  END IF;

  IF to_regclass('public.certificate_entitlements') IS NOT NULL
     AND EXISTS (
       SELECT 1
       FROM public.certificate_entitlements
       WHERE settlement_source = 'manual_upi_payment'
     ) THEN
    RAISE EXCEPTION
      'Refusing rollback: manually paid certificate entitlements exist. Do not remove settlement support until those records are handled.';
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.admin_get_manual_upi_payment_evidence(uuid);
DROP FUNCTION IF EXISTS public.admin_review_manual_upi_payment(uuid, text, text, boolean);
DROP FUNCTION IF EXISTS public.admin_review_manual_upi_payment(uuid, text, text);
DROP FUNCTION IF EXISTS public.admin_list_manual_upi_payments();
DROP FUNCTION IF EXISTS public.admin_set_manual_upi_qr(text, text);
DROP FUNCTION IF EXISTS public.submit_manual_upi_payment(uuid, text, text, text);
DROP FUNCTION IF EXISTS public.get_my_manual_upi_payment_state(uuid);

DROP TABLE IF EXISTS public.manual_upi_payment_audit;
DROP TABLE IF EXISTS public.manual_upi_payments;
DROP TABLE IF EXISTS public.manual_upi_payment_settings;

DROP FUNCTION IF EXISTS public.manual_upi_payment_guard();
DROP FUNCTION IF EXISTS public.manual_upi_payment_audit_immutable();
DROP FUNCTION IF EXISTS public.manual_upi_payment_settings_touch();

-- Restore the pre-manual-UPI entitlement constraints (the original schema had
-- both the unnamed inline settlement_source CHECK and the state CHECK).
ALTER TABLE public.certificate_entitlements
  DROP CONSTRAINT IF EXISTS certificate_entitlements_state_check;

ALTER TABLE public.certificate_entitlements
  DROP CONSTRAINT IF EXISTS certificate_entitlements_settlement_source_check;

ALTER TABLE public.certificate_entitlements
  ADD CONSTRAINT certificate_entitlements_settlement_source_check CHECK (
    settlement_source IN ('legacy_free', 'policy_free', 'coupon', 'cashfree_payment')
  );

ALTER TABLE public.certificate_entitlements
  ADD CONSTRAINT certificate_entitlements_state_check CHECK (
    (
      status = 'payable'
      AND settlement_source IS NULL
      AND settled_at IS NULL
      AND amount_paid_paise = 0
      AND amount_payable_paise > 0
      AND discount_paise = 0
      AND coupon_id IS NULL
      AND coupon_code_snapshot IS NULL
      AND coupon_redeemed_at IS NULL
      AND payment_reference IS NULL
    )
    OR
    (
      status = 'settled'
      AND settlement_source IS NOT NULL
      AND settled_at IS NOT NULL
      AND (
        (
          settlement_source IN ('legacy_free', 'policy_free')
          AND list_amount_paise = 0
          AND discount_paise = 0
          AND amount_payable_paise = 0
          AND amount_paid_paise = 0
          AND coupon_id IS NULL
          AND coupon_code_snapshot IS NULL
          AND coupon_redeemed_at IS NULL
          AND payment_reference IS NULL
        )
        OR
        (
          settlement_source = 'coupon'
          AND list_amount_paise > 0
          AND discount_paise = list_amount_paise
          AND amount_payable_paise = 0
          AND amount_paid_paise = 0
          AND coupon_id IS NOT NULL
          AND coupon_code_snapshot IS NOT NULL
          AND coupon_redeemed_at IS NOT NULL
          AND payment_reference IS NULL
        )
        OR
        (
          settlement_source = 'cashfree_payment'
          AND list_amount_paise > 0
          AND discount_paise = 0
          AND amount_payable_paise = list_amount_paise
          AND amount_paid_paise = amount_payable_paise
          AND coupon_id IS NULL
          AND coupon_code_snapshot IS NULL
          AND coupon_redeemed_at IS NULL
          AND payment_reference IS NOT NULL
        )
      )
    )
  );

-- Remove empty private buckets only. Any remaining object is preserved.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL
     AND to_regclass('storage.objects') IS NOT NULL THEN
    DELETE FROM storage.buckets b
     WHERE b.id IN ('manual-upi-qr', 'manual-upi-evidence')
       AND NOT EXISTS (
         SELECT 1 FROM storage.objects o WHERE o.bucket_id = b.id
       );
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
