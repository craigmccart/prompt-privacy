# PromptPrivacy

> **Know what happens to your data before you hit send.**

PromptPrivacy is a **free-to-use AI transparency platform** that automatically monitors 100+ AI services' privacy policies and presents the information in a clear, user-friendly format.

![License](https://img.shields.io/badge/license-proprietary-red.svg)
![Status](https://img.shields.io/badge/status-community%20beta-green.svg)
![Models](https://img.shields.io/badge/models-100%2B-brightgreen.svg)

---

## About this repository

- This is a read-only copy of the code behind the site. A new copy is published at each release.
- Day-to-day work happens in a private repository, so there is no commit history here.
- Internal planning notes, AI-agent tooling, a few retired files and the licensed font files are left out of this copy.
- The heading font, Cabinet Grotesk, is not included. To build with the same look, download it from Fontshare and place it in `public/fonts/`.
- The code is public to read. All rights are reserved. See [LICENSE](LICENSE).
- Bug reports and ideas are welcome as [issues](https://github.com/craigmccart/prompt-privacy/issues).
- Security reports go through [SECURITY.md](SECURITY.md), not public issues.

---

## 🎯 Who Is This For?

- **Privacy-conscious users** who want to understand what happens to their prompts and data
- **Enterprise teams** evaluating AI tools for sensitive workflows
- **Developers** building privacy-aware applications
- **Researchers** tracking AI industry privacy practices over time

---

## 🔍 The Problem

Every AI chatbot has different policies about:
- Whether your prompts are used to train their models
- How long your data is retained
- Whether you can opt out of data collection
- What happens to files you upload

Reading through dozens of privacy policies is time-consuming and confusing. **PromptPrivacy does this for you automatically.**

---

## ✨ Features

| Feature | Description |
|---------|-------------|
| **Privacy Scores** | Each AI model gets a 0-100 score based on its privacy practices |
| **Plain English Summaries** | Complex policies translated into clear, actionable insights |
| **Automated Updates** | Weekly scans ensure you always have the latest information |
| **Opt-Out Guidance** | Direct links and instructions for opting out where available |
| **Comparison View** | Side-by-side comparison of different AI services |

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                PYTHON MICROSERVICE                          │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐   │
│  │  Pydantic    │ ←  │  httpx + bs4 │ ←  │  Cron/Sched  │   │
│  │  Validation  │    │  (Scraper)   │    │  Trigger     │   │
│  └──────┬───────┘    └──────────────┘    └──────────────┘   │
│         │                   ↑                   │           │
│         ▼                   └───────────────────┘           │
│  ┌──────────────┐    ┌──────────────────────────────────┐   │
│  │  Claude AI   │ →  │  Supabase PostgreSQL             │   │
│  │  Analyzer    │    │  (Idempotent Upsert)             │   │
│  └──────────────┘    └──────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

---

## 🛠️ Tech Stack

| Layer | Technology | Purpose |
|-------|------------|---------|
| **Frontend** | React 18, TypeScript, Vite | User interface |
| **Styling** | Tailwind CSS | Responsive design |
| **Backend** | Supabase (PostgreSQL) | Data storage & API |
| **Automation** | Python 3.11+, Pydantic, Loguru | Hardened microservice |
| **Scraping** | httpx + BeautifulSoup + html2text | Self-hosted policy fetcher, HTML to Markdown |
| **AI Analysis** | Anthropic Claude Opus 5.5 (`anthropic`) | Privacy policy interpretation (Gemini Flash until Nov 2026) |
| **AI Verification** | `backend/verification.py` | Evidence, consistency and drift gates — an unevidenced score never publishes |
| **AI Security** | Anthropic Claude Sonnet 5.5 | Security review of pull requests, incl. Dependabot |
| **Checker AI** | Anthropic Claude Haiku 5.5, via a Vercel function (`api/recommendations.ts`) | Compliance Checker recommendations |
| **Data Access** | `@supabase/supabase-js` (publishable key, read-only) | Reads scores in the browser |

---

## 🚀 Try It

**PromptPrivacy is free to use — no account required.**

🌐 Visit the live platform: **[prompt-privacy.vercel.app](https://prompt-privacy.vercel.app)**

> **How it works:** Every Sunday night at midnight GMT, an automated pipeline fetches the privacy policies of the AI services we track and analyses them with Claude Opus 5.5. Some vendors' sites block the scanner, so those entries are not rescored every week. Each of the six sub-scores has to arrive with a verbatim quote that we can then find in the policy we actually scraped; anything unevidenced is reset to neutral, and a badly unevidenced analysis is discarded with the previous score left standing. See [`backend/verification.py`](backend/verification.py).

---

## 📁 Project Structure

```
PromptPrivacy/
├── .github/workflows/          # CI/CD automation
│   ├── ci.yml                  # Lint, build, and anti-hallucination gate tests on every push
│   ├── privacy-scan.yml        # Weekly privacy policy scraper (Sunday night midnight GMT)
│   ├── evals.yml               # Monthly agreement check against an AI-drafted answer sheet
│   ├── pr-security-triage.yml  # AI-powered PR and Dependabot reviewer
│   ├── scanner-probe.yml       # Manual check that a runner can read a policy page
│   └── supabase-keepalive.yml  # Periodic ping to keep Supabase awake
├── api/                        # Vercel serverless functions
│   └── recommendations.ts      # Compliance Checker recommendations (Claude Haiku 5.5)
├── backend/                    # V2: Hardened Python microservice
│   ├── main.py                 # Orchestration logic
│   ├── schemas.py              # Pydantic data validation (AI firewall)
│   └── requirements.txt        # Pinned dependencies, with patched transitive versions
├── src/                        # React frontend source
│   ├── components/             # UI components
│   ├── data/                   # Curated model privacy data
│   ├── lib/                    # Supabase client, utilities
│   └── pages/                  # Page components
├── supabase/
│   └── migrations/             # Database schema + RLS policies
├── docs/                       # Technical documentation
└── public/                     # Static assets
```

---

## 🔐 Security

PromptPrivacy implements defence in depth:

| Security Layer | Implementation |
|----------------|----------------|
| **Data Validation** | ✅ Pydantic validates every AI response before any database write |
| **Secrets Management** | ✅ GitHub Encrypted Secrets (libsodium) |
| **Dependency Scanning** | ✅ Open critical and high Dependabot alerts get a tracking issue from `pr-security-triage.yml`; patched transitive versions pinned in `requirements.txt` |
| **SSRF Protection** | ✅ URL scheme validation in Pydantic |
| **XSS Prevention** | ✅ `opt_out_url` only allows `http(s)://` |
| **Row Level Security** | ✅ PostgreSQL RLS |
| **Polite Scraping** | ✅ 5s delay between scrape targets, and robots.txt is obeyed |
| **Checker Endpoint** | ⚠️ Accepts requests only from the site's own hosts (Origin check). No per-IP rate limit yet, so its API key sits in its own workspace with a small spend limit |
| **Audit Logging** | ✅ Structured JSON logs (14-day retention) |
| **Error Isolation** | ✅ Per-target graceful skip |

### Key Security Files
- `backend/schemas.py` — Pydantic models (AI output firewall)
- `backend/requirements.txt` — Pinned & patched dependencies
- `supabase/migrations/20260209153000_security_policies.sql` — RLS policies
- `.github/workflows/privacy-scan.yml` — Least-privilege CI/CD

---

## 📖 Documentation

| Document | Description |
|----------|-------------|
| [Architecture](docs/current_architecture.md) | Architecture overview, security design, data flow |

---

## 🤝 Community

PromptPrivacy is a **free-to-use platform**. The code is public to read and all rights are reserved, but community input is valued!

**Ways to contribute:**
- 🐛 **Report bugs** — Open a [GitHub Issue](https://github.com/craigmccart/prompt-privacy/issues)
- 💡 **Suggest new AI models** — Tell us what to track
- 📊 **Report inaccurate data** — Help us keep privacy scores accurate
- 📝 **Privacy policy insights** — Share expert knowledge about specific providers

See [CONTRIBUTING.md](CONTRIBUTING.md) for more details.

---

## 📄 License

PromptPrivacy is **free to use**. The code is public to read, but all rights are reserved. See the [LICENSE](LICENSE) file for full terms.

**In short:**
- ✅ **Free** to use the platform for any purpose
- ✅ **Free** to reference and cite our data (with attribution)
- ❌ Source code may **not** be copied, modified, or redistributed

---

## 🙏 Acknowledgments

- [httpx](https://www.python-httpx.org/) + [BeautifulSoup](https://www.crummy.com/software/BeautifulSoup/) for self-hosted policy scraping
- [Supabase](https://supabase.com) for the backend infrastructure
- [Anthropic Claude](https://www.anthropic.com/claude) for AI-powered policy analysis (Google Gemini until November 2026)
- [Vercel](https://vercel.com) for frontend hosting

---

<p align="center">
  <em>Built by <a href="https://github.com/craigmccart">Craig McCart</a> — a free AI transparency tool for the community.</em>
</p>
