-- ===========================================
-- GSJ Website Database Schema for Supabase
-- Run this in Supabase SQL Editor
-- ===========================================

-- 1. Contact Form Submissions (contact.html)
CREATE TABLE IF NOT EXISTS contact_submissions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 2. Mentor Applications (mentors.html)
CREATE TABLE IF NOT EXISTS mentor_applications (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT NOT NULL,
    project_title TEXT,
    project_overview TEXT,
    research_field TEXT,
    availability TEXT,
    mode_of_engagement TEXT,
    prior_experience TEXT,
    student_responsibilities TEXT,
    ideal_student_profile TEXT,
    skills_learning_outcomes TEXT,
    weekly_time_commitment TEXT,
    additional_info TEXT,
    how_heard TEXT,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- 3. Question Submissions (questions.html)
CREATE TABLE IF NOT EXISTS question_submissions (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    question TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT now()
);

-- ===========================================
-- Row Level Security (RLS)
-- ===========================================

-- Enable RLS on all tables
ALTER TABLE contact_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE mentor_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE question_submissions ENABLE ROW LEVEL SECURITY;

-- Allow anonymous INSERT (so the website can submit forms)
CREATE POLICY "Allow anonymous insert" ON contact_submissions
    FOR INSERT TO anon WITH CHECK (true);

CREATE POLICY "Allow anonymous insert" ON mentor_applications
    FOR INSERT TO anon WITH CHECK (true);

CREATE POLICY "Allow anonymous insert" ON question_submissions
    FOR INSERT TO anon WITH CHECK (true);

-- Allow authenticated users (admin) to read all data
CREATE POLICY "Allow authenticated read" ON contact_submissions
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "Allow authenticated read" ON mentor_applications
    FOR SELECT TO authenticated USING (true);

CREATE POLICY "Allow authenticated read" ON question_submissions
    FOR SELECT TO authenticated USING (true);

-- ===========================================
-- Lead export for the Google Sheet sync (google_apps_script.js)
-- Applied 2026-11-30. Read-only; gated by a secret whose SHA-256 hash is kept
-- in private.lead_export_keys (the secret itself lives only in the Apps Script
-- project's Script properties). To rotate: insert a new hash, update the
-- script property, delete the old row.
-- ===========================================
CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM public, anon, authenticated;
CREATE TABLE IF NOT EXISTS private.lead_export_keys (
    key_hash TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
REVOKE ALL ON private.lead_export_keys FROM public, anon, authenticated;
-- INSERT INTO private.lead_export_keys (key_hash, label)
--   VALUES (encode(extensions.digest('<secret>', 'sha256'), 'hex'), 'google-sheet-sync');

CREATE OR REPLACE FUNCTION public.export_leads(p_secret TEXT, p_since TIMESTAMPTZ DEFAULT '1970-01-01')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' STABLE AS $$
BEGIN
  IF p_secret IS NULL OR NOT EXISTS (
    SELECT 1 FROM private.lead_export_keys
    WHERE key_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) THEN
    RAISE EXCEPTION 'not allowed' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'server_time', now(),
    'contact', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at) FROM (
      SELECT * FROM public.contact_submissions WHERE created_at > p_since ORDER BY created_at LIMIT 500) c), '[]'::jsonb),
    'question', coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at) FROM (
      SELECT * FROM public.question_submissions WHERE created_at > p_since ORDER BY created_at LIMIT 500) q), '[]'::jsonb),
    'mentor', coalesce((SELECT jsonb_agg(to_jsonb(m) ORDER BY m.created_at) FROM (
      SELECT * FROM public.mentor_applications WHERE created_at > p_since ORDER BY created_at LIMIT 500) m), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.export_leads(TEXT, TIMESTAMPTZ) FROM public, authenticated;
GRANT EXECUTE ON FUNCTION public.export_leads(TEXT, TIMESTAMPTZ) TO anon;
