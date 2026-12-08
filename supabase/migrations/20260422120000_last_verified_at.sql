-- Add ISO timestamp column for last verification date.
-- Replaces the free-text last_verified field for reliable date comparisons.

ALTER TABLE models ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ;

-- Best-effort backfill from the text field (format: "Month DD, YYYY", e.g. "April 27, 2026").
-- Rows where the text cannot be parsed are left as NULL; the scanner will populate them on next run.
UPDATE models
SET last_verified_at = to_timestamp(last_verified, 'Month DD, YYYY')
WHERE last_verified IS NOT NULL
  AND last_verified_at IS NULL;
