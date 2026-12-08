-- Create the models table (Consolidated Schema)
CREATE TABLE IF NOT EXISTS models (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    provider TEXT,
    description TEXT,
    privacy_score INTEGER CHECK (privacy_score >= 0 AND privacy_score <= 100),
    
    -- Technical privacy fields
    data_retention TEXT,
    training_policy TEXT,
    encryption TEXT,
    user_control TEXT,
    source_url TEXT,
    
    -- User-friendly explanation fields
    what_happens_to_your_data TEXT,
    can_you_opt_out TEXT,
    opt_out_url TEXT,
    is_it_safe_for_work TEXT,
    uploads_handling TEXT,
    
    -- Metadata
    type TEXT DEFAULT 'consumer',
    logo_url TEXT,
    last_verified TEXT,
    last_updated TIMESTAMPTZ DEFAULT NOW()
);

-- Indices
CREATE INDEX IF NOT EXISTS idx_models_name ON models(name);
CREATE INDEX IF NOT EXISTS idx_models_provider ON models(provider);

-- Comments
COMMENT ON TABLE models IS 'AI models with privacy and data handling information';
COMMENT ON COLUMN models.last_updated IS 'Timestamp of last automated update';
COMMENT ON COLUMN models.last_verified IS 'Human-readable date when privacy policy was last verified';

-- Scrape Targets Table (if needed explicitly, though we can skip if handled elsewhere)
CREATE TABLE IF NOT EXISTS scrape_targets (
    id SERIAL PRIMARY KEY,
    model_name TEXT REFERENCES models(name) ON DELETE CASCADE,
    url TEXT NOT NULL,
    last_scraped TIMESTAMPTZ,
    UNIQUE(model_name)
);
