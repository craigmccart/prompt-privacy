-- ============================================
-- Security Migration: Row Level Security (RLS)
-- Created: 2026-02-09
-- ============================================

-- Enable RLS on models table
ALTER TABLE models ENABLE ROW LEVEL SECURITY;

-- Enable RLS on scrape_targets table
ALTER TABLE scrape_targets ENABLE ROW LEVEL SECURITY;

-- ============================================
-- MODELS TABLE POLICIES
-- ============================================

-- Allow anyone to READ models (public data - this is the whole point of the app)
CREATE POLICY "Public read access for models"
ON models FOR SELECT
USING (true);

-- Only allow INSERT/UPDATE/DELETE via service_role (used by Edge Functions)
-- Note: Edge Functions use the service_role key which bypasses RLS,
-- but this policy ensures anon key users cannot write directly
CREATE POLICY "Service role write access for models"
ON models FOR INSERT
TO authenticated, anon
WITH CHECK (false);

CREATE POLICY "Service role update access for models"
ON models FOR UPDATE
TO authenticated, anon
USING (false)
WITH CHECK (false);

CREATE POLICY "Service role delete access for models"
ON models FOR DELETE
TO authenticated, anon
USING (false);

-- ============================================
-- SCRAPE_TARGETS TABLE POLICIES
-- ============================================

-- Allow public read access to scrape_targets (non-sensitive metadata)
CREATE POLICY "Public read access for scrape_targets"
ON scrape_targets FOR SELECT
USING (true);

-- Block all writes from anon/authenticated users
CREATE POLICY "Block writes to scrape_targets"
ON scrape_targets FOR INSERT
TO authenticated, anon
WITH CHECK (false);

CREATE POLICY "Block updates to scrape_targets"
ON scrape_targets FOR UPDATE
TO authenticated, anon
USING (false)
WITH CHECK (false);

CREATE POLICY "Block deletes from scrape_targets"
ON scrape_targets FOR DELETE
TO authenticated, anon
USING (false);

-- ============================================
-- COMMENTS
-- ============================================
COMMENT ON POLICY "Public read access for models" ON models IS 
'Allows anyone to read model privacy data - this is public information';

COMMENT ON POLICY "Service role write access for models" ON models IS 
'Blocks direct writes from anon/auth users. Edge Functions use service_role which bypasses RLS.';
