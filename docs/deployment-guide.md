# Deployment Guide

This guide covers deploying PromptPrivacy components to their respective environments.

**Last Updated:** December 3rd, 2026

---

## Quick Reference

| Component | Command | Status |
|-----------|---------|--------|
| Python scanner | Runs from `.github/workflows/privacy-scan.yml` (weekly cron or manual run) | ✅ Live |
| Frontend | `npm run build`, deployed on Vercel | ✅ Live |
| Database Migrations | Run SQL in Supabase Dashboard | ✅ Applied |
| Edge Function | None: removed in May 2026 | 🏛️ Retired |

---

## 1. Edge Function (retired)

The `update-models` Edge Function was the write path for the old n8n pipeline. The Python scanner replaced it and writes to Supabase directly with the secret key. The function's source was removed from the repo in May 2026, so `npx supabase functions deploy update-models` no longer works.

The scanner has no deploy step. It runs on GitHub Actions from `.github/workflows/privacy-scan.yml` every Sunday at 00:00 UTC, or by hand from the Actions tab. It needs three repository secrets: `SUPABASE_URL`, `SUPABASE_KEY` (the secret key) and `ANTHROPIC_API_KEY`.

---

## 2. Database Migrations

### Applying Migrations

Migrations should be run in the Supabase SQL Editor:

1. Go to https://supabase.com/dashboard
2. Select your project (PromptPrivacy)
3. Navigate to **SQL Editor**
4. Copy and paste migration content
5. Click **Run**

### Current Migrations

| File | Purpose | Status |
|------|---------|--------|
| `20260203234621_init_schema.sql` | Create `models` and `scrape_targets` tables | ✅ Applied |
| `20260209153000_security_policies.sql` | Enable RLS and create policies | ✅ Applied |

These are the first two. Later migrations are in `supabase/migrations/`.

### Security Migration (RLS)

```sql
-- Enable RLS
ALTER TABLE models ENABLE ROW LEVEL SECURITY;
ALTER TABLE scrape_targets ENABLE ROW LEVEL SECURITY;

-- Allow public read
CREATE POLICY "Public read access for models"
ON models FOR SELECT USING (true);

-- Block public writes
CREATE POLICY "Service role write access for models"
ON models FOR INSERT TO authenticated, anon WITH CHECK (false);

-- (Additional policies in full migration file)
```

---

## 3. Frontend Deployment

### Build for Production

```bash
# Install dependencies
npm install

# Build production bundle
npm run build

# Preview locally (optional)
npm run preview
```

### Deploy to Vercel

```bash
# Install Vercel CLI
npm install -g vercel

# Deploy
vercel

# Set environment variables in Vercel dashboard:
# - VITE_SUPABASE_URL
# - VITE_SUPABASE_PUBLISHABLE_KEY
# - ANTHROPIC_API_KEY (server-side only, never VITE_; used by /api/recommendations)
# - CHECKER_MODEL (optional; default claude-haiku-5-5; Fable and Mythos models are refused)
```

### Netlify

Not supported. The live site runs on Vercel. `api/` holds Vercel serverless functions (`/api/recommendations` for the Compliance Checker, and `/api/changes-rss`), and `vercel.json` sets the security headers. A Netlify deploy of `dist/` would serve neither.

---

## 4. Environment Variables Summary

### Frontend (.env)

```env
VITE_SUPABASE_URL=https://<YOUR_PROJECT_REF>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<YOUR_PUBLISHABLE_KEY>
# No model key here: ANTHROPIC_API_KEY is a server-side Vercel variable, never VITE_
```

### Scanner (GitHub Actions secrets)

| Secret | Purpose |
|--------|---------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_KEY` | Supabase secret key, for writes |
| `ANTHROPIC_API_KEY` | Claude API key for policy scoring |

## 5. Verification Checklist

After deployment, verify each component:

### Compliance Checker endpoint (`/api/recommendations`)
- [ ] Returns 403 when the request's Origin or Referer is not the site
- [ ] Returns 503 when `ANTHROPIC_API_KEY` is not set, and the Checker shows its static recommendations
- There is no per-IP rate limit. The Origin check and the spend limit on the endpoint's Claude Console workspace are the only controls.

### Database
- [ ] RLS is enabled (`SELECT relrowsecurity FROM pg_class WHERE relname = 'models'`)
- [ ] Publishable (anon) key can SELECT from models
- [ ] Publishable (anon) key cannot INSERT/UPDATE/DELETE

### Frontend
- [ ] Loads model directory
- [ ] Displays data from Supabase
- [ ] Compliance Checker works

---

## 6. Troubleshooting

### Weekly Scan Failed

The workflow opens or updates a GitHub issue when a scan fails. Its logs are uploaded as an artifact on the run, kept for 14 days.

### Database Connection Issues

```bash
# Check if RLS is blocking
# Try query with service role key in Supabase Dashboard
```
