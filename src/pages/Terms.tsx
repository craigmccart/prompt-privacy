import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../lib/usePageMeta';

const Terms: React.FC = () => {
    usePageMeta('Terms of Use', 'Terms of use for PromptPrivacy.');

    useEffect(() => {
        document.title = 'Terms of Use | PromptPrivacy';
        return () => { document.title = 'PromptPrivacy'; };
    }, []);

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-prose mx-auto px-4 sm:px-6">
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-1">Terms of Use</h1>
                <p className="text-sm text-foreground-muted mb-10">Last updated: 1 July 2026</p>

                <div className="space-y-8 text-sm leading-relaxed text-foreground-muted">
                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">1. Acceptance</h2>
                        <p>
                            By using PromptPrivacy (the "Service") you agree to these Terms. If you do not agree, please do
                            not use the Service.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">2. Informational purpose only</h2>
                        <p>
                            PromptPrivacy provides informational summaries and scores about third-party AI tools' publicly
                            published privacy policies. It is <strong>not legal, compliance, or professional advice</strong>,
                            and it is not a certification, endorsement, or audit of any vendor. Always consult the vendor's
                            own current policy and your own DPO, lawyer, or auditor before making a decision. Every
                            assessment links back to the source policy so you can verify it — see our{' '}
                            <Link to="/methodology" className="text-accent-link hover:underline">methodology</Link>.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">3. Accuracy and AI-generated content</h2>
                        <p>
                            Scores and summaries are generated in part by automated analysis of vendor policies and may be
                            incomplete, out of date, or wrong. Policies change and our scan runs weekly, so there may be a
                            lag. We provide the data "as is" and make no warranty as to its accuracy or completeness. If you
                            believe an assessment is incorrect, please tell us via the feedback link and we will re-check it.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">4. Third-party names and trademarks</h2>
                        <p>
                            Product and company names are the trademarks of their respective owners and are used here for
                            identification and commentary only. Reference to a vendor does not imply any affiliation with,
                            or endorsement by, that vendor.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">5. Limitation of liability</h2>
                        <p>
                            To the fullest extent permitted by law, PromptPrivacy and its operators are not liable for any
                            loss or damage arising from your use of, or reliance on, the Service or its data. Your use of
                            the Service is at your own risk.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">6. Acceptable use</h2>
                        <p>
                            Do not use the Service to break the law, to scrape or overload it in a way that disrupts others,
                            or to misrepresent its output as legal advice or as a vendor's own statement.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">7. Changes</h2>
                        <p>
                            We may update these Terms from time to time. Material changes will be reflected by the "last
                            updated" date above. Continued use after a change means you accept the updated Terms.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">8. Contact</h2>
                        <p>
                            Questions about these Terms? Reach us via the details on our{' '}
                            <Link to="/about" className="text-accent-link hover:underline">About</Link> page.
                        </p>
                    </section>
                </div>
            </div>
        </div>
    );
};

export default Terms;
