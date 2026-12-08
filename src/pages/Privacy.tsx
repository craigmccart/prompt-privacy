import React from 'react';
import { Link } from 'react-router-dom';
import { reopenConsentBanner } from '../lib/consent';
import { usePageMeta } from '../lib/usePageMeta';

/**
 * Privacy notice.
 *
 * Written to cover UK GDPR / EU GDPR Article 13: who the controller is, what is
 * processed, the lawful basis for each, who else sees it, where it goes, how
 * long it is kept, and how to complain. The Compliance Checker used to ask for
 * a work email before showing results. That was removed, and the stored
 * addresses were deleted. Section 2 below says the same to visitors.
 */
const PrivacyPolicy: React.FC = () => {
    usePageMeta('Privacy Notice', 'What PromptPrivacy processes and why. No accounts, no email addresses, no tracking, and analytics only if you say yes.');

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-prose mx-auto px-4 sm:px-6">
                <p className="section-label mb-3">Privacy</p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-1">Privacy Notice</h1>
                <p className="text-sm text-foreground-muted mb-10">
                    Last updated 10 November 2026. Compliance Checker recommendations and our weekly
                    policy scan now use Anthropic&apos;s Claude API instead of Google&apos;s Gemini API.
                </p>

                <div className="space-y-8 text-sm leading-relaxed text-foreground-muted">
                    <section className="card p-5 rounded-xl">
                        <h2 className="text-base font-semibold text-foreground mb-3">The short version</h2>
                        <p className="mb-3">
                            You do not need an account to use anything here, and we do not ask for your
                            name or email anywhere on the site. We hold no database of users, because there
                            is nothing to put in it.
                        </p>
                        <p>
                            Three things do involve your data: our hosts see your IP address in order to
                            send you a page, page-view analytics run only if you say yes, and anything you
                            type into the Compliance Checker is sent to Anthropic to generate your
                            recommendations. Each of those is set out below.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">1. Who is responsible for your data</h2>
                        <p className="mb-3">
                            PromptPrivacy is run by Craig McCart, a sole trader based in the United Kingdom,
                            trading as PromptPrivacy. That makes him the data controller for the processing
                            described on this page.
                        </p>
                        <p>
                            For anything to do with your data, including the rights in section 7, write to{' '}
                            <a href="mailto:privacy@promptprivacy.com" className="text-accent-link hover:underline">
                                privacy@promptprivacy.com
                            </a>. The site is small enough that this is not a ticketing system, it is a person
                            reading email. We are not required to appoint a Data Protection Officer and have
                            not appointed one.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">2. What we do not collect</h2>
                        <p className="mb-3">
                            Worth stating plainly, because privacy notices usually bury it:
                        </p>
                        <ul className="list-disc pl-5 space-y-1.5">
                            <li>No accounts, logins or passwords.</li>
                            <li>No email addresses. The Compliance Checker used to ask for a work email before showing your results. That has been removed and the stored addresses deleted.</li>
                            <li>No advertising cookies, no cross-site tracking, no data brokers, no profiling.</li>
                            <li>Nothing you type into the site is used to train any AI model, ours or anyone else&apos;s.</li>
                            <li>We never sell or rent data. There is no commercial arrangement under which anyone pays us for information about visitors.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">3. What we do process, and why</h2>

                        <div className="space-y-5">
                            <div>
                                <h3 className="font-medium text-foreground">Server logs (IP address, browser, page requested)</h3>
                                <p className="mt-1">
                                    Any web server has to know where to send a page. Our host, Vercel, records
                                    the usual request data so it can serve the site, absorb traffic spikes and
                                    block abuse. We do not build profiles from these logs and we cannot look up
                                    an individual visitor in them.
                                </p>
                                <p className="mt-1 text-xs">
                                    <strong className="text-foreground-muted">Lawful basis:</strong> legitimate
                                    interests (Article 6(1)(f)) in running a working, secure website. Nobody
                                    reasonably expects a site to operate without this.
                                </p>
                            </div>

                            <div>
                                <h3 className="font-medium text-foreground">Page-view analytics, only with your consent</h3>
                                <p className="mt-1">
                                    If you accept analytics in the cookie banner, Vercel Web Analytics counts
                                    page views so we can see which model entries get read and verify those
                                    first. It sets no cookies and does not follow you to other websites. If you
                                    reject, the analytics script is never loaded at all, which you can confirm
                                    in your browser&apos;s network tab.
                                </p>
                                <p className="mt-1 text-xs">
                                    <strong className="text-foreground-muted">Lawful basis:</strong> consent
                                    (Article 6(1)(a)). Withdraw it whenever you like from{' '}
                                    <button
                                        type="button"
                                        onClick={reopenConsentBanner}
                                        className="text-accent-link hover:underline"
                                    >
                                        cookie settings
                                    </button>{' '}
                                    and it takes effect on the spot.
                                </p>
                            </div>

                            <div>
                                <h3 className="font-medium text-foreground">Compliance Checker answers</h3>
                                <p className="mt-1">
                                    Your answers stay in your browser while you work through the questionnaire.
                                    When you ask for recommendations, the answers you gave and your scores are
                                    sent through our server to Anthropic&apos;s Claude API, which writes the
                                    guidance you see. We do not store the answers, and the PDF is generated on
                                    your own machine rather than on ours.
                                </p>
                                <p className="mt-1">
                                    Anthropic&apos;s commercial terms say it may not train models on what we
                                    send. It deletes API inputs and outputs within 30 days, with exceptions
                                    set out in its{' '}
                                    <a
                                        href="https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data"
                                        className="text-accent-link hover:underline"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        retention policy
                                    </a>
                                    : it keeps inputs and outputs for up to 2 years if its automated safety
                                    systems flag them, and longer where the law requires or to enforce its
                                    usage policy.
                                </p>
                                <p className="mt-1">
                                    The questions ask about your organisation&apos;s practices, not about you.
                                    Even so, please do not type anything confidential or personally
                                    identifying into the free-text fields, for the same reason we would tell
                                    you not to paste it into any other AI tool.
                                </p>
                                <p className="mt-1 text-xs">
                                    <strong className="text-foreground-muted">Lawful basis:</strong> legitimate
                                    interests (Article 6(1)(f)) in providing the tool you asked to use. See our{' '}
                                    <Link to="/ai-transparency" className="text-accent-link hover:underline">
                                        AI transparency statement
                                    </Link>{' '}
                                    for what the model does with it.
                                </p>
                            </div>

                            <div>
                                <h3 className="font-medium text-foreground">Directory data from Supabase</h3>
                                <p className="mt-1">
                                    The model directory is read live from our Supabase database using a
                                    public, read-only key. Your browser talks to Supabase directly, so
                                    Supabase sees your IP address as part of serving that request. The
                                    contents of that database are AI vendors&apos; published privacy policies,
                                    not anything about you.
                                </p>
                                <p className="mt-1 text-xs">
                                    <strong className="text-foreground-muted">Lawful basis:</strong> legitimate
                                    interests (Article 6(1)(f)) in delivering the content you requested.
                                </p>
                            </div>

                            <div>
                                <h3 className="font-medium text-foreground">Things stored in your own browser</h3>
                                <p className="mt-1">
                                    Up to three small values live in your browser&apos;s local storage and are
                                    never sent to us: your cookie choice, a timestamp that stops the PDF button
                                    being triggered repeatedly, and your theme choice if you switch to dark.
                                    Clearing your site data removes them all.{' '}
                                    <Link to="/cookies" className="text-accent-link hover:underline">
                                        Full detail in the cookie policy
                                    </Link>.
                                </p>
                            </div>

                            <div>
                                <h3 className="font-medium text-foreground">Feedback</h3>
                                <p className="mt-1">
                                    The feedback button opens a Google Form on Google&apos;s own domain. Once
                                    you are there you are covered by Google&apos;s privacy policy, not this
                                    one. Nothing is required beyond the feedback itself.
                                </p>
                            </div>
                        </div>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">4. Who else is involved</h2>
                        <p className="mb-3">
                            We use four external services. Each is a processor acting on our instructions,
                            covered by their standard data processing terms:
                        </p>
                        <ul className="list-disc pl-5 space-y-1.5">
                            <li><strong className="text-foreground">Vercel</strong> hosts the site and runs the optional analytics.</li>
                            <li><strong className="text-foreground">Supabase</strong> holds the model directory that your browser reads.</li>
                            <li><strong className="text-foreground">Anthropic (Claude API)</strong> generates Compliance Checker recommendations, and separately reads vendors&apos; published policies for our weekly scan.</li>
                            <li><strong className="text-foreground">GitHub</strong> hosts the source code and runs the weekly scanner. It handles no visitor data.</li>
                        </ul>
                        <p className="mt-3">
                            That is the whole list. If it changes, this page changes with it.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">5. Data leaving the UK and EEA</h2>
                        <p className="mb-3">
                            Our database sits in Supabase&apos;s <strong className="text-foreground">eu-west-3
                            (Paris)</strong> region, so the directory itself is served from inside the EEA.
                        </p>
                        <p>
                            Vercel, Supabase, Anthropic and GitHub are nevertheless US companies and some
                            processing, including support access and the Claude API calls behind the
                            Compliance Checker, happens outside the UK and EEA. Those transfers rely on the
                            UK International Data Transfer Addendum and the EU Standard Contractual Clauses
                            in the providers&apos; terms. Given what actually crosses a border here, an IP
                            address and some questionnaire answers about corporate policy, the exposure is
                            genuinely small, but you are entitled to know it happens.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">6. How long anything is kept</h2>
                        <ul className="list-disc pl-5 space-y-1.5">
                            <li><strong className="text-foreground">Server logs:</strong> retained by Vercel on their standard schedule, roughly 30 days. We do not export or archive them.</li>
                            <li><strong className="text-foreground">Analytics:</strong> aggregate counts only, with no record tied to a person, so there is nothing to delete on request.</li>
                            <li><strong className="text-foreground">Compliance Checker answers:</strong> not retained by us. They exist in your browser during the session and in the API call that generates your recommendations. Anthropic deletes that call within 30 days, or keeps it up to 2 years if its safety systems flag it (section 3).</li>
                            <li><strong className="text-foreground">Browser storage:</strong> stays until you clear it. It is on your device, not ours.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">7. Your rights</h2>
                        <p className="mb-3">
                            Under UK GDPR and EU GDPR you can ask for access to your personal data,
                            correction, erasure, restriction, portability, and you can object to processing
                            based on legitimate interests. Where we rely on consent, you can withdraw it at
                            any time without affecting anything done beforehand.
                        </p>
                        <p className="mb-3">
                            An honest caveat: we hold no account, no email and no identifier for you, so for
                            most requests there is nothing to look up. If you can identify a specific record
                            you believe relates to you, write to{' '}
                            <a href="mailto:privacy@promptprivacy.com" className="text-accent-link hover:underline">
                                privacy@promptprivacy.com
                            </a>{' '}
                            and we will respond within one month. There is no charge.
                        </p>
                        <p>
                            If you are not happy with how we handle it, section 8 explains how to complain.
                        </p>
                    </section>

                    <section id="complaints">
                        <h2 className="text-base font-semibold text-foreground mb-3">8. Complaints</h2>
                        <p className="mb-3">
                            If you are unhappy with how we have handled your personal data, or with how we
                            answered a request, you can complain to us. Email{' '}
                            <a href="mailto:privacy@promptprivacy.com?subject=Complaint" className="text-accent-link hover:underline">
                                privacy@promptprivacy.com
                            </a>{' '}
                            with &ldquo;Complaint&rdquo; in the subject line, and say what happened and what
                            you would like us to do. There is no form to fill in and no particular wording
                            you need to use.
                        </p>
                        <p className="mb-3">
                            We will acknowledge your complaint within 30 days of receiving it, look into it,
                            keep you updated if it takes a while, and tell you the outcome without undue
                            delay. This is the procedure UK data protection law requires of every
                            organisation (section 164A of the Data Protection Act 2018).
                        </p>
                        <p>
                            You can also complain to the Information Commissioner&apos;s Office at any time,
                            whether or not you have complained to us first:{' '}
                            <a href="https://ico.org.uk/make-a-complaint/" target="_blank" rel="noopener noreferrer" className="text-accent-link hover:underline">
                                ico.org.uk/make-a-complaint
                            </a>{' '}
                            or 0303 123 1113. If you are in the EEA, you can complain to your own national
                            supervisory authority.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">9. Automated decisions</h2>
                        <p>
                            Nothing here makes an automated decision that has a legal or similarly
                            significant effect on you under Article 22 of the EU GDPR or Articles 22A to 22D
                            of the UK GDPR. The privacy scores in the directory
                            are assessments of AI vendors&apos; published policies, not of people. The
                            Compliance Checker scores the answers you chose to give about your own
                            organisation, and it is informational rather than a decision made about you.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">10. Children</h2>
                        <p>
                            The site is aimed at people making software and vendor decisions at work. It is
                            not directed at children and we do not knowingly process children&apos;s data.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">11. Changes to this notice</h2>
                        <p>
                            Substantive changes get a new date at the top and a note of what moved. If a
                            change affects something you consented to, the cookie banner will ask again
                            rather than assuming your old answer still stands.
                        </p>
                    </section>

                    <div className="pt-6 border-t border-border flex flex-wrap gap-4 text-xs">
                        <Link to="/cookies" className="text-accent-link hover:underline">Cookie policy</Link>
                        <Link to="/ai-transparency" className="text-accent-link hover:underline">AI transparency</Link>
                        <Link to="/terms" className="text-accent-link hover:underline">Terms</Link>
                        <button type="button" onClick={reopenConsentBanner} className="text-accent-link hover:underline">
                            Cookie settings
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default PrivacyPolicy;
