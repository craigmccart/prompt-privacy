"""
documents.py — turn a target's documents into the text the model reads
=====================================================================

PURPOSE
-------
Most targets are scored from one page. Some need more: a product-specific page
decides the training verdict but says nothing about retention, sharing or
security, so those criteria sit at a neutral 50 and the composite caps near 62.
Those targets carry supporting documents (usually the vendor's DPA or privacy
policy) in scrape_targets.supporting_documents.

This module decides what the model sees when there is more than one document.
It is pure, like verification.py, so the rules can be tested without a network
or an API key.

THE RULES
---------
1. One document in, the same text out. No header, no sanitising, no change.
   That keeps the prompt and the content hash of every single-document target
   exactly as they were, so this feature costs nothing for the ninety-odd
   targets that do not use it.
2. MAX_CONTENT_LENGTH is a budget for all documents together. The primary takes
   what it needs first, because it is the authority. Supporting documents share
   what is left, in order. One that would get under MIN_SUPPORTING_CHARS is left
   out rather than sent as a fragment.
3. Each document opens with a header line we write, never the vendor:
       [[[ DOCUMENT 2 of 2 | SUPPORTING | GitHub Data Protection Agreement ]]]
   Any "[[[" or "]]]" inside a document is broken up first, so a page cannot
   open a fake section. Headers carry a label, never a URL, because the model
   is told opt_out_url must be a link that appears in the policy.
4. The evidence gate checks quotes against each document's text on its own
   (see verification.run_evidence_gate), never against this combined block. A
   quote has to come from one real document; our header lines are in none.
"""

from __future__ import annotations

from collections.abc import Callable, Sequence
from dataclasses import dataclass, field

#: A supporting document needs at least this much of the remaining budget to be
#: worth including. Less than this is a fragment that is more likely to mislead
#: (a definition with its clause cut off) than to evidence anything.
MIN_SUPPORTING_CHARS = 2000

#: Label of the target's own privacy_url in headers, evidence and the UI. The
#: table holds no title for it, and inventing one would be a claim we can't back.
PRIMARY_LABEL = "Main document"

PRIMARY = "primary"
SUPPORTING = "supporting"

_HEADER_OPEN = "[[["
_HEADER_CLOSE = "]]]"


@dataclass(frozen=True)
class FetchedDocument:
    """A document as scraped, before the budget is applied."""

    label: str
    url: str
    text: str


@dataclass(frozen=True)
class SourceDocument:
    """A document as the model will read it."""

    label: str
    url: str
    role: str
    #: The text handed to the model and to the evidence gate.
    text: str
    #: Length as scraped, before the budget cut.
    scraped_chars: int

    @property
    def truncated(self) -> bool:
        return len(self.text) < self.scraped_chars


@dataclass
class DocumentSet:
    """Every document a target is scored from, and the block the model reads."""

    documents: list[SourceDocument]
    #: Supporting documents left out for lack of budget, as scraped.
    omitted: list[FetchedDocument] = field(default_factory=list)

    @property
    def is_multi(self) -> bool:
        return len(self.documents) > 1

    @property
    def texts(self) -> list[str]:
        """Per-document text, in order. What the evidence gate checks against."""
        return [d.text for d in self.documents]

    @property
    def combined(self) -> str:
        """
        Exactly the policy block the model reads, and what the hash gate hashes.

        A single document is returned untouched, which is what keeps its content
        hash equal to the one stored before supporting documents existed.
        """
        if not self.is_multi:
            return self.documents[0].text
        total = len(self.documents)
        return "\n\n".join(
            f"{document_header(i, total, d.role, d.label)}\n{d.text}"
            for i, d in enumerate(self.documents, start=1)
        )

    def sources_record(self, content_hash: Callable[[str], str]) -> list[dict]:
        """The audit trail of what was read, for the verification record."""
        record = [
            {
                "label": d.label,
                "url": d.url,
                "role": d.role,
                "chars": len(d.text),
                "truncated": d.truncated,
                "omitted": False,
                "sha256": content_hash(d.text),
            }
            for d in self.documents
        ]
        record += [
            {
                "label": d.label,
                "url": d.url,
                "role": SUPPORTING,
                "chars": 0,
                "truncated": False,
                "omitted": True,
                "sha256": content_hash(d.text),
            }
            for d in self.omitted
        ]
        return record


def document_header(position: int, total: int, role: str, label: str) -> str:
    """The line that opens a document in the multi-document prompt."""
    return f"{_HEADER_OPEN} DOCUMENT {position} of {total} | {role.upper()} | {label} {_HEADER_CLOSE}"


def sanitise_body(text: str) -> str:
    """
    Break up anything in a vendor's text that could pass for one of our headers.

    The text is untrusted. A page containing "[[[ DOCUMENT 1 of 2 | PRIMARY ..."
    could otherwise relabel its own general terms as product terms. Spaces are
    inserted rather than characters removed, and verification.normalise()
    discards brackets anyway, so a genuine quote still matches.
    """
    for token, broken in ((_HEADER_OPEN, "[ [ ["), (_HEADER_CLOSE, "] ] ]")):
        while token in text:
            text = text.replace(token, broken)
    return text


def assemble(primary: FetchedDocument, supporting: Sequence[FetchedDocument], budget: int) -> DocumentSet:
    """
    Apply the shared budget and build the document set.

    With no supporting documents, or none that fit, the result is a single
    document whose text is the primary's, cut to the budget exactly as
    scrape_url already cuts it.
    """
    if not supporting:
        return DocumentSet([SourceDocument(primary.label, primary.url, PRIMARY, primary.text[:budget], len(primary.text))])

    primary_text = sanitise_body(primary.text)[:budget]
    included = [SourceDocument(primary.label, primary.url, PRIMARY, primary_text, len(primary.text))]
    omitted: list[FetchedDocument] = []
    remaining = budget - len(primary_text)

    for doc in supporting:
        if remaining < MIN_SUPPORTING_CHARS:
            omitted.append(doc)
            continue
        text = sanitise_body(doc.text)[:remaining]
        included.append(SourceDocument(doc.label, doc.url, SUPPORTING, text, len(doc.text)))
        remaining -= len(text)

    if len(included) == 1:
        # Nothing fitted beside the primary, so this is a single-document read.
        # Use the untouched primary text so it hashes like one.
        included = [SourceDocument(primary.label, primary.url, PRIMARY, primary.text[:budget], len(primary.text))]
    return DocumentSet(included, omitted)
