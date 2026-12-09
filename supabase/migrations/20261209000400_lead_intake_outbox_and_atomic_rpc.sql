-- PDB Phase 1: idempotent website lead intake and email outbox.
-- Apply only in a reviewed non-production Supabase project.

-- 1. Add idempotency and safe referrer fields.
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS submission_id uuid,
  ADD COLUMN IF NOT EXISTS referrer_url text;

CREATE UNIQUE INDEX IF NOT EXISTS leads_submission_id_unique
  ON public.leads (submission_id)
  WHERE submission_id IS NOT NULL;

ALTER TABLE public.leads
  ADD CONSTRAINT leads_referrer_url_length
  CHECK (referrer_url IS NULL OR char_length(referrer_url) <= 2048);

-- 2. Email outbox. No email is sent by this migration.
CREATE TABLE IF NOT EXISTS public.email_outbox (
  id uuid PRIMARY KEY DEFAULT extensions.gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('lead_received')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'sent', 'failed')),
  payload jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_column_size(payload) <= 16384),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text CHECK (last_error IS NULL OR char_length(last_error) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CONSTRAINT email_outbox_lead_event_unique UNIQUE (lead_id, event_type)
);

CREATE INDEX IF NOT EXISTS email_outbox_pending_idx
  ON public.email_outbox (next_attempt_at, created_at)
  WHERE status = 'pending';

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.email_outbox FROM public, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.email_outbox TO service_role;

COMMENT ON TABLE public.email_outbox IS
  'Transactional email queue. Phase 1 creates queue records only; no email dispatcher is enabled.';

-- 3. Atomic website lead capture.
-- The function inserts the lead and outbox row in one transaction.
-- Repeated submission_id returns the existing lead without a second outbox row.

CREATE OR REPLACE FUNCTION public.capture_website_lead(p_lead jsonb)
RETURNS TABLE (id uuid, duplicate boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_submission_id uuid;
  v_lead_id uuid;
  v_inserted_id uuid;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RAISE EXCEPTION 'not authorized';
  END IF;

  IF p_lead IS NULL OR jsonb_typeof(p_lead) <> 'object' THEN
    RAISE EXCEPTION 'invalid lead payload';
  END IF;

  BEGIN
    v_submission_id := (p_lead ->> 'submission_id')::uuid;
  EXCEPTION WHEN OTHERS THEN
    RAISE EXCEPTION 'invalid submission_id';
  END;

  IF v_submission_id IS NULL THEN
    RAISE EXCEPTION 'submission_id is required';
  END IF;

  -- Fast path for an already accepted submission.
  SELECT l.id
    INTO v_lead_id
    FROM public.leads AS l
   WHERE l.submission_id = v_submission_id;

  IF v_lead_id IS NOT NULL THEN
    RETURN QUERY SELECT v_lead_id, true;
    RETURN;
  END IF;

  -- Always record public endpoint submissions as website leads.
  INSERT INTO public.leads (
    full_name,
    email,
    phone,
    project_requirements,
    source,
    campaign_source,
    campaign_name,
    campaign_id,
    landing_page,
    referrer_url,
    utm_source,
    utm_medium,
    utm_campaign,
    utm_content,
    utm_term,
    submission_id,
    consent_to_contact,
    consent_recorded_at,
    consent_text_version
  )
  VALUES (
    p_lead ->> 'full_name',
    NULLIF(p_lead ->> 'email', ''),
    NULLIF(p_lead ->> 'phone', ''),
    NULLIF(p_lead ->> 'project_requirements', ''),
    'website'::public.lead_source,
    NULLIF(p_lead ->> 'campaign_source', ''),
    NULLIF(p_lead ->> 'campaign_name', ''),
    NULLIF(p_lead ->> 'campaign_id', ''),
    NULLIF(p_lead ->> 'landing_page', ''),
    NULLIF(p_lead ->> 'referrer_url', ''),
    NULLIF(p_lead ->> 'utm_source', ''),
    NULLIF(p_lead ->> 'utm_medium', ''),
    NULLIF(p_lead ->> 'utm_campaign', ''),
    NULLIF(p_lead ->> 'utm_content', ''),
    NULLIF(p_lead ->> 'utm_term', ''),
    v_submission_id,
    COALESCE((p_lead ->> 'consent_to_contact')::boolean, false),
    NULLIF(p_lead ->> 'consent_recorded_at', '')::timestamptz,
    NULLIF(p_lead ->> 'consent_text_version', '')
  )
  ON CONFLICT (submission_id)
    WHERE submission_id IS NOT NULL
  DO NOTHING
  RETURNING leads.id INTO v_inserted_id;

  -- Another concurrent request may have inserted the same submission.
  IF v_inserted_id IS NULL THEN
    SELECT l.id
      INTO v_lead_id
      FROM public.leads AS l
     WHERE l.submission_id = v_submission_id;

    IF v_lead_id IS NULL THEN
      RAISE EXCEPTION 'could not resolve duplicate submission';
    END IF;

    RETURN QUERY SELECT v_lead_id, true;
    RETURN;
  END IF;

  -- Queue record is committed or rolled back with the lead.
  INSERT INTO public.email_outbox (
    lead_id,
    event_type,
    payload
  )
  VALUES (
    v_inserted_id,
    'lead_received',
    jsonb_build_object('lead_id', v_inserted_id)
  )
  ON CONFLICT (lead_id, event_type) DO NOTHING;

  RETURN QUERY SELECT v_inserted_id, false;
END;
$$;

REVOKE ALL ON FUNCTION public.capture_website_lead(jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.capture_website_lead(jsonb)
  TO service_role;

COMMENT ON FUNCTION public.capture_website_lead(jsonb) IS
  'Service-role-only atomic website lead capture with submission idempotency and transactional email outbox enqueueing. Does not send email.';
