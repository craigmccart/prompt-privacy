import React from 'react';
import { Link } from 'react-router-dom';
import { Shield, Database, Eye, Lock, ToggleRight, AlertTriangle, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../lib/usePageMeta';

const Methodology: React.FC = () => {
    usePageMeta('Methodology', 'How PromptPrivacy scores AI vendors: six weighted criteria, a weekly re-scan, and three gates that stop an unevidenced AI score being published.');

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-prose mx-auto px-4 sm:px-6">

                <p className="section-label mb-2">Methodology</p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-4">How we score AI tools</h1>
                <p className="text-foreground-muted mb-12">
                    We score every AI vendor in the directory against six privacy-and-safety criteria, re-scan their
                    published policies every Sunday, and link every claim back to the source. This page explains exactly how that works.
                </p>

                <h2 className="text-xl font-bold mb-4">The six criteria</h2>
                <p className="text-foreground-muted mb-4">
                    Each vendor gets a 0-100 sub-score for each dimension below (shown as a breakdown on every model
                    page). The headline privacy score is the weighted average of those six sub-scores, so the number is
                    fully explainable rather than a single opaque figure. The weights are:
                </p>
                <ul className="text-sm text-foreground-muted mb-6 grid grid-cols-2 gap-x-6 gap-y-1 max-w-md">
                    <li>Training on inputs — <strong>25%</strong></li>
                    <li>Data retention &amp; deletion — <strong>20%</strong></li>
                    <li>Opt-out &amp; data-subject rights — <strong>15%</strong></li>
                    <li>Sub-processors &amp; sharing — <strong>15%</strong></li>
                    <li>Encryption &amp; security — <strong>15%</strong></li>
                    <li>Tier protections — <strong>10%</strong></li>
                </ul>

                <dl className="space-y-5 mb-12">
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><Database size={16} className="text-accent/70" /> Data retention and deletion</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            How long the provider keeps your data and what happens when you delete an account or specific items.
                            Indefinite retention scores lower than 30-day or transient processing.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><Eye size={16} className="text-accent/70" /> Training on inputs</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            Whether your prompts, files, and chat history feed future model training. Default-off scores
                            higher than default-on with opt-out, which scores higher than always-on.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><Shield size={16} className="text-accent/70" /> Enterprise vs consumer tier gaps</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            Whether the same vendor offers stronger privacy in a paid tier. A consumer product that trains on
                            inputs but has an enterprise tier that doesn't is recorded as two separate entries with separate scores.
                            Each tier is read from its own terms. Where those cover only part of the picture, such as training
                            but not retention, we also read the document that covers the rest, usually the vendor's data
                            processing agreement. The product's own terms take precedence, and every quote on a model page says
                            which document it came from.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><Lock size={16} className="text-accent/70" /> Encryption in transit and at rest</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            What standards the vendor publishes (TLS, AES-256, SOC 2 Type II, ISO 27001). Published certifications
                            score higher than vague language.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><ToggleRight size={16} className="text-accent/70" /> Opt-out process and data subject rights</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            How a user or admin exercises GDPR / UK GDPR rights (access, deletion, portability). One-click toggles
                            score higher than email-the-DPO workflows.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold flex items-center gap-2"><AlertTriangle size={16} className="text-accent/70" /> Sub-processors and third-party sharing</dt>
                        <dd className="text-sm text-foreground-muted mt-1">
                            Who else sees your data downstream (cloud providers, analytics, AI providers). Disclosed and limited
                            sub-processor lists score higher than vague "third-party services" language.
                        </dd>
                    </div>
                </dl>

                <h2 className="text-xl font-bold mb-4">The weekly process</h2>
                <ol className="space-y-3 mb-8 text-sm text-foreground-muted list-decimal pl-5">
                    <li>Every Sunday at midnight GMT, our scanner reads each vendor's published privacy policy, where the vendor lets it. A page it can&apos;t read keeps its last score (see &quot;When a vendor blocks our scanner&quot; below).</li>
                    <li>If the policy is byte-identical to last week's capture, we stop there and keep the existing score. No re-analysis, so a score never drifts on its own while the policy sits still.</li>
                    <li>Otherwise the text goes to Anthropic&apos;s <code className="text-xs">claude-opus-5-5</code>, which returns a 0-100 for each of the six criteria above <strong>plus a verbatim quote</strong> from the policy justifying each one.</li>
                    <li>A Pydantic schema checks the shape of that response. Wrong types, missing fields or out-of-range numbers are rejected before anything touches the database.</li>
                    <li>Then the part that actually matters: every quote is checked against the text we scraped. See below.</li>
                    <li>Whatever survives is written with a content hash and the evidence attached, so the model page can show you the line behind each sub-score.</li>
                </ol>

                <h2 className="text-xl font-bold mb-4">Which version of a policy we read</h2>
                <p className="text-foreground-muted mb-3 text-sm">
                    A vendor can publish different privacy policies for different regions and show you one or the
                    other depending on where you connect from. Our scanner runs on GitHub&apos;s hosted servers, so
                    it reads whichever version a vendor serves to those. When we checked on 20 November 2026,
                    OpenAI served it the US policy.
                </p>
                <p className="text-foreground-muted mb-3 text-sm">
                    Where we know a vendor publishes a separate UK and EEA policy at its own address, we read that
                    one instead, because this site assumes UK and EU rules by default. That applies to two so far:
                    ChatGPT (Free), ChatGPT (Plus/Pro) and DALL-E 3 are scored on OpenAI&apos;s UK and EEA policy,
                    and Antigravity on the UK and EU version of Google&apos;s privacy policy.
                </p>
                <p className="text-foreground-muted mb-12 text-sm">
                    On 20 and 21 November 2026 we compared what GitHub&apos;s servers and a UK connection were
                    served, for every entry the scanner can read. Most were compared by length, and in full where
                    length could not tell. Apart from the two above, the only difference was one sentence on
                    Google&apos;s Gemini page, which has no separate UK version. It was a one-off check, so a vendor
                    that starts doing this later would not show up until we repeat it. The <strong>Source</strong>{' '}
                    link at the foot of each model page shows exactly which document was read.
                </p>

                <h2 className="text-xl font-bold mb-4">How the model is told to use the levels</h2>
                <p className="text-foreground-muted mb-3 text-sm">
                    Each criterion comes with described levels, for example &quot;not used for training by
                    default&quot; at the top of training. The instructions tell the model three things about them:
                </p>
                <ul className="space-y-2 mb-3 text-sm text-foreground-muted list-disc pl-5">
                    <li>A policy that meets a level&apos;s description gets that level&apos;s score. A level is not a ceiling to take points off for things the description doesn&apos;t ask for, doubts the policy doesn&apos;t raise, or brevity.</li>
                    <li>A policy that says something about a criterion, even in part, has not been silent about it. It is scored on what it says, with a quote.</li>
                    <li>Tier is judged against what that kind of product needs. A consumer app is not marked down for lacking an enterprise contract, and is scored on the protections it gives its own users.</li>
                </ul>
                <p className="text-foreground-muted mb-12 text-sm">
                    A policy that is silent still scores exactly 50, and one that falls short still scores lower.
                    The wording contains no numbers to shift scores and names no vendor. We added it in November
                    2026, when Claude was marking policies below their own levels&apos; descriptions, and checked it
                    once on 14 vendors it had not been tuned on before using it.
                </p>

                <h2 className="text-xl font-bold mb-4">What stops the AI making things up</h2>
                <p className="text-foreground-muted mb-4 text-sm">
                    A language model will produce a confident, well-written, entirely wrong privacy score
                    without any outward sign that something has gone wrong. Schema validation does not help
                    here: an invented score is perfectly well-formed. So the model is not trusted with the
                    number, and three rules decide whether its answer is allowed to be published.
                </p>
                <ol className="space-y-3 mb-6 text-sm text-foreground-muted list-decimal pl-5">
                    <li>
                        <strong className="text-foreground">Evidence.</strong> A criterion can only move away
                        from a neutral 50 if the quote supplied for it is genuinely present in the policy we
                        scraped. Paraphrase fails the check as surely as fabrication. A failed criterion is
                        forced back to 50, so an unsupported claim cannot move the score in either direction,
                        and three failures out of six discard the analysis entirely.
                    </li>
                    <li>
                        <strong className="text-foreground">Reproducibility.</strong> Each changed policy is
                        scored twice, in two independent passes. If the two
                        composites differ by more than 10 points, we publish nothing and keep last week's
                        score.
                    </li>
                    <li>
                        <strong className="text-foreground">Drift.</strong> A swing of 25 points or more from
                        the published score is only accepted when at least four of the six criteria are
                        evidence-backed. One bad read cannot rewrite a vendor's history.
                    </li>
                </ol>
                <p className="text-foreground-muted mb-4 text-sm">
                    When a gate refuses an analysis, the previous score stands and the vendor shows an older
                    verification date. That is the trade we chose deliberately: a stale score you can check
                    beats a fresh one you cannot.
                </p>
                <p className="text-foreground-muted mb-12 text-sm">
                    These rules have their own test suite, which runs on every code change and again
                    immediately before each weekly scan, so weakening them breaks the build. Read the{' '}
                    <a
                        href="https://github.com/craigmccart/prompt-privacy/blob/main/backend/verification.py"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent-link hover:underline"
                    >
                        verification code
                    </a>{' '}
                    or the{' '}
                    <Link to="/ai-transparency" className="text-accent-link hover:underline">
                        AI transparency statement
                    </Link>{' '}
                    for the longer version.
                </p>

                <h2 className="text-xl font-bold mb-4">When a vendor blocks our scanner</h2>
                <p className="text-foreground-muted mb-3 text-sm">
                    Some vendors put their privacy policy behind bot protection that rejects automated requests. We take a
                    deliberately transparent approach to this, because covertly evading a site's wishes would sit badly with
                    a privacy project:
                </p>
                <ul className="space-y-2 mb-12 text-sm text-foreground-muted list-disc pl-5">
                    <li>Our scanner identifies itself honestly as <code className="text-xs">PromptPrivacyBot</code> and links back to this page. It never pretends to be a web browser, and we do not use residential proxies or stealth tooling.</li>
                    <li>Before it requests a page, it reads the site&apos;s robots.txt and follows it. If a vendor asks automated visitors not to read a page, we do not read it, and if a permitted address redirects to one that is not, we discard what comes back.</li>
                    <li>Some sites allow bots in their robots.txt but refuse the programming library our scanner is built with. When a request is refused outright (an HTTP 403), the scanner asks once more using curl, a standard command-line tool, under the same name and with the same headers. Nothing about who is asking changes. A rate limit is never retried this way, and if curl is refused as well, we stop.</li>
                    <li>Where a vendor refuses us, we look for the same commitments on a page they publish openly, such as a trust centre, legal subdomain, developer documentation or downloadable document, and read that instead.</li>
                    <li>If a vendor refuses automated access and offers no open alternative, we would rather show an honest last-verified date than read the page covertly.</li>
                </ul>

                <h2 className="text-xl font-bold mb-4">How we test ourselves</h2>
                <p className="text-foreground-muted mb-3 text-sm">
                    Scoring matters less if no one ever checks the score. We keep an answer sheet for 40 vendors and
                    mark the scanner against it. Each run measures:
                </p>
                <ul className="space-y-2 mb-6 text-sm text-foreground-muted list-disc pl-5">
                    <li>Score within tolerance (does our composite score sit within ±10 of the answer sheet&apos;s value?)</li>
                    <li>Training-policy classification (does our reading of the policy match the answer sheet&apos;s label?)</li>
                    <li>Opt-out availability (do we correctly identify whether a real opt-out exists?)</li>
                </ul>
                <p className="text-foreground-muted mb-6 text-sm">
                    The second and third are graded by a separate model, <code className="text-xs">claude-haiku-5-5</code>,
                    which is not told which model wrote the answer it is grading. The checks run monthly, and a run
                    below 15 of 40 scores within tolerance opens an issue for us to investigate.
                </p>

                <h3 className="font-semibold mb-3">What this test cannot tell you</h3>
                <p className="text-foreground-muted mb-3 text-sm">
                    The answer sheet was drafted with an AI assistant in April and May 2026. The commit record names
                    Claude Sonnet 4.6. No person has checked it against the vendors&apos; policies. It has not been
                    edited since, and a review of our own in October 2026 flagged 13 of its 40 entries as possibly
                    stale or wrong.
                </p>
                <p className="text-foreground-muted mb-6 text-sm">
                    So the numbers below show how often the scanner agrees with that sheet. That is enough to notice
                    when the scanner changes or gets worse. It does not tell you how accurate the scanner is. The
                    assistant that drafted the sheet, the scanner and the grader are all Anthropic models, so they
                    may share blind spots. The check that does not rest on a model is the quote check described
                    above: every sub-score has to be backed by a quote found in the policy.
                </p>

                <h3 className="font-semibold mb-3">The latest numbers, and why the model changed</h3>
                <p className="text-foreground-muted mb-4 text-sm">
                    In November 2026 we moved scoring from Google&apos;s Gemini Flash to Anthropic&apos;s Claude Opus 5.5,
                    because our Gemini credit ran out and we chose not to buy more. This site makes no money, and the
                    Claude API is covered by credits included in a subscription we already pay for. That was a cost
                    decision. On our own test, Claude scored a little below Gemini:
                </p>
                <div className="overflow-x-auto mb-4">
                    <table className="w-full text-xs border-collapse text-foreground-muted">
                        <thead>
                            <tr className="border-b border-border text-left text-foreground">
                                <th className="py-2 pr-3 font-medium">Model</th>
                                <th className="py-2 pr-3 font-medium">Scores within tolerance, of 40</th>
                                <th className="py-2 pr-3 font-medium">Of the 14 held back</th>
                                <th className="py-2 font-medium">Average error</th>
                            </tr>
                        </thead>
                        <tbody className="align-top">
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Gemini Flash, before the change</td>
                                <td className="py-2.5 pr-3">19</td>
                                <td className="py-2.5 pr-3">5</td>
                                <td className="py-2.5">9 points low</td>
                            </tr>
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Claude Opus 5.5, current wording</td>
                                <td className="py-2.5 pr-3">17</td>
                                <td className="py-2.5 pr-3">6</td>
                                <td className="py-2.5">11 points low</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="text-foreground-muted mb-12 text-sm">
                    Treat this as a rough comparison, for three reasons. Gemini read the policies as they stood on 18
                    October and Claude read them on 1 November. The wording above was tuned on 21 of the 40 vendors, so
                    Claude&apos;s 17 flatters it. On the 14 vendors it was not tuned on, Claude got 6 and Gemini 5, and a
                    sample that small cannot tell the two apart. Both models score lower than the answer sheet on
                    average, Claude by a little more.
                </p>

                <h3 className="font-semibold mb-3">Scoring its own maker</h3>
                <p className="text-foreground-muted mb-4 text-sm">
                    Claude is made by Anthropic, and Anthropic&apos;s products are in the directory, just as Google&apos;s
                    were when Gemini did the scoring. On the same test:
                </p>
                <div className="overflow-x-auto mb-4">
                    <table className="w-full text-xs border-collapse text-foreground-muted">
                        <thead>
                            <tr className="border-b border-border text-left text-foreground">
                                <th className="py-2 pr-3 font-medium">Product</th>
                                <th className="py-2 pr-3 font-medium">Answer sheet</th>
                                <th className="py-2 pr-3 font-medium">Gemini Flash</th>
                                <th className="py-2 font-medium">Claude Opus 5.5</th>
                            </tr>
                        </thead>
                        <tbody className="align-top">
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Claude (Free/Pro)</td>
                                <td className="py-2.5 pr-3">80</td>
                                <td className="py-2.5 pr-3">67</td>
                                <td className="py-2.5">64</td>
                            </tr>
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Claude Enterprise</td>
                                <td className="py-2.5 pr-3">97</td>
                                <td className="py-2.5 pr-3">86</td>
                                <td className="py-2.5">83</td>
                            </tr>
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Gemini (Free)</td>
                                <td className="py-2.5 pr-3">65</td>
                                <td className="py-2.5 pr-3">62</td>
                                <td className="py-2.5">64</td>
                            </tr>
                            <tr className="border-b border-border/60">
                                <td className="py-2.5 pr-3">Gemini for Workspace</td>
                                <td className="py-2.5 pr-3">95</td>
                                <td className="py-2.5 pr-3">96</td>
                                <td className="py-2.5">89</td>
                            </tr>
                        </tbody>
                    </table>
                </div>
                <p className="text-foreground-muted mb-12 text-sm">
                    Both models were further below the answer sheet on Anthropic&apos;s products than on
                    Google&apos;s, so neither shows a lean towards its own maker here. Two products each is too few to
                    settle it, and the sheet&apos;s entry for Claude (Free/Pro) is one of those flagged as possibly out
                    of date, so we will keep reporting it.
                </p>

                <h2 className="text-xl font-bold mb-4">What we explicitly don't do</h2>
                <ul className="space-y-3 mb-12 text-sm text-foreground-muted list-disc pl-5">
                    <li><strong>Issue legal advice.</strong> Every assessment is informational and points back to the source policy. Take action on the basis of your own DPO, lawyer, or auditor's review.</li>
                    <li><strong>Hand out badges or certifications.</strong> The Industry filters (health, legal, finance) on the directory are heuristic starting points, not GDPR or HIPAA sign-off.</li>
                    <li><strong>Offer jurisdiction-specific guidance.</strong> We assume UK GDPR / EU GDPR / EU AI Act framing by default. Other jurisdictions need a local check.</li>
                    <li><strong>Cover dimensions outside the six criteria.</strong> Things like model accuracy, output quality, or commercial reliability are not in scope.</li>
                </ul>

                <h2 className="text-xl font-bold mb-4">Think a score is wrong?</h2>
                <p className="text-foreground-muted text-sm mb-3">
                    Three options:
                </p>
                <ul className="space-y-2 mb-6 text-sm text-foreground-muted list-disc pl-5">
                    <li>Click the <strong>Source</strong> links at the foot of any model page to see what we read.</li>
                    <li>Use the feedback form to flag specific issues. We re-scan and correct as needed.</li>
                    <li>The scanner runs weekly anyway, so where it can read the policy, a vendor's update will land within seven days.</li>
                </ul>

                <div className="mt-12 flex flex-wrap gap-3">
                    <Link to="/directory" className="text-sm text-accent-link hover:underline inline-flex items-center gap-1">
                        Browse the directory <ArrowRight size={14} />
                    </Link>
                    <Link to="/about" className="text-sm text-accent-link hover:underline inline-flex items-center gap-1">
                        About PromptPrivacy <ArrowRight size={14} />
                    </Link>
                </div>

                <p className="text-xs text-foreground-muted mt-12 pt-8 border-t border-border">
                    Last updated 23 November 2026. We corrected how this page describes our own test. It used to call
                    the answer sheet hand-verified. It was drafted with an AI assistant and no person has checked it.
                    Earlier, on 21 November 2026: this page began saying which regional version of a policy we read, and
                    the ChatGPT (Free), ChatGPT (Plus/Pro) and DALL-E 3 entries moved to OpenAI&apos;s UK and EEA policy
                    and Antigravity to the UK and EU version of Google&apos;s.
                    Earlier, on 20 November 2026: the scanner began following robots.txt and retrying a refused request
                    once with curl under the same name. Earlier, on 2 November 2026: scoring moved from Google&apos;s gemini-3.8-flash to Anthropic&apos;s
                    claude-opus-5-5, with the levels wording above, and every vendor is read again once. The Gemini
                    web-search baseline we used to run alongside is retired. Earlier changes: scoring moved to
                    gemini-3.7-flash in August, and to gemini-3.8-flash by name in October. Every sub-score has to be
                    backed by a quote we can find in the vendor&apos;s own policy before it will publish. Methodology
                    evolves as we learn what produces the most defensible assessments. Material changes are
                    summarised here with dates.
                </p>
            </div>
        </div>
    );
};

export default Methodology;
