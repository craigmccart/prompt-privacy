import React, { useState } from 'react';
import { ChevronDown, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../lib/usePageMeta';

interface Guide {
    title: string;
    description: string;
    content: string;
    tips?: string[];
    impactLevel: 'Critical' | 'High' | 'Medium';
}

interface Category {
    title: string;
    description: string;
    guides: Guide[];
}

const GuideCard: React.FC<{ guide: Guide }> = ({ guide }) => {

    const [expanded, setExpanded] = useState(false);

    const impactCls: Record<string, string> = {
        Critical: 'text-score-danger tint-danger',
        High: 'text-score-warning tint-warning',
        Medium: 'text-accent tint-accent',
    };

    return (
        <article className="py-6 first:pt-0">
            <div className="flex items-start justify-between gap-4 mb-2">
                <h3 className="font-semibold">{guide.title}</h3>
                <span className={`${impactCls[guide.impactLevel]} px-2 py-0.5 rounded text-xs font-medium shrink-0`}>
                    {guide.impactLevel}
                </span>
            </div>

            <p className="text-xs text-foreground-muted italic mb-3">{guide.description}</p>

            <p className="text-sm text-foreground-muted leading-relaxed">
                {guide.content}
            </p>

            {guide.tips && guide.tips.length > 0 && (
                <div className="mt-3">
                    <button
                        onClick={() => setExpanded(!expanded)}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-accent-link hover:underline"
                    >
                        <ChevronDown size={14} className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} />
                        {expanded ? 'Hide' : 'Show'} practical tips
                    </button>

                    {expanded && (
                        <ul className="mt-3 space-y-1.5">
                            {guide.tips.map((tip, i) => (
                                <li key={i} className="flex items-start gap-2 text-sm text-foreground-muted">
                                    <span className="mt-2 w-1 h-1 rounded-full bg-accent shrink-0" />
                                    {tip}
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            )}
        </article>
    );
};

const Guides: React.FC = () => {
    usePageMeta('Knowledge Base', 'Plain-English guides to AI privacy: what an opt-out actually covers, how retention claims work, and what to check before approving a tool.');
    const categories: Category[] = [
        {
            title: "Basics of AI Privacy",
            description: "Fundamental concepts every user should know when interacting with LLMs.",
            guides: [
                {
                    title: "What are Prompts?",
                    description: "Learn how your inputs are processed and the difference between system prompts and user inputs.",
                    content: "A 'prompt' is any text, file, or image you send to an AI model. Behind the scenes, these are often combined with 'System Instructions' written by the developer before your message is processed. It's important to know that most AI providers treat both your messages and those system instructions as data inputs that can be logged for safety monitoring, abuse prevention, and service improvement.",
                    tips: [
                        "Assume any prompt you type could be read by a human reviewer - because many providers do conduct human review.",
                        "System prompts are not secret from the AI model itself - it can often reveal them if asked directly.",
                        "Enterprise plans usually separate your data from consumer data pipelines, reducing (but not eliminating) logging.",
                    ],
                    impactLevel: 'High',
                },
                {
                    title: "Transient vs. Persistent Storage",
                    description: "Does the AI remember what you said after the session ends?",
                    content: "Transient processing means your data is used only 'in-flight' - it processes your message and the response is returned, then everything is discarded. Persistent storage means the conversation is saved (usually tied to your account) until you delete it or it expires. Most consumer chat interfaces (ChatGPT, Claude.ai, Gemini) default to persistent storage to enable conversation history. API access typically defaults to zero-retention.",
                    tips: [
                        "Check your account settings for a 'Chat History' or 'Data Controls' toggle - most major providers let you disable this.",
                        "Disabling history doesn't necessarily stop real-time safety monitoring; it just stops the conversation being stored long-term.",
                        "Even after you delete a conversation, backup retention policies may keep copies for 30-90 days.",
                    ],
                    impactLevel: 'High',
                },
                {
                    title: "What 'No Training' Actually Means",
                    description: "Not all opt-outs are equal - understanding the fine print.",
                    content: "When a provider says your data won't be used for training, they typically mean it won't be used to update the model weights (the core AI). But this usually still allows: storing your data for abuse detection, using it for internal analytics, and sharing anonymised insights with researchers. Always read what the opt-out actually covers - 'no training' and 'no data use' are very different claims.",
                    tips: [
                        "Look for the phrase 'zero data retention' specifically - this is stronger than 'no training'.",
                        "Enterprise plans with a signed Data Processing Agreement (DPA) or Business Associate Agreement (BAA) provide legally enforceable protections.",
                        "Review the provider's sub-processor list - their data may be shared with third parties who process it on their behalf.",
                    ],
                    impactLevel: 'Critical',
                },
            ],
        },
        {
            title: "The Fine Print",
            description: "Deep dives into technical policies that matter in practice.",
            guides: [
                {
                    title: "Training vs. Human Review",
                    description: "Understanding how your data is used to 'improve' models.",
                    content: "Training involves feeding your data into machine learning algorithms (like RLHF) to adjust the model's behaviour over time. Human Review involves actual employees or contractors reading your specific prompts to check for safety issues, policy violations, or quality problems. Human review is often the bigger practical privacy risk for sensitive business data - it means a person may directly read what you wrote.",
                    tips: [
                        "OpenAI, Anthropic, and Google all conduct some form of human review for safety - check their policies for the scope.",
                        "If you are in a regulated industry (healthcare, finance, legal), assume human review occurs unless you have a written agreement stating otherwise.",
                        "Consumer tiers typically have broader human review rights than enterprise API tiers.",
                    ],
                    impactLevel: 'Critical',
                },
                {
                    title: "Zero-Retention APIs",
                    description: "Why developers use different terms than consumers.",
                    content: "API-based AI access usually offers 'Zero Retention' or 'No Training' by default, because developers building products need certainty about how customer data is handled. Consumer chat interfaces require manual opt-outs. Zero-retention API plans mean the provider processes your request in memory and discards it - no logs, no storage, no human review of that specific input.",
                    tips: [
                        "If you're building a product that handles sensitive data, use the API tier with zero-retention rather than consumer tools.",
                        "Zero-retention does not mean zero security risk - data is still transmitted over the network.",
                        "Verify zero-retention promises are contractually binding (in their API terms of service), not just marketing.",
                    ],
                    impactLevel: 'High',
                },
                {
                    title: "Data Residency & Jurisdictions",
                    description: "Where your data physically lives - and why it matters legally.",
                    content: "Most AI providers are US companies, which means your data may be processed on US servers subject to US law (including the CLOUD Act). EU GDPR requires that personal data transferred outside the EU has adequate protections. If your organisation processes EU personal data through a US AI provider, you need either Standard Contractual Clauses (SCCs) or a Data Processing Agreement confirming GDPR compliance.",
                    tips: [
                        "Check if your AI provider offers EU data residency or EU-hosted endpoints - some enterprise plans do.",
                        "Standard Contractual Clauses (SCCs) are the most common mechanism for legalising EU-to-US data transfers.",
                        "For healthcare data in the US, ensure the provider will sign a BAA before using it with any PHI.",
                    ],
                    impactLevel: 'High',
                },
            ],
        },
        {
            title: "Best Practices for Users",
            description: "Actionable steps to protect your data day-to-day.",
            guides: [
                {
                    title: "Anonymising Your Data",
                    description: "How to strip PII before hitting 'Send'.",
                    content: "Never include real names, email addresses, API keys, passwords, financial data, or proprietary code in consumer AI tools. Use placeholders to maintain context without exposing real information. This is especially important for contract reviews, customer support drafts, medical questions, and any work involving client information.",
                    tips: [
                        "Replace names: 'John Smith from Acme Corp' -> '[CLIENT_NAME] from [COMPANY]'",
                        "Replace identifiers: account numbers, NI numbers, dates of birth -> '[ID_NUMBER]', '[DOB]'",
                        "Replace code secrets: API keys, database credentials -> '[API_KEY]', '[DB_CONN_STRING]'",
                        "Consider using a local/on-premise AI model for highly sensitive tasks.",
                    ],
                    impactLevel: 'Critical',
                },
                {
                    title: "The 'Hallway Test' for AI",
                    description: "A simple rule of thumb that works every time.",
                    content: "If you wouldn't shout the information in a crowded office hallway, don't paste it into a consumer AI chat. Always assume your prompt could be read by someone at the AI company - because it genuinely might be. For anything you'd put in a confidential email, use a zero-retention enterprise plan, a local model, or simply don't use AI for that task.",
                    tips: [
                        "Customer names and details: apply the hallway test.",
                        "Financial forecasts or unreleased product plans: apply the hallway test.",
                        "Medical queries about real patients: apply the hallway test AND check your legal obligations.",
                        "Internal HR matters: apply the hallway test.",
                    ],
                    impactLevel: 'High',
                },
            ],
        },
        {
            title: "For Compliance & Legal Teams",
            description: "What your organisation needs in place before deploying AI tools.",
            guides: [
                {
                    title: "Building an AI Inventory",
                    description: "The foundation of every compliance framework - knowing what you're running.",
                    content: "Before you can govern AI use, you need to know what AI your organisation uses. This includes obvious tools (ChatGPT, Copilot, Gemini) and less obvious ones (Grammarly, email auto-complete, customer service bots). The EU AI Act requires organisations to maintain documentation of high-risk AI systems. GDPR requires knowing all third parties who process personal data on your behalf.",
                    tips: [
                        "Start with a survey - ask department heads what AI tools their teams use, including free personal accounts.",
                        "Check your software procurement list and browser extensions - AI is often embedded invisibly.",
                        "For each tool, document: the provider, data types processed, retention period, and whether a DPA exists.",
                        "Review the inventory quarterly - the AI tool landscape changes rapidly.",
                    ],
                    impactLevel: 'Critical',
                },
                {
                    title: "Vendor Due Diligence for AI",
                    description: "What to ask before onboarding a new AI tool.",
                    content: "Before allowing your organisation to use a new AI service with real data, you should verify: whether they will sign a DPA, where data is stored and processed, whether they use your data for training (and how to opt out), their breach notification procedures, and their SOC 2 or ISO 27001 certification status.",
                    tips: [
                        "Request their DPA before any trial - if they won't provide one, that's a red flag.",
                        "Check their Trust Portal or Security page for SOC 2 Type II reports.",
                        "Ask specifically: 'Is our data used to train your models?' and 'What do sub-processors have access to?'",
                        "For healthcare: require a BAA before any use involving patient data.",
                    ],
                    impactLevel: 'Critical',
                },
                {
                    title: "Writing an AI Acceptable Use Policy",
                    description: "A practical starter policy for your team.",
                    content: "An AI Acceptable Use Policy (AUP) tells employees which AI tools are approved, what data they can input, and what outputs require human review before use. Without one, you have no documented basis for enforcement if something goes wrong. A good policy takes less than a day to draft and dramatically reduces liability exposure.",
                    tips: [
                        "Approved tools list: specify exact tools (e.g. 'Microsoft Copilot via M365 subscription') rather than categories.",
                        "Data classification rules: 'Public and internal data only - no customer PII, no confidential documents, no source code.'",
                        "Output review requirement: 'All AI-generated content must be reviewed by a human before external use.'",
                        "Prohibited uses: 'Do not use AI to make final decisions about hiring, performance reviews, or loan applications without human oversight.'",
                    ],
                    impactLevel: 'High',
                },
            ],
        },
    ];

    return (
        <div className="pt-8 pb-16">
            <div className="max-w-content mx-auto px-4 sm:px-6">

                <div className="mb-10">
                    <p className="section-label mb-3">Knowledge base</p>
                    <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">AI Privacy Knowledge Base</h1>
                    <p className="text-foreground-muted mb-4">
                        Practical guides for understanding - and protecting against - what AI tools do with your data.
                    </p>
                    <div className="flex flex-wrap gap-3 text-xs">
                        <span className="text-score-danger tint-danger px-2 py-0.5 rounded font-medium">Critical</span>
                        <span className="text-score-warning tint-warning px-2 py-0.5 rounded font-medium">High</span>
                        <span className="text-accent tint-accent px-2 py-0.5 rounded font-medium">Medium</span>
                    </div>
                </div>

                <div className="space-y-12">
                    {categories.map((category, idx) => (
                        <section key={idx}>
                            <h2 className="text-lg font-bold mb-1">{category.title}</h2>
                            <p className="text-sm text-foreground-muted mb-4">{category.description}</p>

                            <div className="card px-5 divide-y divide-border">
                                {category.guides.map((guide, gIdx) => (
                                    <GuideCard key={gIdx} guide={guide} />
                                ))}
                            </div>
                        </section>
                    ))}
                </div>

                {/* CTA */}
                <div className="mt-12 pt-8 border-t border-border text-center">
                    <p className="text-foreground-muted mb-4 text-sm">
                        Want to check specific models? See how providers like OpenAI, Anthropic, and Google handle your data.
                    </p>
                    <div className="flex flex-wrap gap-3 justify-center">
                        <Link to="/directory" className="btn-primary inline-flex">
                            Browse Directory <ArrowRight size={16} />
                        </Link>
                        <Link to="/compliance-checker" className="btn-secondary inline-flex">
                            Run Compliance Check <ArrowRight size={16} />
                        </Link>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Guides;
