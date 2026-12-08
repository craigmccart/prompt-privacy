"""
schemas.py — Pydantic Data Models for PromptPrivacy
====================================================
PURPOSE: These models act as a strict "firewall" between the raw AI output
from the model (Claude) and your Supabase database. If it hallucinates, returns
malformed JSON, or injects unexpected data types, Pydantic will REJECT
the response before it ever touches the database.

This is a core DevSecOps practice: never trust external input.
"""

from typing import Any

from pydantic import BaseModel, Field, field_validator, model_validator


def _to_score(value: object, default: int = 50) -> int:
    """
    Coerce whatever the model returned into a 0-100 integer.

    Models occasionally answer "7/10", "85%", or 8.5 instead of a bare int.
    We take the first run of digits, promote a 1-10 answer to the 0-100 scale,
    and clamp. Anything unparseable falls back to neutral rather than raising —
    a neutral score carries no claim, so it is the safe default.
    """
    try:
        digits = ""
        for char in str(value):
            if char.isdigit():
                digits += char
            elif digits:
                break
        score = int(digits) if digits else default
        if 1 <= score <= 10:
            score *= 10
        return max(0, min(100, score))
    except (ValueError, TypeError):
        return default


# ============================================================
# 0a. CriterionAssessment — one scored criterion plus its evidence
# ============================================================
# The scanner will not publish a non-neutral score unless `quote` is found in
# the scraped policy text (see verification.py). Asking for the quote in the
# same response is what makes that check possible: the model has to point at
# the sentence it scored from, and we go and look for it.
class CriterionAssessment(BaseModel):
    score: int = Field(default=50, ge=0, le=100, description="0-100 for this criterion; 50 when the policy is silent.")
    quote: str = Field(default="", max_length=600, description="Verbatim sentence copied from the policy that justifies the score.")
    rationale: str = Field(default="", max_length=400, description="One sentence explaining how the quote maps to the score.")

    @field_validator("score", mode="before")
    @classmethod
    def _clamp(cls, value: object) -> int:
        return _to_score(value)

    @field_validator("quote", "rationale", mode="before")
    @classmethod
    def _clean_text(cls, value: object) -> str:
        if value is None:
            return ""
        return str(value).strip()[:600]


class Assessment(BaseModel):
    """The six scored criteria, each carrying its own supporting quote."""

    training: CriterionAssessment = Field(default_factory=CriterionAssessment)
    retention: CriterionAssessment = Field(default_factory=CriterionAssessment)
    opt_out: CriterionAssessment = Field(default_factory=CriterionAssessment)
    sharing: CriterionAssessment = Field(default_factory=CriterionAssessment)
    encryption: CriterionAssessment = Field(default_factory=CriterionAssessment)
    tier: CriterionAssessment = Field(default_factory=CriterionAssessment)

    def scores(self) -> dict[str, int]:
        return {k: getattr(self, k).score for k in ("training", "retention", "opt_out", "sharing", "encryption", "tier")}

    def quotes(self) -> dict[str, str]:
        return {k: getattr(self, k).quote for k in ("training", "retention", "opt_out", "sharing", "encryption", "tier")}


# ============================================================
# 0. SubScores — the per-criterion breakdown behind privacy_score
# ============================================================
# Six 0-100 sub-scores, one per methodology criterion. The composite
# privacy_score is computed from these (see SUBSCORE_WEIGHTS in main.py),
# so the headline number is auditable rather than an unexplained integer.
class SubScores(BaseModel):
    training: int = Field(default=50, ge=0, le=100, description="Are user inputs kept out of model training? Higher = less/no training.")
    retention: int = Field(default=50, ge=0, le=100, description="Short/defined retention and user deletion? Higher = better.")
    opt_out: int = Field(default=50, ge=0, le=100, description="Clear opt-out and data-subject rights? Higher = easier.")
    sharing: int = Field(default=50, ge=0, le=100, description="Limited, disclosed third-party/sub-processor sharing? Higher = less sharing.")
    encryption: int = Field(default=50, ge=0, le=100, description="Published encryption/security and certifications? Higher = stronger.")
    tier: int = Field(default=50, ge=0, le=100, description="Appropriate protections for this tier (e.g. enterprise controls)? Higher = better.")

    @field_validator("training", "retention", "opt_out", "sharing", "encryption", "tier", mode="before")
    @classmethod
    def clamp_subscore(cls, value: object) -> int:
        # Shares _to_score with CriterionAssessment so "7/10" reads as 70 in both
        # places. (The old inline version concatenated every digit, turning
        # "7/10" into 710 and then clamping it to a perfect 100.)
        return _to_score(value)


