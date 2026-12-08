# PromptPrivacy: Technical Documentation & Architecture

**Last Updated:** December 3rd, 2026

## 1. System Overview

PromptPrivacy is an automated system designed to monitor AI service providers' privacy policies. The system is a **hardened Python microservice**, orchestrated by **GitHub Actions**, with strict **Pydantic** data validation and pinned dependencies.

### Key Features
- **70+ AI models** tracked with automated weekly updates
- **Privacy scores** calculated from policy analysis (0-100)
- **Compliance Checker** with AI-powered recommendations
- **Automated CI/CD** via GitHub Actions (scheduled + on-demand)

---

## 2. Architecture Diagram

### Python Microservice Architecture

```mermaid
graph TD
    subgraph "CI/CD (GitHub Actions)"
        A[Cron: Sunday 00:00 UTC] --> B[Spin up Runner]
        B --> C[Install Python + Deps]
    end

    subgraph "Python Microservice"
        C --> D[Fetch Targets from Supabase]
        D --> E[httpx + BeautifulSoup Scraper]
        E --> F[Claude AI Analysis]
        F --> G{Pydantic Validation}
        G -->|Pass| V{Verification Gates}
        G -->|Fail| I[Log Error & Skip]
        V -->|Pass| H[Supabase Upsert]
        V -->|Fail| U[Keep Previous Score, Mark Unverified]
    end

    subgraph "Backend (Supabase)"
        H -->|service_role key| J[(PostgreSQL)]
        J --> K[RLS Policies]
    end

    subgraph "Frontend (Vite + React)"
        L[User Browser] -->|publishable key| J
        L --> M[Model Directory]
        L --> N[Compliance Checker]
    end
```

---

## 3. Key Components

### 3.1. Orchestration Layer (Python Microservice)

| Component | Technology | Purpose |
|-----------|------------|---------|
| **Runtime** | Python 3.11 | Core language |
| **Entry Point** | `backend/main.py` | Orchestration logic |
| **Data Validation** | Pydantic (`backend/schemas.py`) | AI output firewall |
| **Scheduling** | GitHub Actions (cron) | Weekly, Sunday 00:00 UTC |
| **Scraping** | httpx + BeautifulSoup + html2text | Privacy policy extraction (self-hosted) |
| **AI Analysis** | Claude Opus 5.5 (anthropic SDK) | Policy evaluation |
| **Database** | Supabase Python SDK | Direct upsert (no Edge Function middleman) |
| **Retry Logic** | Tenacity | Exponential backoff, 3 attempts (waits 2s, then 4s) |
| **Logging** | Loguru | Structured JSON logs for audit trail |


### 3.2. Pydantic Data Firewall (`schemas.py`)

The Pydantic models act as a security boundary between the AI and the database:

```
  Claude AI Output (untrusted)
         │
         ▼
  ┌──────────────────────────┐
  │  PrivacyPolicy Model     │
  │  ├── privacy_score: int  │ ← Clamped 0-100, handles "75/100", "7.5"
  │  ├── data_retention: str │ ← Sanitised, max 2000 chars
  │  ├── opt_out_url: str    │ ← Only http(s):// allowed (XSS prevention)
  │  └── ... (14 fields)     │
  └──────────────────────────┘
         │
         ▼ (Only if ALL fields pass AND verification.py passes)
  ┌──────────────────────────┐
  │  Supabase Database       │
  │  (Clean, validated data) │
  └──────────────────────────┘
```

**What it catches:**
- The model returns `privacy_score: "banana"` → Defaults to `50`
- The model returns `opt_out_url: "javascript:alert(1)"` → Sanitised to `""`
- The model returns `None` for a text field → Defaults to `"Not specified"`
- The model returns a score of `7` (1-10 scale) → Normalised to `70` (0-100 scale)

### 3.3. Database (Supabase / PostgreSQL)

| Table | Records | Purpose |
|-------|---------|---------:|
| `models` | 70+ | AI model privacy data |
| `scrape_targets` | 70+ | URLs for automated scraping |

**Row Level Security (RLS):**
- Public users can `SELECT` (read) data via publishable key
- Only `service_role` (backend microservice) can `INSERT`/`UPDATE`/`DELETE`

### 3.4. Frontend (Vite + React)

| Page | Description |
|------|-------------|
| `/directory` | Searchable wiki of AI model privacy policies |
| `/compliance-checker` | Interactive compliance assessment tool |
| `/guides` | Knowledge base articles |

**Technologies:** React 18, TypeScript, Tailwind CSS, React Router

---

## 4. Security Implementation

