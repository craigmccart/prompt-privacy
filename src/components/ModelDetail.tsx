import { useState } from 'react';
import { ChevronDown, CircleHelp, ExternalLink, Quote, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { AIModel, CriterionEvidence, ScoreVerification, SubScoreEvidence, SubScoreKey } from '../data/models';
import { getSafeUrl, isValidUrl } from '../lib/urlUtils';
import { useReveal } from '../lib/useReveal';

const SUBSCORE_ROWS: { key: SubScoreKey; label: string; weight: number }[] = [
  { key: 'training', label: 'Training use', weight: 25 },
  { key: 'retention', label: 'Retention & deletion', weight: 20 },
  { key: 'opt_out', label: 'Opt-out & rights', weight: 15 },
  { key: 'sharing', label: 'Third-party sharing', weight: 15 },
  { key: 'encryption', label: 'Encryption & security', weight: 15 },
  { key: 'tier', label: 'Tier protections', weight: 10 },
];

/**
 * Confidence chip.
 *
 * Derived from how many criteria are backed by a verified quote, never from the
 * model reporting how sure it feels. A model's self-reported confidence is the
 * one number in this pipeline we have no reason at all to trust.
 */
function ConfidenceChip({ verification }: { verification?: ScoreVerification }) {
  if (!verification?.confidence) {
    return (
      <span
        className="inline-flex items-center gap-1 text-[11px] text-foreground-muted"
        title="Scored before evidence checking was introduced. It picks up evidence at the next weekly scan."
      >
        <CircleHelp size={12} /> Not yet evidence-checked
      </span>
    );
  }

  const { confidence, verified_criteria = 0 } = verification;
  const tone =
    confidence === 'high' ? 'text-score-good'
      : confidence === 'medium' ? 'text-score-warning'
        : 'text-score-danger';

  return (
    <span className={`inline-flex items-center gap-1 text-[11px] ${tone}`}>
      <ShieldCheck size={12} />
      {verified_criteria}/6 backed by a quote
    </span>
  );
}

/** One expandable criterion row: the bar, and the policy line behind it. */
function SubScoreRow({
  label,
  weight,
  value,
  evidence,
  revealed,
}: {
  label: string;
  weight: number;
  value: number;
  evidence?: CriterionEvidence;
  revealed: boolean;
}) {
  const [open, setOpen] = useState(false);
  const quote = evidence?.quote?.trim();
  const status = evidence?.status;
  const sourceSafe = evidence?.source_url && isValidUrl(evidence.source_url) ? getSafeUrl(evidence.source_url) : null;
  const expandable = Boolean(quote) || status === 'unsupported';

  // A criterion the policy simply didn't address is NOT a bad score, and must
  // not be painted like one. Rendering an honest "we couldn't tell" in
  // danger-red tells the reader this vendor failed something, which is the
  // precise category of misleading signal this whole scoring pipeline exists
  // to prevent. Unknowns get a muted bar and the word "not stated".
  const isUnknown = status === 'neutral' || status === 'unsupported' || (!evidence && value === 50);
  const colour = isUnknown
    ? 'bg-foreground/25'
    : value >= 80 ? 'bg-score-good'
      : value >= 60 ? 'bg-score-warning'
        : 'bg-score-danger';

  const bar = (
    <>
      {/* Stacked on mobile. Side by side, a 176px label left the bar about 50px
          wide on a 375px screen, which makes the bar decorative rather than
          readable. */}
      <dt className="w-full sm:w-52 shrink-0 text-foreground-muted text-left leading-tight">
        {label} <span className="text-xs opacity-60">({weight}%)</span>
      </dt>
      <dd className="w-full sm:flex-1 flex items-center gap-2">
        <div className="flex-1 h-2 rounded-full overflow-hidden bg-foreground/10">
          <div
            className={`h-full w-full rounded-full bar-fill ${colour} ${revealed ? 'is-revealed' : ''}`}
            style={{ ['--fill' as string]: value / 100 }}
          />
        </div>
        <span
          className={`w-20 text-right tabular-nums text-xs font-mono ${isUnknown ? 'opacity-60' : ''}`}
          title={isUnknown ? 'The policy did not address this criterion, so it scores a neutral 50.' : undefined}
        >
          {isUnknown ? 'not stated' : value}
        </span>
        {expandable ? (
          <ChevronDown
            size={14}
            className={`shrink-0 text-foreground-muted transition-transform ${open ? 'rotate-180' : ''}`}
          />
        ) : (
          <span className="w-3.5 shrink-0" />
        )}
      </dd>
    </>
  );

  return (
    <div>
      {expandable ? (
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          className="w-full flex flex-col sm:flex-row items-start sm:items-center gap-0.5 sm:gap-3 text-sm py-1.5 hover:opacity-90 transition-opacity"
        >
          {bar}
        </button>
      ) : (
        <div className="flex flex-col sm:flex-row items-start sm:items-center gap-0.5 sm:gap-3 text-sm py-1.5">{bar}</div>
      )}

      {open && (
        <div className="sm:ml-52 sm:pl-3 mt-1 mb-3 animate-fade-in">
          {status === 'unsupported' ? (
            <div className="text-xs rounded-md border border-score-danger/30 px-3 py-2">
              <p className="flex items-start gap-1.5 text-score-danger font-medium mb-1">
                <TriangleAlert size={12} className="mt-0.5 shrink-0" />
                Claim discarded
              </p>
              <p className="text-foreground-muted leading-relaxed">
                The analysis proposed a score of {evidence?.claimed_score ?? '?'} here, but the
                sentence it offered as justification is not in the published policy. The claim was
                thrown out and this criterion reset to a neutral 50 rather than taken on trust.
              </p>
            </div>
          ) : (
            /* The "checked against the source" line lives once in the section
               intro rather than under every open row: with three or four
               expanded it was pure noise. */
            <blockquote className="text-xs rounded-md border border-border px-3 py-2">
              <p className="flex items-start gap-1.5 text-foreground-muted leading-relaxed italic">
                <Quote size={12} className="mt-0.5 shrink-0 opacity-50" />
                <span>{quote}</span>
              </p>
              {/* Only entries read from several documents carry this. Without it a
                  sentence from the DPA would send the reader to the product page,
                  where they could not find it. */}
              {sourceSafe && evidence?.source_label && (
                <p className="mt-1.5 pl-[18px] text-foreground-muted">
                  From:{' '}
                  <a href={sourceSafe} target="_blank" rel="noopener noreferrer" className="underline inline-flex items-center gap-1">
                    {evidence.source_label} <ExternalLink size={10} />
                  </a>
                </p>
              )}
            </blockquote>
          )}
        </div>
      )}
    </div>
  );
}

function SubScoreBreakdown({
  sub,
  evidence,
  verification,
}: {
  sub: Record<string, number>;
  evidence?: SubScoreEvidence;
  verification?: ScoreVerification;
}) {
  const [ref, revealed] = useReveal<HTMLDivElement>();
  const hasEvidence = Boolean(evidence && Object.keys(evidence).length);

  return (
    <section className="mb-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
        <h2 className="text-lg font-semibold">Score breakdown</h2>
        <Link to="/methodology" className="text-xs text-accent-link hover:underline">How we score →</Link>
      </div>
      <div className="mb-2">
        <ConfidenceChip verification={verification} />
      </div>
      {hasEvidence && (
        <p className="text-xs text-foreground-muted mb-3 leading-relaxed">
          Tap any row to read the line in the policy that produced its score. Every quote is copied
          from the vendor&apos;s own wording and checked against our capture of it before the score
          publishes. <span className="whitespace-nowrap">&ldquo;Not stated&rdquo;</span> means the
          policy was silent on that criterion, which scores a neutral 50 rather than a penalty.
        </p>
      )}
      <dl ref={ref} className="space-y-1">
        {SUBSCORE_ROWS.map(({ key, label, weight }) => (
          <SubScoreRow
            key={key}
            label={label}
            weight={weight}
            value={Math.max(0, Math.min(100, Number(sub?.[key] ?? 0)))}
            evidence={evidence?.[key]}
            revealed={revealed}
          />
        ))}
      </dl>
      {verification?.agreement_delta !== undefined && (
        <p className="mt-3 text-[11px] text-foreground-muted">
          Scored twice independently; the two readings differed by{' '}
          {verification.agreement_delta} {verification.agreement_delta === 1 ? 'point' : 'points'}.
          A gap over 10 would have blocked publication.
        </p>
      )}
    </section>
  );
}

/**
 * Explains a stale verification date.
 *
 * The site promises a weekly rescan, and for 72 of 86 vendors that is exactly
 * what happens. For the rest it does not, and showing a four-month-old date
 * with no explanation makes an honest editorial decision look like an
 * abandoned page. Nothing is rendered for a healthy entry.
 */
function ScanStatusNotice({ model }: { model: AIModel }) {
  const status = model.scrape_status;
  if (!status || status === 'ok' || status === 'unchanged') return null;

  const copy = {
    blocked: {
      label: 'Not rescanned automatically',
      tone: 'text-foreground-muted border-border',
    },
    unverified: {
      label: 'Latest reading held back',
      tone: 'text-score-warning border-score-warning/30',
    },
    failing: {
      label: 'Last scan could not reach this policy',
      tone: 'text-score-warning border-score-warning/30',
    },
  }[status];

  if (!copy) return null;

  return (
    <div className={`mb-6 rounded-lg border px-4 py-3 text-xs leading-relaxed ${copy.tone}`}>
      <p className="flex items-center gap-1.5 font-medium mb-1">
        <TriangleAlert size={12} className="shrink-0" />
        {copy.label}
      </p>
      <p className="text-foreground-muted">
        {model.scrape_status_note ||
          'The score below is from the last successful check rather than this week.'}{' '}
        <Link to="/methodology" className="text-accent-link hover:underline">
          Why this happens
        </Link>
      </p>
    </div>
  );
}

function ScoreBadge({ score }: { score: number }) {
  if (score === 0) {
    return (
      <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-semibold text-foreground-muted border border-border-strong">
        No score
      </span>
    );
  }
  const colour =
    score >= 80 ? 'bg-score-good' : score >= 60 ? 'bg-score-warning' : 'bg-score-danger';
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-mono font-semibold text-surface-dim ${colour}`}>
      {score}/100
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-6">
      <h2 className="text-lg font-semibold mb-2">{title}</h2>
      <div className="text-sm text-foreground-muted leading-relaxed">{children}</div>
    </section>
  );
}

export function ModelDetail({ model, compact = false }: { model: AIModel; compact?: boolean }) {
  const optOutSafe = model.opt_out_url && isValidUrl(model.opt_out_url) ? getSafeUrl(model.opt_out_url) : null;
  const sourceSafe = model.source_url && isValidUrl(model.source_url) ? getSafeUrl(model.source_url) : null;
  // Documents this entry was actually scored from, when there was more than one.
  // Omitted ones were not read, so they are not listed as sources.
  const readSources = (model.verification?.sources ?? [])
    .filter(s => !s.omitted && s.label && s.url && isValidUrl(s.url))
    .map(s => ({ ...s, safeUrl: getSafeUrl(s.url) }));

  const wrapperClass = compact ? '' : 'max-w-content mx-auto px-4 sm:px-6 py-8';

  return (
    <div className={wrapperClass}>
      <header className="flex items-start gap-4 mb-6">
        {model.logo_url ? (
          <img src={getSafeUrl(model.logo_url)} alt="" className="w-12 h-12 rounded object-contain shrink-0" />
        ) : (
          <div className="w-12 h-12 rounded bg-surface-bright flex items-center justify-center text-lg font-semibold shrink-0">
            {model.name.charAt(0)}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold mb-1">{model.name}</h1>
          {model.provider && <p className="text-sm text-foreground-muted">{model.provider}</p>}
        </div>
        <ScoreBadge score={model.privacy_score} />
      </header>

      <ScanStatusNotice model={model} />

      {model.sub_scores && typeof model.sub_scores === 'object' && (
        <SubScoreBreakdown
          sub={model.sub_scores as Record<string, number>}
          evidence={model.sub_score_evidence}
          verification={model.verification}
        />
      )}

      {model.description && (
        <p className="text-sm text-foreground-muted mb-6">{model.description}</p>
      )}

      {model.what_happens_to_your_data && (
        <Section title="What happens to your data">
          <p>{model.what_happens_to_your_data}</p>
        </Section>
      )}

      {(model.can_you_opt_out || optOutSafe) && (
        <Section title="Can you opt out?">
          {model.can_you_opt_out && <p>{model.can_you_opt_out}</p>}
          {optOutSafe && (
            <a
              href={optOutSafe}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 mt-2 text-sm text-accent underline"
            >
              Opt-out settings <ExternalLink size={12} />
            </a>
          )}
        </Section>
      )}

      {model.is_it_safe_for_work && (
        <Section title="Safe for work?">
          <p>{model.is_it_safe_for_work}</p>
        </Section>
      )}

      {model.uploads_handling && (
        <Section title="Uploads handling">
          <p>{model.uploads_handling}</p>
        </Section>
      )}

      {/* Only render when there is something to show. A blocked entry has no
          technical fields at all, and an empty "Technical details" heading
          above a bare rule reads as a broken page rather than an honest gap. */}
      {(model.data_retention || model.training_policy || model.encryption || model.user_control) && (
      <Section title="Technical details">
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {model.data_retention && (
            <div>
              <dt className="text-xs font-semibold text-foreground mb-1">Data retention</dt>
              <dd>{model.data_retention}</dd>
            </div>
          )}
          {model.training_policy && (
            <div>
              <dt className="text-xs font-semibold text-foreground mb-1">Training policy</dt>
              <dd>{model.training_policy}</dd>
            </div>
          )}
          {model.encryption && (
            <div>
              <dt className="text-xs font-semibold text-foreground mb-1">Encryption</dt>
              <dd>{model.encryption}</dd>
            </div>
          )}
          {model.user_control && (
            <div>
              <dt className="text-xs font-semibold text-foreground mb-1">User control</dt>
              <dd>{model.user_control}</dd>
            </div>
          )}
        </dl>
      </Section>
      )}

      <footer className="mt-8 pt-6 border-t border-border text-xs text-foreground-muted">
        {(model.last_verified_at || model.last_verified) && (() => {
          const raw = model.last_verified_at || model.last_verified!;
          const d = new Date(raw);
          const display = isNaN(d.getTime()) ? raw : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
          return (
            <p className="mb-1 font-medium text-foreground">
              Last verified: <span className="font-normal text-foreground-muted">{display}</span>
            </p>
          );
        })()}
        {readSources.length > 1 ? (
          <div>
            <p>Sources (the first takes precedence where they differ):</p>
            <ul className="mt-1 space-y-0.5">
              {readSources.map(s => (
                <li key={s.url}>
                  <a href={s.safeUrl} target="_blank" rel="noopener noreferrer" className="underline inline-flex items-center gap-1">
                    {s.label} <ExternalLink size={10} />
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : sourceSafe && (
          <p>
            Source:{' '}
            <a href={sourceSafe} target="_blank" rel="noopener noreferrer" className="underline inline-flex items-center gap-1">
              Privacy policy <ExternalLink size={10} />
            </a>
          </p>
        )}
      </footer>
    </div>
  );
}
