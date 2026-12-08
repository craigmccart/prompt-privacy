import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { usePageMeta } from '../lib/usePageMeta';

const AboutUs: React.FC = () => {
    usePageMeta('About', 'Why PromptPrivacy exists, who builds it, and what it will and will not tell you about an AI vendor.');

    const [modelCount, setModelCount] = useState<string>('71+');

    useEffect(() => {
        supabase
            .from('models')
            .select('id', { count: 'exact', head: true })
            .then(({ count }) => {
                if (count && count > 0) setModelCount(`${count}+`);
            });
    }, []);

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-prose mx-auto px-4 sm:px-6">

                <p className="section-label mb-3">About</p>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">About PromptPrivacy</h1>
                <p className="text-foreground-muted mb-10">
                    Bringing transparency to how AI handles your data.
                </p>

                {/* Key stats */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-12">
                    {[
                        { number: modelCount, label: 'AI models tracked' },
                        { number: 'Weekly', label: 'Policy updates' },
                        { number: '4', label: 'Frameworks' },
                        { number: '100%', label: 'Independent' },
                    ].map((stat, i) => (
                        <div key={i} className="text-center py-4">
                            <div className="text-2xl font-bold font-mono">{stat.number}</div>
                            <div className="text-xs text-foreground-muted mt-1">{stat.label}</div>
                        </div>
                    ))}
                </div>

                {/* Values */}
                <h2 className="text-lg font-bold mb-4">What we stand for</h2>
                <dl className="space-y-4 mb-12">
                    <div>
                        <dt className="font-semibold">Precision</dt>
                        <dd className="text-sm text-foreground-muted">
                            Every week a scanner reads each vendor's published privacy policy, where the vendor allows it. An AI model scores it, and each score is checked against quotes from that policy.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Independence</dt>
                        <dd className="text-sm text-foreground-muted">
                            We are an independent platform. Our privacy scores are unbiased and based strictly on published policies.
                        </dd>
                    </div>
                    <div>
                        <dt className="font-semibold">Global Reach</dt>
                        <dd className="text-sm text-foreground-muted">
                            From Silicon Valley to the EU and beyond, we track how data sovereignty affects AI users worldwide.
                        </dd>
                    </div>
                </dl>

                {/* The Problem */}
                <h2 className="text-lg font-bold mb-4">The problem we're solving</h2>
                <div className="space-y-4 text-sm text-foreground-muted leading-relaxed mb-12">
                    <p>
                        AI adoption is moving faster than policy education. Companies and individuals are pasting sensitive data into models without knowing if it's being reviewed by humans or used to train future algorithms.
                    </p>
                    <p>
                        This "transparency gap" is the biggest hurdle to safe AI adoption. PromptPrivacy closes that gap with a central, searchable hub of privacy scores, each checked against the vendor's own policy text.
                    </p>
                    <p>
                        We believe that privacy shouldn't be a premium feature - it should be a fundamental expectation.
                    </p>
                </div>

                {/* Contact */}
                <div className="border-t border-border pt-8">
                    <h2 className="text-lg font-bold mb-2">Get in touch</h2>
                    <p className="text-sm text-foreground-muted mb-3">
                        Want to know how we arrive at each privacy score? Read our{' '}
                        <Link to="/methodology" className="text-accent-link hover:underline">methodology</Link>.
                        Have questions about a specific model or want to flag a correction?
                    </p>
                    <a href="mailto:hello@promptprivacy.com" className="btn-primary inline-flex">
                        Contact Us <ArrowRight size={16} />
                    </a>
                </div>
            </div>
        </div>
    );
};

export default AboutUs;