# ============================================================
# 1. PrivacyPolicy — The validated structure of the model's output
# ============================================================
# This model defines EXACTLY what fields and types we expect
# from the AI analysis. Any deviation will raise a ValidationError.
class PrivacyPolicy(BaseModel):
    """
    Represents the validated privacy analysis returned by the model.

    Every field has:
      - A strict Python type (int, str)
      - A default value (so partial responses don't crash)
      - A description explaining its purpose
    """

    # --- Numeric Score ---
    # privacy_score must be an integer between 0 and 100.
    # Higher = better privacy. We clamp it with a validator below.
    privacy_score: int = Field(
        default=50,
        ge=0,       # ge = "greater than or equal to" (minimum 0)
        le=100,     # le = "less than or equal to" (maximum 100)
        description="Privacy score from 0 (worst) to 100 (best). Computed from sub_scores."
    )

    # Per-criterion breakdown. The composite privacy_score is derived from these.
    # These are the POST-VERIFICATION numbers — main.py overwrites them with the
    # output of the evidence gate, so an unsupported claim never lands here.
    sub_scores: SubScores = Field(default_factory=SubScores)

    # The model's raw scored claims plus the quote it says justifies each one.
    # Read by verification.py; never written to the database as-is.
    assessment: Assessment = Field(default_factory=Assessment)

    # --- Audit trail, populated by main.py after the gates have run ---
    # Per-criterion {score, claimed_score, quote, status, support}. Surfaced in
    # the UI so a reader can check the score against the vendor's own wording.
    sub_score_evidence: dict[str, Any] = Field(default_factory=dict)

    # Which gates ran, what they saw, and how the two passes compared.
    verification: dict[str, Any] = Field(default_factory=dict)

    # --- Technical Privacy Fields ---
    # These describe the technical details a security analyst cares about.
    data_retention: str = Field(
        default="Not specified",
        max_length=2000,
        description="How long the provider retains user data."
    )

    training_policy: str = Field(
        default="Not specified",
        max_length=2000,
        description="Whether/how user data is used to train models."
    )

    encryption: str = Field(
        default="Not specified",
        max_length=2000,
        description="What encryption and security measures are in place."
    )

    user_control: str = Field(
        default="Not specified",
        max_length=2000,
        description="What controls users have over their data (delete, export, etc)."
    )

    # --- User-Friendly Explanation Fields ---
    # These are the plain-English explanations shown on the frontend.
    what_happens_to_your_data: str = Field(
        default="Not specified",
        max_length=2000,
        description="2-3 sentence plain English explanation of data handling."
    )

    can_you_opt_out: str = Field(
        default="Not specified",
        max_length=1000,
        description="Whether users can opt out of data collection/training."
    )

    opt_out_url: str = Field(
        default="",
        max_length=500,
        description="Direct URL to the opt-out settings page, if available."
    )

    is_it_safe_for_work: str = Field(
        default="Use caution",
        max_length=1000,
        description="Recommendation on whether this tool is safe for business use."
    )

    uploads_handling: str = Field(
        default="Not specified",
        max_length=2000,
        description="How uploaded files, images, and attachments are handled."
    )

    # ============================================================
    # 2. Field Validators — Extra safety checks beyond basic types
    # ============================================================

    @field_validator("privacy_score", mode="before")
    @classmethod
    def clamp_and_normalize_score(cls, value: object) -> int:
        """
        WHAT: Ensures the privacy_score is always a valid integer 0-100.

        WHY: Models sometimes return scores as strings ("75"), floats (7.5),
        or on a 1-10 scale instead of 0-100. This validator handles all those
        edge cases so we never store a nonsensical score.

        HOW:
          1. Convert the value to a string, extract just the digits.
          2. If the score is 0-10, assume it was on a 10-point scale and multiply by 10.
          3. Clamp the final result between 0 and 100.

        NOTE: in practice main.py overwrites this field with the weighted
        composite of the verified sub-scores, so this validator is a backstop
        rather than the source of the published number.
        """
        return _to_score(value)

    @field_validator(
        "data_retention",
        "training_policy",
        "encryption",
        "user_control",
        "what_happens_to_your_data",
        "can_you_opt_out",
        "is_it_safe_for_work",
        "uploads_handling",
        mode="before",
    )
    @classmethod
    def sanitize_string_fields(cls, value: object) -> str:
        """
        WHAT: Ensures all string fields are safe, clean strings.

        WHY: The model might return None, a number, a list, or other unexpected
        types for text fields. This validator normalizes everything to a
        clean string, protecting against type-confusion bugs.

        HOW:
          1. If the value is None or empty, return "Not specified".
          2. Convert to string and strip whitespace.
          3. If the result is empty after stripping, return "Not specified".
        """
        if value is None:
            return "Not specified"

        cleaned = str(value).strip()
        return cleaned if cleaned else "Not specified"

    @field_validator("opt_out_url", mode="before")
    @classmethod
    def sanitize_url_field(cls, value: object) -> str:
        """
        WHAT: Validates and sanitizes the opt-out URL field.

        WHY: We need to make sure the URL is either empty or starts with
        'http://' or 'https://' to prevent injection of javascript: or
        data: URIs that could be rendered on the frontend.

        HOW:
          1. If the value is None or empty, return empty string.
          2. If it doesn't start with http:// or https://, return empty string.
          3. Otherwise, return the sanitized URL.
        """
        if value is None:
            return ""

        cleaned = str(value).strip()

        # Security: Only allow http/https URLs to prevent XSS via javascript: URIs
        if cleaned and not cleaned.startswith(("http://", "https://")):
            return ""

        return cleaned