### 4.1. V2 Security Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                    GitHub Actions Runner                       │
│  ┌────────────────────────────────────────────────────────┐   │
│  │  Python Microservice                                    │   │
│  │  ├── Secrets injected as env vars (never in code)      │   │
│  │  ├── Pydantic validates ALL model output               │   │
│  │  ├── SSRF protection (URL scheme validation)           │   │
│  │  ├── Rate limiting (5s delay between targets)          │   │
│  │  └── Retry with exponential backoff (3 attempts)       │   │
│  └────────────────────────────────────────────────────────┘   │
│         │                                                      │
│         ▼                                                      │
│  ┌────────────────────────────────────────────────────────┐   │
│  │  Supabase (Direct Connection)                          │   │
│  │  ├── service_role key (bypasses RLS for writes)        │   │
│  │  ├── Upsert on conflict (idempotent)                   │   │
│  │  └── RLS enforces read-only for frontend               │   │
│  └────────────────────────────────────────────────────────┘   │
└──────────────────────────────────────────────────────────────┘
```

### 4.2. Secrets Management

| Secret | Location | Security |
|--------|----------|----------|
| `SUPABASE_URL` | GitHub Encrypted Secrets | ✅ Encrypted at rest (libsodium) |
| `SUPABASE_KEY` | GitHub Encrypted Secrets | ✅ Masked in logs |
| `ANTHROPIC_API_KEY` | GitHub Encrypted Secrets | ✅ Never exposed in PRs |
| ~~`FIRECRAWL_API_KEY`~~ | Removed 2026-04-29 | No longer required — scraping is self-hosted |

**How GitHub Secrets Work:**
1. You add a secret in **Settings → Secrets and variables → Actions**.
2. GitHub encrypts it using **libsodium** (public-key cryptography).
3. The encrypted value is stored in GitHub's database — even GitHub staff cannot read it.
4. When a workflow runs, the secret is decrypted **only** inside the ephemeral runner VM.
5. After the workflow finishes, the VM is destroyed — the secret is gone.
6. If anyone tries to `echo $SECRET` in a workflow, GitHub replaces the value with `***`.

### 4.3. Dependency Security

- `backend/requirements.txt` pins every version, including patched versions of some transitive dependencies.
- CI installs that exact file on every push, so a file that cannot be resolved fails the build.
- Open critical and high Dependabot alerts get a tracking issue from `pr-security-triage.yml`.

### 4.4. Frontend Security

- Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` exposed client-side
- No service role keys in frontend code
- All write operations go through the backend microservice

---

## 5. Data Flow

### V2: Weekly Update Cycle (Current)

1. **Trigger**: GitHub Actions cron fires at 00:00 UTC every Sunday (cron `0 0 * * 0`)
2. **Environment**: Fresh Ubuntu runner spins up, secrets injected
3. **Install**: Python + pinned dependencies installed (cached)
4. **Fetch**: `main.py` queries `scrape_targets` for 70+ models
5. **Loop**: For each target (with 5s rate-limiting delay):
   - **Scrape**: httpx + BeautifulSoup fetches the privacy policy and converts to Markdown
   - **Analyse**: Claude Opus 5.5 evaluates privacy practices and must quote the policy for each score
   - **Validate**: Pydantic enforces data types and sanitisation
   - **Verify**: `backend/verification.py` checks every quote against the scraped text; unevidenced scores never publish
   - **Upsert**: Clean data written to `models` table
6. **Report**: Loguru prints success/skip/fail summary
7. **Artifacts**: Logs uploaded to GitHub Actions for 14-day retention
8. **Cleanup**: Runner VM is destroyed (stateless)

### Compliance Checker Flow

1. **User**: Completes assessment questionnaire
2. **Calculate**: Client-side score computation
3. **Generate**: API call to Claude (claude-haiku-5-5) for recommendations, through /api/recommendations
4. **Fallback**: Static recommendations if API unavailable
5. **Export**: PDF report generation (jsPDF)

---

## 6. File Structure

```
PromptPrivacy/
├── .github/
│   └── workflows/
│       ├── privacy-scan.yml          # Weekly privacy policy scraper (Sunday 00:00 UTC)
│       ├── pr-security-triage.yml    # AI PR review (Claude Sonnet 5.5) and Dependabot alert issues
│       └── evals.yml                 # Monthly evals: agreement with an AI-drafted answer sheet (Claude Haiku 5.5 judge)
├── backend/                           # V2: Hardened Python microservice
│   ├── main.py                       # Orchestration logic (entry point)
│   ├── schemas.py                    # Pydantic data validation models
│   ├── requirements.txt              # Pinned dependencies
│   ├── .env.example                  # Environment variable template
│   └── logs/                         # Structured JSON logs (gitignored)
├── src/                               # React frontend
│   ├── components/                   # UI components
│   ├── lib/
│   │   ├── supabaseClient.ts        # Database client
│   │   └── recommendationsService.ts # AI recommendations
│   └── pages/
│       ├── ModelDirectory.tsx        # Model wiki
│       └── ComplianceChecker.tsx     # Assessment tool
├── supabase/
│   └── migrations/
│       ├── 20260203234621_init_schema.sql
│       └── 20260209153000_security_policies.sql
└── docs/
    └── current_architecture.md       # This file
```

---

## 7. Deployment Status

| Component | Status | Platform | Notes |
|-----------|--------|----------|-------|
| Frontend | ✅ Live | Vercel | `npm run dev` → `localhost:5173` for local work |
| Python Microservice | ✅ Operational | GitHub Actions | Cron: Sunday 00:00 UTC |
| Database | ✅ Online | Supabase Cloud | 70+ models populated |
| Edge Function | 🏛️ Archived | Supabase Cloud | Replaced by direct SDK upsert; source removed from the repo in May 2026 |

---

## 8. Migration Timeline

| Date | Milestone |
|------|-----------|
| Feb 3, 2026 | Initial database schema created |
| Feb 9, 2026 | Webhook endpoint completed and documented |
| Feb 9, 2026 | Security policies (RLS) applied to database |
| Feb 10, 2026 | V2 Python microservice built |
| Feb 10, 2026 | Dry run: 65/67 models validated successfully (97%) |
| Feb 10, 2026 | Live run: 65 models upserted to production database |
| Feb 10, 2026 | GitHub Actions workflow created (Sunday midnight cron) |
