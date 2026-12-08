# Security policy

## How to report a problem

Please use GitHub's private vulnerability reporting for this repository. Go to the **Security** tab and click **Report a vulnerability**.

Do not open a public issue or pull request for a security problem. There is no security email address yet, so the private report is the only route.

## What to include

- What you found.
- Where it is (a page, a file, a workflow, an API route).
- How to reproduce it, step by step.
- What an attacker could do with it.

## What to expect

One person runs this project. I aim to acknowledge a report within 7 days. There is no bug bounty.

## In scope

- The PromptPrivacy website.
- The Vercel functions `/api/recommendations` and `/api/changes-rss` (in `api/`).
- The privacy policy scanner in `backend/`.
- The GitHub Actions workflows in `.github/workflows/`.
- The database access rules (the Supabase row level security policies in `supabase/migrations/`).

## Out of scope

- The AI vendors' own sites and privacy policies. Report those to the vendor.
- Denial of service or volume testing against the live site.
- Social engineering.
- Findings that need an already compromised device or account.
- A score you disagree with. That is not a security problem. Use the **Feedback** button on the site, as described under "Think a score is wrong?" on the methodology page.

## Good faith

If you test carefully, do not access other people's data and do not degrade the service, I will not treat your testing as hostile. Please give me a chance to fix a problem before you talk about it publicly.

## Supported versions

Only the current `main` branch and the live site are supported. Older commits do not get fixes.