# ============================================================
# 3. ScrapeTarget — Represents a row from the scrape_targets table
# ============================================================
# This validates the data we READ from Supabase, ensuring the
# database hasn't been tampered with or doesn't contain bad data.

def _require_http_url(value: object, what: str) -> str:
    """
    WHAT: Ensures a URL we are about to fetch is a plain HTTP(S) URL.

    WHY: Prevents the scraper from being tricked into hitting file:// paths or
    other dangerous URI schemes (SSRF prevention). Used for the primary URL and
    for every supporting document, so neither can be a way round the other.
    """
    cleaned = str(value).strip()
    if not cleaned.startswith(("http://", "https://")):
        raise ValueError(f"{what} must start with http:// or https://, got: {cleaned[:50]}")
    return cleaned


def _coerce_scrape_method(value: object, allowed: set[str]) -> str:
    cleaned = str(value).strip().lower() if value else "httpx"
    return cleaned if cleaned in allowed else "httpx"


def _empty_to_none(value: object) -> str | None:
    if value is None:
        return None
    cleaned = str(value).strip()
    return cleaned or None


#: Supporting documents a target may carry on top of its primary URL. Matches
#: the CHECK on scrape_targets.supporting_documents.
MAX_SUPPORTING_DOCUMENTS = 3

#: Characters a document label may not contain. Labels are printed into the
#: prompt's document headers ("[[[ DOCUMENT 2 of 2 | SUPPORTING | label ]]]"),
#: so these would let a label break or fake that layout.
_LABEL_FORBIDDEN = ("\n", "\r", "[", "]", "|")


