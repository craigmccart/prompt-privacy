import React from 'react';
import { Link } from 'react-router-dom';
import { reopenConsentBanner } from '../lib/consent';
import { usePageMeta } from '../lib/usePageMeta';

/**
 * Cookie policy.
 *
 * PECR / ePrivacy requires an accurate account of what is stored on the user's
 * device and what it is for. The old version described "privacy-friendly
 * analytics" in general terms without naming the provider or admitting that
 * analytics loaded whether or not you accepted. Both are fixed.
 */
const CookiePolicy: React.FC = () => {
    usePageMeta('Cookie Policy', 'PromptPrivacy sets no cookies. Up to three values live in your browser and analytics loads only with your consent.');

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-prose mx-auto px-4 sm:px-6">
                <p className="section-label mb-3">Cookie policy</p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-1">Cookie Policy</h1>
                <p className="text-sm text-foreground-muted mb-10">
                    Last updated 10 November 2026. What we store in your browser, and why.
                </p>

                <div className="space-y-8 text-sm leading-relaxed text-foreground-muted">
                    <section className="card p-5 rounded-xl">
                        <p>
                            PromptPrivacy sets no cookies. Not one. Up to three values are kept in your
                            browser&apos;s local storage, all listed below, and none is sent to us or to
                            anyone else. The only third-party script that can run is analytics, and it only
                            runs if you accept it.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">What is stored on your device</h2>

                        <div className="overflow-x-auto">
                            <table className="w-full text-xs border-collapse">
                                <thead>
                                    <tr className="border-b border-border text-left text-foreground">
                                        <th className="py-2 pr-3 font-medium">Key</th>
                                        <th className="py-2 pr-3 font-medium">Type</th>
                                        <th className="py-2 pr-3 font-medium">Purpose</th>
                                        <th className="py-2 font-medium">Lifetime</th>
                                    </tr>
                                </thead>
                                <tbody className="align-top">
                                    <tr className="border-b border-border/60">
                                        <td className="py-2.5 pr-3 font-mono">pp-consent</td>
                                        <td className="py-2.5 pr-3">Local storage</td>
                                        <td className="py-2.5 pr-3">
                                            Remembers whether you accepted or rejected analytics, so we stop
                                            asking. Storing a &quot;no&quot; is the only way to honour it.
                                        </td>
                                        <td className="py-2.5">Until you clear it</td>
                                    </tr>
                                    <tr className="border-b border-border/60">
                                        <td className="py-2.5 pr-3 font-mono">compliance_last_generated</td>
                                        <td className="py-2.5 pr-3">Local storage</td>
                                        <td className="py-2.5 pr-3">
                                            A timestamp of your last PDF export, used to stop the button
                                            firing repeatedly on a double click.
                                        </td>
                                        <td className="py-2.5">Until you clear it</td>
                                    </tr>
                                    <tr className="border-b border-border/60">
                                        <td className="py-2.5 pr-3 font-mono">pp-theme</td>
                                        <td className="py-2.5 pr-3">Local storage</td>
                                        <td className="py-2.5 pr-3">
                                            Remembers that you switched the site to the dark theme. It is
                                            only set when you press the Dark button in the header.
                                        </td>
                                        <td className="py-2.5">Until you switch back to light, or clear it</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>

                        <p className="mt-3">
                            The first two are strictly necessary for the thing you asked for, so under PECR
                            neither needs consent of its own. The theme choice only changes how the site
                            looks, it is only stored when you press the button, and switching back to light
                            removes it. PECR has had an exception for appearance preferences like this since
                            February 2026. None of the three contains anything identifying, and clearing
                            your site data removes them.
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">Analytics, if you allow it</h2>
                        <p className="mb-3">
                            Accepting in the banner loads Vercel Web Analytics, which counts page views so
                            we know which entries people actually read. It is cookieless, it does not follow
                            you to other sites, and it produces aggregate numbers rather than a record of
                            your visit.
                        </p>
                        <p className="mb-3">
                            Reject, and the script is never requested. This is worth saying because it
                            recently was not true: the old banner recorded your choice and then loaded
                            analytics regardless. That was wrong, it has been fixed, and you can verify it
                            yourself by opening your browser&apos;s network tab and reloading with analytics
                            rejected.
                        </p>
                        <p>
                            <button
                                type="button"
                                onClick={reopenConsentBanner}
                                className="btn-secondary text-sm"
                            >
                                Change your choice
                            </button>
                        </p>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">What we never use</h2>
                        <ul className="list-disc pl-5 space-y-1.5">
                            <li>Advertising or retargeting cookies.</li>
                            <li>Cross-site tracking pixels, social widgets or share buttons that phone home.</li>
                            <li>Session recording, heatmaps or anything that watches your cursor.</li>
                            <li>Fingerprinting to work around your cookie choice.</li>
                        </ul>
                    </section>

                    <section>
                        <h2 className="text-base font-semibold text-foreground mb-3">Managing this yourself</h2>
                        <p>
                            Every browser lets you clear site data and block storage per site, and doing so
                            here costs you nothing beyond being asked about analytics again. Global Privacy
                            Control and Do Not Track signals are respected in the sense that analytics stays
                            off until you actively opt in, which is the same outcome.
                        </p>
                    </section>

                    <div className="pt-6 border-t border-border flex flex-wrap gap-4 text-xs">
                        <Link to="/privacy" className="text-accent-link hover:underline">Privacy notice</Link>
                        <Link to="/ai-transparency" className="text-accent-link hover:underline">AI transparency</Link>
                        <Link to="/terms" className="text-accent-link hover:underline">Terms</Link>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default CookiePolicy;
