import type { AIModel } from '../data/models';

export type IndustryPreset = 'health' | 'legal' | 'finance';

export interface IndustryConfig {
    slug: IndustryPreset;
    label: string;
    description: string;
    longDescription: string;
    matches: (m: AIModel) => boolean;
}

const NO_TRAINING_HINTS = [
    'no training',
    'never used to train',
    'is not used to train',
    'does not train',
    'not used for training',
    'zero training',
];

function looksNoTraining(m: AIModel): boolean {
    const policy = (m.training_policy ?? '').toLowerCase();
    return NO_TRAINING_HINTS.some(h => policy.includes(h));
}

function hasEnterpriseEncryption(m: AIModel): boolean {
    const enc = (m.encryption ?? '').toLowerCase();
    return (
        enc.includes('soc 2') ||
        enc.includes('iso 27001') ||
        enc.includes('aes-256') ||
        enc.includes('enterprise')
    );
}

function isReasonableScore(m: AIModel): boolean {
    return (m.privacy_score ?? 0) >= 65;
}

export const INDUSTRY_PRESETS: IndustryConfig[] = [
    {
        slug: 'health',
        label: 'Health',
        description:
            'Vendors with no training on inputs, encryption at rest, and enterprise tooling. A starting point for HIPAA and UK GDPR-sensitive work.',
        longDescription:
            'Health and care providers carry the highest data-protection bar. The list below filters out vendors that train on inputs by default, lack encryption documentation, or only offer a consumer tier. Treat each result as a candidate for a full DPIA, not a green light.',
        matches: (m) => looksNoTraining(m) && hasEnterpriseEncryption(m) && isReasonableScore(m),
    },
    {
        slug: 'legal',
        label: 'Legal',
        description:
            "Enterprise-tier vendors that publish a DPA stance and don't train on customer data. Aligned with SRA outcomes and confidentiality duties.",
        longDescription:
            'Solicitors and in-house legal teams need defensible answers about confidentiality and legal privilege. The filter privileges enterprise tiers, no-training defaults, and explicit safety-for-work language.',
        matches: (m) => {
            const safe = (m.is_it_safe_for_work ?? '').toLowerCase();
            return looksNoTraining(m) && (m.type === 'enterprise' || safe.includes('yes'));
        },
    },
    {
        slug: 'finance',
        label: 'Finance',
        description:
            'Vendors with auditable controls, SOC 2 / ISO 27001 footing, and clear retention policies. Suitable for FCA-regulated environments to evaluate.',
        longDescription:
            'Financial services firms answer to multiple regulators. This list filters for vendors that publish enterprise-grade encryption credentials and explicit retention controls.',
        matches: (m) =>
            hasEnterpriseEncryption(m) &&
            isReasonableScore(m) &&
            (m.user_control ?? '').length > 20,
    },
];

export function getPreset(slug: string | null | undefined): IndustryConfig | undefined {
    if (!slug) return undefined;
    return INDUSTRY_PRESETS.find(p => p.slug === slug);
}

export function applyPreset(models: AIModel[], slug: IndustryPreset): AIModel[] {
    const preset = getPreset(slug);
    if (!preset) return models;
    return models.filter(preset.matches);
}