class SupportingDocument(BaseModel):
    """
    One extra document a scrape target is scored from, alongside its primary
    URL. Typically the vendor's DPA or privacy policy, added because the
    product-specific primary page is silent on retention, sharing or security.
    """

    url: str = Field(min_length=1, max_length=2000, description="The URL to scrape.")

    label: str = Field(
        min_length=3,
        max_length=120,
        description="Human name of the document, shown to the model and on the model page.",
    )

    scrape_method: str = Field(
        default="httpx",
        description="'httpx' (static) or 'playwright' (JS-rendered). Anything else is read as httpx.",
    )

    content_must_contain: str | None = Field(
        default=None,
        description="Optional guard — only accept a scrape whose text contains this string (case-insensitive).",
    )

    @field_validator("url", mode="before")
    @classmethod
    def _validate_url(cls, value: object) -> str:
        return _require_http_url(value, "Supporting document URL")

    @field_validator("label", mode="before")
    @classmethod
    def _validate_label(cls, value: object) -> str:
        cleaned = str(value or "").strip()
        if any(ch in cleaned for ch in _LABEL_FORBIDDEN):
            raise ValueError("Supporting document label may not contain a newline, '[', ']' or '|'.")
        return cleaned

    @field_validator("scrape_method", mode="before")
    @classmethod
    def _validate_scrape_method(cls, value: object) -> str:
        # 'blocked' is a property of a whole target, not of one of its documents.
        return _coerce_scrape_method(value, {"httpx", "playwright"})

    @field_validator("content_must_contain", mode="before")
    @classmethod
    def _empty_guard_to_none(cls, value: object) -> str | None:
        return _empty_to_none(value)


class ScrapeTarget(BaseModel):
    """
    Represents a single scrape target from the Supabase scrape_targets table.
    """

    id: int = Field(description="Primary key from the database.")

    model_name: str = Field(
        min_length=1,
        max_length=200,
        description="The name of the AI model (e.g., 'ChatGPT (Free)')."
    )

    provider: str = Field(
        default="Unknown",
        max_length=200,
        description="The company that makes this AI model (e.g., 'OpenAI')."
    )

    url: str = Field(
        min_length=1,
        max_length=2000,
        description="The URL to scrape for the privacy policy."
    )

    scrape_method: str = Field(
        default="httpx",
        description="Scraping strategy: 'httpx' (static), 'playwright' (JS-rendered), or 'blocked' (no free source — skipped)."
    )

    content_must_contain: str | None = Field(
        default=None,
        description="Optional guard — only accept a scrape whose text contains this string (case-insensitive)."
    )

    supporting_documents: list[SupportingDocument] = Field(
        default_factory=list,
        max_length=MAX_SUPPORTING_DOCUMENTS,
        description="Extra documents read after the primary URL, in precedence order. Empty means single-document.",
    )

    @field_validator("scrape_method", mode="before")
    @classmethod
    def validate_scrape_method(cls, value: object) -> str:
        return _coerce_scrape_method(value, {"httpx", "playwright", "blocked"})

    @field_validator("content_must_contain", mode="before")
    @classmethod
    def _empty_guard_to_none(cls, value: object) -> str | None:
        return _empty_to_none(value)

    @field_validator("url", mode="before")
    @classmethod
    def validate_target_url(cls, value: object) -> str:
        """
        WHAT: Ensures the scrape target URL is a valid HTTP(S) URL.

        WHY: Prevents the scraper from being tricked into hitting
        internal network addresses, file:// paths, or other dangerous
        URI schemes (SSRF prevention).
        """
        return _require_http_url(value, "Scrape target URL")

    @field_validator("supporting_documents", mode="before")
    @classmethod
    def _null_documents_to_empty(cls, value: object) -> object:
        # NULL, or a database that predates the column, means single-document.
        return [] if value is None else value

    @model_validator(mode="after")
    def _no_duplicate_documents(self) -> "ScrapeTarget":
        urls = [self.url, *(d.url for d in self.supporting_documents)]
        if len(set(urls)) != len(urls):
            raise ValueError("A scrape target may not list the same document URL twice.")
        return self
