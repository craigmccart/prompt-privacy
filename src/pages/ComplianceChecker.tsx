import React, { useState, useMemo, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, FileText, CheckCircle2, ArrowRight, RotateCcw, ExternalLink, Lightbulb } from 'lucide-react';
// Framework icons removed - using plain text region labels instead
import jsPDF from 'jspdf';
import { trackEvent as track } from '../lib/analytics';
import { generateAIRecommendations, getStaticRecommendations, AIRecommendation } from '../lib/recommendationsService';
import { getSafeUrl, isValidUrl } from '../lib/urlUtils';
import { usePageMeta } from '../lib/usePageMeta';


// ============================================
// CONSTANTS & DATA
// ============================================

// The traffic-light set for the PDF only. jsPDF needs hex and prints on white
// paper, so these are fixed and are not the live tokens.
const SCORE_HEX = { good: '#3db866', warning: '#f4a825', danger: '#e0493e', accent: '#2baba7' } as const;

// On screen the same three colours come from the CSS score tokens, as classes,
// so they are right in light and in dark. A hex copy used to be shared with
// the screen and went stale when the tokens were lightened: the "Priority" tag
// was left at 3.09:1 in dark.
type ScoreTone = 'good' | 'warning' | 'danger';
const SCORE_CLASS: Record<ScoreTone, { text: string; fill: string; tag: string }> = {
    good: { text: 'text-score-good', fill: 'bg-score-good', tag: 'text-score-good tint-good' },
    warning: { text: 'text-score-warning', fill: 'bg-score-warning', tag: 'text-score-warning tint-warning' },
    danger: { text: 'text-score-danger', fill: 'bg-score-danger', tag: 'text-score-danger tint-danger' },
};

// jsPDF's built-in Helvetica only covers Windows-1252. A single character
// outside it (an arrow, a "greater than or equal" sign) makes jsPDF re-encode
// the whole line, which then prints letter-spaced and runs off the page. So the
// symbols a model is likely to write are spelled out before text reaches the
// PDF, and anything else unsupported becomes a question mark.
const PDF_SUBSTITUTES: Record<string, string> = {
    '\u2192': '->', '\u2190': '<-', '\u2194': '<->', '\u21D2': '=>', // arrows
    '\u2265': '>=', '\u2264': '<=', '\u2260': '!=', '\u2248': '~', // comparisons
    '\u2212': '-', '\u2010': '-', '\u2011': '-', // minus sign and hyphens
    '\u202F': ' ', '\u2009': ' ', '\u200B': '', '\uFEFF': '', // narrow and thin spaces, zero-width space, byte order mark
};
// The Windows-1252 characters above U+00FF: curly quotes, dashes, the euro sign and so on.
const CP1252_EXTRAS = '\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178';
const pdfSafe = (text: string): string =>
    Array.from(text, ch => PDF_SUBSTITUTES[ch] ?? (ch.length === 1 && (ch.charCodeAt(0) <= 0xFF || CP1252_EXTRAS.includes(ch)) ? ch : '?')).join('');

// A source link is printed in full and made clickable, so only an absolute
// https URL made of ordinary URL characters is kept. It never goes through
// pdfSafe: a swapped character would print one address and open another.
// Brackets, backslashes and quotes are refused outright. jsPDF 4.2 escapes
// them in the link target, but they delimit PDF strings, and no official
// source needs them, so this does not lean on the library to stay safe.
const pdfLinkUrl = (raw: string | undefined): string | null => {
    const url = raw?.trim() ?? '';
    if (!/^https:\/\/[A-Za-z0-9\-._~:/?#@!$&*+,;=%]+$/.test(url)) return null;
    try {
        return new URL(url).protocol === 'https:' ? url : null;
    } catch {
        return null;
    }
};

const MATURITY_LEVELS = [
    { name: 'Initial', minScore: 0, color: SCORE_HEX.danger, tone: 'danger' as ScoreTone, description: 'Significant compliance gaps exist. Immediate action is recommended to establish foundational controls and policies.' },
    { name: 'Developing', minScore: 21, color: SCORE_HEX.warning, tone: 'warning' as ScoreTone, description: 'Basic policies are emerging, but significant gaps remain. Focus on formalising processes and expanding controls.' },
    { name: 'Defined', minScore: 41, color: SCORE_HEX.warning, tone: 'warning' as ScoreTone, description: 'Compliance processes are formally defined and documented. Consistent implementation across the organisation is the next priority.' },
    { name: 'Managed', minScore: 61, color: SCORE_HEX.good, tone: 'good' as ScoreTone, description: 'Compliance is actively managed with quantitative insights. Proactive monitoring and continuous improvement are in place.' },
    { name: 'Optimising', minScore: 81, color: SCORE_HEX.good, tone: 'good' as ScoreTone, description: 'Compliance practices are mature and continuously optimised. Your organisation demonstrates industry-leading governance.' },
];

// Framework tints are muted, low-saturation categorical hues that sit inside the
// palette (no pure blue-500 or purple) while staying distinguishable. Each is
// a token in src/index.css with a light and a dark value; GDPR uses the accent.
const REGULATORY_FRAMEWORKS = [
    { id: 'gdpr', name: 'GDPR', fullName: 'General Data Protection Regulation', region: 'EU', token: '--accent' },
    { id: 'ukgdpr', name: 'UK GDPR', fullName: 'UK General Data Protection Regulation', region: 'UK', token: '--fw-ukgdpr' },
    { id: 'hipaa', name: 'HIPAA', fullName: 'Health Insurance Portability and Accountability Act', region: 'USA', token: '--fw-hipaa' },
    { id: 'euaiact', name: 'EU AI Act', fullName: 'European Union Artificial Intelligence Act', region: 'EU', token: '--fw-euaiact' },
];

// Mapping of source citations to official documentation URLs
const SOURCE_URLS: Record<string, string> = {
    // EU AI Act sources
    'EU AI Act Article 49 - Registration': 'https://artificialintelligenceact.eu/article/49/',
    'EU AI Act Article 3 - Definitions, Articles 16-27 - Role obligations': 'https://artificialintelligenceact.eu/article/3/',
    'EU AI Act Articles 5-6, Annexes I & III - Risk classification': 'https://artificialintelligenceact.eu/article/6/',
    'EU AI Act Articles 43-48 - Conformity assessment & CE marking': 'https://artificialintelligenceact.eu/article/43/',
    'EU AI Act Article 4 - AI literacy': 'https://artificialintelligenceact.eu/article/4/',
    'EU AI Act Article 11 & Annex IV - Technical documentation': 'https://artificialintelligenceact.eu/article/11/',
    'EU AI Act Article 4 - AI literacy & governance': 'https://artificialintelligenceact.eu/article/4/',
    'EU AI Act Article 14 - Human oversight': 'https://artificialintelligenceact.eu/article/14/',
    'EU AI Act Article 9 - Risk management system': 'https://artificialintelligenceact.eu/article/9/',
    'EU AI Act Article 17 - Quality management system': 'https://artificialintelligenceact.eu/article/17/',
    'EU AI Act Article 73 - Reporting of serious incidents; HIPAA 45 CFR § 164.408': 'https://artificialintelligenceact.eu/article/73/',
    'EU AI Act Article 15 - Accuracy, robustness and cybersecurity': 'https://artificialintelligenceact.eu/article/15/',
    'EU AI Act Article 12 - Record-keeping; HIPAA 45 CFR § 164.312(b)': 'https://artificialintelligenceact.eu/article/12/',
    'HIPAA 45 CFR § 164.308 and the 2025 proposed update; EU AI Act Article 15': 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-C/section-164.308',
    'EU AI Act Article 72 - Post-market monitoring': 'https://artificialintelligenceact.eu/article/72/',
    // Article 50, not 52: 52 was transparency in the 2021 draft, but in the
    // final Act it is the general-purpose AI systemic-risk procedure.
    'EU AI Act Article 50 - Transparency obligations': 'https://artificialintelligenceact.eu/article/50/',
    'EU AI Act Article 50(2) - Marking of synthetic content': 'https://artificialintelligenceact.eu/article/50/',
    'EU AI Act Article 10 - Data governance; GDPR Article 5(1)(a); HHS Section 1557': 'https://artificialintelligenceact.eu/article/10/',
    // GDPR sources
    'GDPR Articles 28-29 - Processor obligations': 'https://gdpr-info.eu/art-28-gdpr/',
    'GDPR Article 6 - Lawfulness of processing': 'https://gdpr-info.eu/art-6-gdpr/',
    'GDPR Article 5(1)(c) - Data minimisation principle': 'https://gdpr-info.eu/art-5-gdpr/',
    'GDPR Article 35 - Data protection impact assessment': 'https://gdpr-info.eu/art-35-gdpr/',
    'GDPR Article 22; UK GDPR Articles 22A-22D - Automated decision-making': 'https://gdpr-info.eu/art-22-gdpr/',
    'GDPR Articles 13-14 - Information to be provided': 'https://gdpr-info.eu/art-13-gdpr/',
    'GDPR Articles 15-21 - Rights of the data subject': 'https://gdpr-info.eu/art-15-gdpr/',
    // HIPAA sources
    'HIPAA 45 CFR § 164.502(e) - Business associate contracts': 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-E/section-164.502',
    'HIPAA 45 CFR § 164.502(b) - Minimum necessary standard': 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-E/section-164.502',
    'HIPAA 45 CFR § 164.312(a)(2)(iv) & (e)(2)(ii) - Encryption': 'https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-C/section-164.312',
};

// Note: Static recommendations are now in recommendationsService.ts

interface ComplianceArea {
    id: string;
    name: string;
    icon: React.ReactNode;
    description: string;
}

interface Question {
    id: string;
    text: string;
    options: string[];
    info?: string;
    source?: string; // Official regulatory citation
    complianceAreaId: string;
    priority?: 'high' | 'medium' | 'low';
    frameworks?: string[];
    recommendationTriggerId?: string;
    triggerOptionValues?: string[];
}

const questions: Question[] = [
    // ============================================
    // DISCOVERY & INVENTORY
    // ============================================
    {
        id: 'aiInventory',
        text: 'Do you maintain a comprehensive inventory of all AI systems used in your organisation (including third-party and embedded AI)?',
        options: ['Yes, fully documented with risk classifications', 'Partial inventory exists', 'Currently building inventory', 'No formal inventory'],
        info: 'The EU AI Act requires providers to register high-risk AI systems in the EU database. A complete inventory is foundational for compliance across all frameworks.',
        source: 'EU AI Act Article 49 - Registration',
        complianceAreaId: 'discovery',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr', 'hipaa', 'euaiact'],
        recommendationTriggerId: 'REC_DATA_GOVERNANCE',
        triggerOptionValues: ['Partial inventory exists', 'Currently building inventory', 'No formal inventory']
    },
    {
        id: 'thirdPartyAi',
        text: 'For third-party AI services, do you verify their data handling, retention, and model training policies before use?',
        options: ['Yes, formal vendor assessment process', 'Reviewed but not standardised', 'Planning to implement reviews', 'No verification process'],
        info: 'Many AI providers use customer data for training by default. Under GDPR, you remain the data controller and are responsible for third-party compliance.',
        source: 'GDPR Articles 28-29 - Processor obligations',
        complianceAreaId: 'discovery',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr', 'hipaa']
    },
    {
        id: 'aiProviderRole',
        text: 'Have you determined your organisation\'s role for each AI system (e.g., AI Provider, Deployer, Distributor, Importer)?',
        options: ['Yes, roles formally documented', 'Partially determined', 'Under assessment', 'Not determined'],
        info: 'The EU AI Act assigns different obligations based on your role in the AI value chain. Providers have the most extensive requirements.',
        source: 'EU AI Act Article 3 - Definitions, Articles 16-27 - Role obligations',
        complianceAreaId: 'discovery',
        priority: 'high',
        frameworks: ['euaiact']
    },

    // ============================================
    // REGULATORY CLASSIFICATION (EU AI ACT)
    // ============================================
    {
        id: 'euAiActRiskAssessment',
        text: 'Have you assessed whether your AI systems fall under "Prohibited", "High-Risk", "Limited Risk", or "Minimal Risk" categories per the EU AI Act?',
        options: ['Yes, all systems classified', 'Classification in progress', 'Planned but not started', 'Not assessed'],
        info: 'Classification decides which EU AI Act duties apply to you. High-risk uses include employment, education, credit scoring, law enforcement and critical infrastructure; after the Digital Omnibus (Regulation (EU) 2026/1744) their obligations apply from 2 December 2027 (Annex III) or 2 August 2028 (AI in regulated products, Annex I). Prohibited practices such as social scoring and manipulative AI have been banned since 2 February 2025. A further ban, on AI that generates non-consensual intimate imagery or child sexual abuse material, applies from 2 December 2026.',
        source: 'EU AI Act Articles 5-6, Annexes I & III - Risk classification',
        complianceAreaId: 'regulation',
        priority: 'high',
        frameworks: ['euaiact'],
        recommendationTriggerId: 'REC_EU_AI_ACT_PREP',
        triggerOptionValues: ['Classification in progress', 'Planned but not started', 'Not assessed']
    },
    {
        id: 'conformityAssessment',
        text: 'For high-risk AI systems, have you completed or planned the required conformity assessment procedures?',
        options: ['Yes, conformity assessments complete', 'In progress', 'Planned', 'Not applicable or not started'],
        info: 'High-risk AI providers must complete conformity assessments (internal or via notified body), prepare technical documentation, and affix CE marking before placing systems on the EU market.',
        source: 'EU AI Act Articles 43-48 - Conformity assessment & CE marking',
        complianceAreaId: 'regulation',
        priority: 'high',
        frameworks: ['euaiact']
    },
    {
        id: 'aiLiteracy',
        text: 'Have you ensured sufficient AI literacy among staff who develop, deploy, or operate your AI systems?',
        options: ['Yes, formal training programme in place', 'Some training provided', 'Training planned', 'No AI literacy programme'],
        info: 'Since 2 February 2025, providers and deployers must take measures to support AI literacy among staff who operate or use AI systems. The Digital Omnibus clarified in July 2026 that this does not mean guaranteeing a set level for each person, so focus on training matched to each role and keep a record of what you have done.',
        source: 'EU AI Act Article 4 - AI literacy',
        complianceAreaId: 'regulation',
        priority: 'high',
        frameworks: ['euaiact']
    },
    {
        id: 'technicalDocumentation',
        text: 'Do you maintain technical documentation for your AI systems that demonstrates compliance and enables authority assessment?',
        options: ['Yes, comprehensive documentation maintained', 'Partial documentation', 'Documentation in development', 'No formal documentation'],
        info: 'EU AI Act Article 11 and Annex IV require detailed technical documentation for high-risk systems. This includes system design, training data, testing results, and risk management measures. Under Article 18, providers keep it available to the authorities for 10 years.',
        source: 'EU AI Act Article 11 & Annex IV - Technical documentation',
        complianceAreaId: 'regulation',
        priority: 'high',
        frameworks: ['euaiact']
    },

    // ============================================
    // DATA PROTECTION (GDPR/UK GDPR)
    // ============================================
    {
        id: 'lawfulBasis',
        text: 'Do you have a documented lawful basis (e.g., consent, legitimate interest, contractual necessity) for processing personal data through your AI systems?',
        options: ['Yes, documented for all AI processing', 'Partially documented', 'Under review', 'Not documented'],
        info: 'GDPR Article 6 requires a valid lawful basis. For AI processing, consent must be explicit, freely given, and informed. Legitimate interest requires a balancing test.',
        source: 'GDPR Article 6 - Lawfulness of processing',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr'],
        recommendationTriggerId: 'REC_DATA_PROTECTION_ENHANCEMENT',
        triggerOptionValues: ['Partially documented', 'Under review', 'Not documented']
    },
    {
        id: 'dataMinimisation',
        text: 'Do your AI systems adhere to data minimisation principles, collecting only essential personal data?',
        options: ['Yes, strict data minimisation enforced', 'Mostly minimised', 'Improvement needed', 'No minimisation controls'],
        info: 'GDPR Article 5(1)(c) requires data minimisation. AI systems should only process personal data that is strictly necessary for the specific purpose.',
        source: 'GDPR Article 5(1)(c) - Data minimisation principle',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr']
    },
    {
        id: 'dpia',
        text: 'Have you conducted Data Protection Impact Assessments (DPIAs) for AI systems that pose high risks to individuals\' rights?',
        options: ['Yes, DPIAs completed for all high-risk AI', 'Some DPIAs completed', 'DPIAs planned', 'No DPIAs conducted'],
        info: 'DPIAs are mandatory under GDPR Article 35 for processing likely to result in high risk, including profiling, automated decision-making, and large-scale personal data processing.',
        source: 'GDPR Article 35 - Data protection impact assessment',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr']
    },
    {
        id: 'automatedDecisions',
        text: 'For AI systems making automated decisions with legal or significant effects, do you provide human intervention and the right to contest?',
        options: ['Yes, full safeguards in place', 'Partial safeguards in place', 'Safeguards under development', 'No specific safeguards'],
        info: 'EU GDPR Article 22 gives people the right not to be subject to solely automated decisions with legal or similarly significant effects, with narrow exceptions. In the UK, Articles 22A to 22D replaced Article 22 on 5 February 2026: such decisions are allowed, but only with safeguards (telling people, letting them make representations, obtain human intervention and contest the decision), and they stay restricted where special category data is involved. Under both, people need a route to a human and a way to contest.',
        source: 'GDPR Article 22; UK GDPR Articles 22A-22D - Automated decision-making',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr']
    },
    {
        id: 'transparencyNotices',
        text: 'Do your privacy notices clearly explain how AI is used to process personal data, including the logic involved and consequences?',
        options: ['Yes, comprehensive AI transparency', 'Basic information provided', 'Updates in progress', 'No AI-specific disclosures'],
        info: 'GDPR Articles 13-14 require transparency about automated processing, including meaningful information about the logic, significance, and potential consequences for data subjects.',
        source: 'GDPR Articles 13-14 - Information to be provided',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr']
    },

    // ============================================
    // HIPAA COMPLIANCE (Healthcare AI)
    // ============================================
    {
        id: 'hipaaBAA',
        text: 'For AI systems that process Protected Health Information (PHI), do you have Business Associate Agreements (BAAs) with all AI vendors?',
        options: ['Yes, BAAs in place with all vendors', 'BAAs with some vendors', 'Negotiating BAAs', 'No BAAs in place'],
        info: 'HIPAA requires covered entities to have BAAs with any vendor (business associate) that processes PHI. Standard AI vendor terms of service are insufficient.',
        source: 'HIPAA 45 CFR § 164.502(e) - Business associate contracts',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['hipaa'],
        recommendationTriggerId: 'REC_HIPAA_ENHANCEMENT',
        triggerOptionValues: ['BAAs with some vendors', 'Negotiating BAAs', 'No BAAs in place']
    },
    {
        id: 'minimumNecessary',
        text: 'Do your AI systems adhere to the HIPAA "Minimum Necessary" standard, accessing only the PHI required for their intended purpose?',
        options: ['Yes, strict access controls enforced', 'Mostly compliant', 'Controls being implemented', 'No specific controls'],
        info: 'HIPAA\'s minimum necessary rule requires limiting PHI access to what is essential. AI systems must be designed with role-based access and purpose limitation.',
        source: 'HIPAA 45 CFR § 164.502(b) - Minimum necessary standard',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['hipaa']
    },
    {
        id: 'phiEncryption',
        text: 'Is all PHI accessed or generated by your AI systems encrypted both at rest and in transit?',
        options: ['Yes, full encryption implemented', 'Partial encryption', 'Encryption planned', 'No encryption measures'],
        info: 'Under the current HIPAA Security Rule, encrypting ePHI at rest and in transit is an addressable safeguard: you must implement it, or document why an equivalent measure is reasonable and appropriate. A January 2025 proposal would make encryption mandatory, but it is not law yet, and HHS now lists it as a long-term action with final action targeted for July 2027.',
        source: 'HIPAA 45 CFR § 164.312(a)(2)(iv) & (e)(2)(ii) - Encryption',
        complianceAreaId: 'data',
        priority: 'high',
        frameworks: ['hipaa']
    },

    // ============================================
    // GOVERNANCE & OVERSIGHT
    // ============================================
    {
        id: 'aiPolicy',
        text: 'Does your organisation have an enforced Acceptable Use Policy for AI and GenAI tools?',
        options: ['Yes, policy enforced with monitoring', 'Policy exists but loosely enforced', 'Policy in draft', 'No AI policy'],
        info: 'Prevent "shadow AI" by establishing clear guidelines on approved tools, prohibited uses, and data handling requirements for AI across your organisation.',
        source: 'EU AI Act Article 4 - AI literacy & governance',
        complianceAreaId: 'governance',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr', 'hipaa', 'euaiact']
    },
    {
        id: 'humanOversight',
        text: 'Is meaningful human oversight in place for high-risk AI decisions, with authority to override or reject AI outputs?',
        options: ['Yes, mandatory human review with override authority', 'Partial oversight for some systems', 'Minimal oversight', 'Fully automated without oversight'],
        info: 'EU AI Act Article 14 requires human oversight for high-risk systems. This must be meaningful intervention, not just formal sign-off on AI outputs.',
        source: 'EU AI Act Article 14 - Human oversight',
        complianceAreaId: 'governance',
        priority: 'high',
        frameworks: ['euaiact', 'gdpr', 'ukgdpr']
    },
    {
        id: 'riskManagementSystem',
        text: 'Do you have a documented risk management system for AI that identifies, evaluates, and mitigates risks throughout the system lifecycle?',
        options: ['Yes, comprehensive risk management', 'Basic risk assessment conducted', 'Risk management being developed', 'No formal risk management'],
        info: 'EU AI Act Article 9 requires a continuous risk management system for high-risk AI. This includes identifying risks, implementing mitigation measures, and monitoring residual risks.',
        source: 'EU AI Act Article 9 - Risk management system',
        complianceAreaId: 'governance',
        priority: 'high',
        frameworks: ['euaiact']
    },
    {
        id: 'qualityManagement',
        text: 'Do you have a quality management system covering AI development, testing, validation, and post-market monitoring?',
        options: ['Yes, ISO-aligned QMS for AI', 'Partial quality processes', 'Quality processes being developed', 'No formal QMS'],
        info: 'EU AI Act Article 17 requires providers to implement a quality management system. This should cover the entire AI lifecycle from design to deployment and monitoring.',
        source: 'EU AI Act Article 17 - Quality management system',
        complianceAreaId: 'governance',
        priority: 'high',
        frameworks: ['euaiact']
    },
    {
        id: 'incidentReporting',
        text: 'Do you have processes for reporting serious AI incidents to authorities within the required timeframes?',
        options: ['Yes, incident reporting process in place', 'Basic incident tracking', 'Process being developed', 'No incident reporting process'],
        info: 'EU AI Act requires reporting serious incidents to market surveillance authorities within 15 days. HIPAA requires breach notification within 60 days for PHI incidents.',
        source: 'EU AI Act Article 73 - Reporting of serious incidents; HIPAA 45 CFR § 164.408',
        complianceAreaId: 'governance',
        priority: 'high',
        frameworks: ['euaiact', 'hipaa']
    },

    // ============================================
    // SECURITY & MONITORING
    // ============================================
    {
        id: 'securityControls',
        text: 'Are your AI systems protected against adversarial attacks, prompt injection, and data poisoning?',
        options: ['Yes, comprehensive security measures', 'Basic protections in place', 'Security improvements planned', 'No specific AI security measures'],
        info: 'EU AI Act Article 15 requires high-risk AI to be robust against errors and adversarial attacks. Implement input validation, output monitoring, and model security testing.',
        source: 'EU AI Act Article 15 - Accuracy, robustness and cybersecurity',
        complianceAreaId: 'security',
        priority: 'high',
        frameworks: ['euaiact', 'gdpr', 'ukgdpr', 'hipaa'],
        recommendationTriggerId: 'REC_MODEL_SECURITY',
        triggerOptionValues: ['Basic protections in place', 'Security improvements planned', 'No specific AI security measures']
    },
    {
        id: 'auditLogging',
        text: 'Do you maintain automatic, tamper-proof logs of AI system events, inputs, and outputs throughout the system lifecycle?',
        options: ['Yes, comprehensive logging with retention', 'Standard application logs', 'Basic logging only', 'No systematic logging'],
        info: 'EU AI Act Article 12 requires high-risk systems to record events automatically. Article 19 requires providers to keep those logs, where the logs are under their control, for at least six months unless EU or national law sets a different period. HIPAA requires audit controls to track PHI access.',
        source: 'EU AI Act Article 12 - Record-keeping; HIPAA 45 CFR § 164.312(b)',
        complianceAreaId: 'security',
        priority: 'high',
        frameworks: ['hipaa', 'euaiact']
    },
    {
        id: 'vulnerabilityManagement',
        text: 'Do you conduct regular security assessments, vulnerability scanning, and penetration testing on your AI systems?',
        options: ['Yes, regular scheduled assessments', 'Annual assessments', 'Ad-hoc assessments only', 'No security assessments'],
        info: 'The current HIPAA Security Rule requires a risk analysis and periodic evaluation of your safeguards. A January 2025 proposal would add vulnerability scanning every six months and annual penetration testing, but it is not law yet (final action is now targeted for July 2027). EU AI Act Article 15 requires high-risk systems to be resilient against attacks once the high-risk obligations apply, from 2 December 2027 for most.',
        source: 'HIPAA 45 CFR § 164.308 and the 2025 proposed update; EU AI Act Article 15',
        complianceAreaId: 'security',
        priority: 'high',
        frameworks: ['hipaa', 'euaiact']
    },
    {
        id: 'postMarketMonitoring',
        text: 'Do you have post-market monitoring systems to continuously assess AI performance, accuracy, and bias after deployment?',
        options: ['Yes, continuous monitoring in place', 'Periodic monitoring', 'Monitoring being developed', 'No post-deployment monitoring'],
        info: 'EU AI Act Article 72 requires providers to establish post-market monitoring systems proportionate to the AI system\'s risk level and nature.',
        source: 'EU AI Act Article 72 - Post-market monitoring',
        complianceAreaId: 'security',
        priority: 'high',
        frameworks: ['euaiact']
    },

    // ============================================
    // TRANSPARENCY & ETHICS
    // ============================================
    {
        id: 'aiDisclosure',
        text: 'Do you clearly disclose to users when they are interacting with an AI system (e.g., chatbots, AI-generated content)?',
        options: ['Yes, always disclosed clearly', 'Usually disclosed', 'Sometimes disclosed', 'Rarely or never disclosed'],
        info: 'EU AI Act Article 50 requires people to be told when they are interacting with an AI system such as a chatbot, unless it is obvious, and requires deepfakes to be disclosed as artificially generated or manipulated. These duties apply from 2 August 2026.',
        source: 'EU AI Act Article 50 - Transparency obligations',
        complianceAreaId: 'ethics',
        priority: 'high',
        frameworks: ['euaiact', 'gdpr', 'ukgdpr']
    },
    {
        id: 'syntheticContent',
        text: 'Is AI-generated synthetic content (e.g., images, audio, video) labelled or watermarked in a machine-readable format?',
        options: ['Yes, all synthetic content marked', 'Some content marked', 'Process being implemented', 'No marking process'],
        info: 'Under EU AI Act Article 50(2), providers of AI systems that generate synthetic audio, images, video or text must mark the output in a machine-readable format so it can be detected as AI-generated. This has applied since 2 August 2026. For systems placed on the market before that date, the deadline is 2 December 2026.',
        source: 'EU AI Act Article 50(2) - Marking of synthetic content',
        complianceAreaId: 'ethics',
        priority: 'high',
        frameworks: ['euaiact']
    },
    {
        id: 'biasMonitoring',
        text: 'Do you monitor your AI systems for discriminatory outcomes and bias, with processes to mitigate identified issues?',
        options: ['Yes, systematic bias testing and mitigation', 'Some bias monitoring', 'Bias assessment planned', 'No bias monitoring'],
        info: 'GDPR requires fair processing. EU AI Act requires high-risk AI training data to be representative and examined for bias. In the US, the Section 1557 rule (45 CFR 92.210) puts an ongoing duty on covered health programmes to make reasonable efforts to identify, and to mitigate, the risk of discrimination from patient care decision support tools that use race, colour, national origin, sex, age or disability as inputs. That duty has applied since 1 May 2025.',
        source: 'EU AI Act Article 10 - Data governance; GDPR Article 5(1)(a); HHS Section 1557 (45 CFR 92.210)',
        complianceAreaId: 'ethics',
        priority: 'high',
        frameworks: ['euaiact', 'gdpr', 'ukgdpr', 'hipaa']
    },
    {
        id: 'dataSubjectRights',
        text: 'Can individuals exercise their data rights (access, rectification, erasure, objection) in relation to AI processing of their data?',
        options: ['Yes, full rights implementation', 'Most rights supported', 'Limited rights implementation', 'Rights not specifically addressed'],
        info: 'GDPR grants individuals rights to access, correct, delete, and object to processing of their data. These rights apply fully to AI processing and must be operationally supported.',
        source: 'GDPR Articles 15-21 - Rights of the data subject',
        complianceAreaId: 'ethics',
        priority: 'high',
        frameworks: ['gdpr', 'ukgdpr']
    },
];

const complianceAreas: ComplianceArea[] = [
    { id: 'discovery', name: 'Discovery & Inventory', icon: <span className="text-lg">1</span>, description: 'AI landscape & vendor risk.' },
    { id: 'regulation', name: 'Regulatory Classification', icon: <span className="text-lg">2</span>, description: 'EU AI Act Risk Tiers.' },
    { id: 'data', name: 'Data Protection', icon: <span className="text-lg">3</span>, description: 'GDPR & HIPAA data safety.' },
    { id: 'governance', name: 'Governance & Oversight', icon: <span className="text-lg">4</span>, description: 'Policies & Human-in-the-Loop.' },
    { id: 'security', name: 'Security & Monitoring', icon: <span className="text-lg">5</span>, description: 'Input filtering & audit logs.' },
    { id: 'ethics', name: 'Transparency', icon: <span className="text-lg">6</span>, description: 'User disclosure requirements.' },
];

// ============================================
// HELPER FUNCTIONS
// ============================================

const getMaturityLevel = (percentage: number) => {
    for (let i = MATURITY_LEVELS.length - 1; i >= 0; i--) {
        if (percentage >= MATURITY_LEVELS[i].minScore) {
            return { ...MATURITY_LEVELS[i], stageIndex: i };
        }
    }
    return { ...MATURITY_LEVELS[0], stageIndex: 0 };
};

const getDomainInsightStatus = (progress: number) => {
    if (progress >= 67) return { color: SCORE_HEX.good, tone: 'good' as ScoreTone, tag: 'Strong' };
    if (progress >= 34) return { color: SCORE_HEX.warning, tone: 'warning' as ScoreTone, tag: 'Developing' };
    return { color: SCORE_HEX.danger, tone: 'danger' as ScoreTone, tag: 'Priority' };
};

// ============================================
// COMPONENTS
// ============================================

interface ComplianceAreaInsight {
    id: string;
    name: string;
    progress: number;
    icon: React.ReactNode;
}

// ─── Results screen ───────────────────────────────────────────────────────────

interface ResultsScreenProps {
    handleDownloadReport: () => void;
    handleResetAssessment: () => void;
    overallCompletionPercentage: number;
    complianceAreaInsightsData: ComplianceAreaInsight[];
    recommendations: AIRecommendation[];
    selectedFrameworks: string[];
}

const ResultsScreen: React.FC<ResultsScreenProps> = ({
    handleDownloadReport,
    handleResetAssessment,
    overallCompletionPercentage,
    complianceAreaInsightsData,
    recommendations,
    selectedFrameworks,
}) => {

    const currentMaturity = getMaturityLevel(overallCompletionPercentage);

    const scoreColorClass = overallCompletionPercentage >= 80 ? 'text-score-good'
        : overallCompletionPercentage >= 60 ? 'text-score-warning'
        : 'text-score-danger';

    return (
        <div className="max-w-content mx-auto">
            {/* Score header */}
            <div className="card p-6 sm:p-8 mb-6 text-center">
                <p className="text-sm text-foreground-muted mb-1">Your Compliance Score</p>
                <div className={`text-6xl font-bold font-mono my-3 ${scoreColorClass}`}>{overallCompletionPercentage}%</div>
                <p className={`text-sm font-semibold mb-2 ${SCORE_CLASS[currentMaturity.tone].text}`}>{currentMaturity.name} Maturity</p>
                <p className="text-sm text-foreground-muted max-w-xl mx-auto">{currentMaturity.description}</p>

                {/* Maturity scale */}
                <div className="mt-6 max-w-md mx-auto">
                    <div className="flex justify-between text-xs text-foreground-muted mb-1.5">
                        {MATURITY_LEVELS.map(level => <span key={level.name}>{level.name}</span>)}
                    </div>
                    <div className="flex gap-0.5 h-2 rounded overflow-hidden bg-border">
                        {MATURITY_LEVELS.map((level, index) => (
                            <div key={level.name} className={`flex-1 ${index <= currentMaturity.stageIndex ? SCORE_CLASS[level.tone].fill : ''}`} />
                        ))}
                    </div>
                </div>

                {/* Selected frameworks */}
                <div className="mt-6 pt-4 border-t border-border">
                    <p className="text-xs text-foreground-muted mb-2">Frameworks assessed:</p>
                    <div className="flex flex-wrap justify-center gap-2">
                        {selectedFrameworks.map(fwId => {
                            const fw = REGULATORY_FRAMEWORKS.find(f => f.id === fwId);
                            return fw ? (
                                <span key={fw.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-border-strong">
                                    <span className="font-mono text-foreground-muted">{fw.region}</span>
                                    {fw.name}
                                </span>
                            ) : null;
                        })}
                    </div>
                </div>
            </div>

            {/* Domain breakdown */}
            <div className="card p-6 sm:p-8 mb-6">
                <h2 className="font-display text-lg font-bold mb-4">Domain Breakdown</h2>
                <div className="space-y-4">
                    {complianceAreaInsightsData.map((area) => {
                        const status = getDomainInsightStatus(area.progress);
                        return (
                            <div key={area.id}>
                                <div className="flex items-center justify-between mb-1.5">
                                    <span className="text-sm font-medium">{area.name}</span>
                                    <div className="flex items-center gap-2">
                                        <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${SCORE_CLASS[status.tone].tag}`}>{status.tag}</span>
                                        <span className={`text-sm font-mono font-semibold ${SCORE_CLASS[status.tone].text}`}>{area.progress}%</span>
                                    </div>
                                </div>
                                <div className="progress-bar">
                                    <div className={`progress-bar-fill ${SCORE_CLASS[status.tone].fill}`} style={{ width: `${area.progress}%` }} />
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>

            {/* Recommendations */}
            {recommendations.length > 0 && (
                <div className="card p-6 sm:p-8 mb-6">
                    <h2 className="font-display text-lg font-bold mb-1">Recommendations</h2>
                    <p className="text-sm text-foreground-muted mb-5">
                        Personalised guidance based on your assessment responses.
                    </p>
                    <div className="space-y-4">
                        {recommendations.map((rec, index) => {
                            const priorityColor = rec.priority === 'high' ? 'border-score-danger' : rec.priority === 'medium' ? 'border-score-warning' : 'border-accent';
                            const priorityBadge = rec.priority === 'high' ? 'text-score-danger tint-danger' : rec.priority === 'medium' ? 'text-score-warning tint-warning' : 'text-accent tint-accent';

                            return (
                                <div key={rec.id} className={`border-l-2 ${priorityColor} pl-4 py-3`}>
                                    <div className="flex items-start gap-3">
                                        <span className="text-sm font-mono font-bold text-foreground-muted mt-0.5">{index + 1}.</span>
                                        <div className="flex-1">
                                            <div className="flex items-center gap-2 mb-1">
                                                <h3 className="font-semibold text-sm">{rec.title}</h3>
                                                <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${priorityBadge}`}>
                                                    {rec.priority}
                                                </span>
                                            </div>
                                            <p className="text-sm text-foreground-muted mb-3">{rec.description}</p>

                                            {/* Guidance steps */}
                                            {rec.guidanceSteps && rec.guidanceSteps.length > 0 && (
                                                <div className="mb-3">
                                                    <h4 className="text-xs font-semibold uppercase tracking-wide mb-1.5 text-foreground-muted">Action Steps</h4>
                                                    <ol className="space-y-1">
                                                        {rec.guidanceSteps.map((step, stepIdx) => (
                                                            <li key={stepIdx} className="text-sm text-foreground-muted flex items-start gap-2">
                                                                <span className="font-mono text-xs text-accent mt-0.5">{stepIdx + 1}.</span>
                                                                <span>{step}</span>
                                                            </li>
                                                        ))}
                                                    </ol>
                                                </div>
                                            )}

                                            {/* Sources */}
                                            {rec.sources && rec.sources.length > 0 && (
                                                <div className="pt-2 border-t border-border">
                                                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                                                        {rec.sources.filter(source => isValidUrl(source.url)).map((source, srcIdx) => (
                                                            <a
                                                                key={srcIdx}
                                                                href={getSafeUrl(source.url)}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-surface border border-border text-accent-link hover:underline"
                                                            >
                                                                {source.label}
                                                                <ExternalLink size={10} />
                                                            </a>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {rec.framework && (
                                                <span className="inline-block mt-2 text-xs px-2 py-0.5 rounded tint-accent text-accent font-medium">
                                                    {REGULATORY_FRAMEWORKS.find(f => f.id === rec.framework)?.name || rec.framework}
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Actions */}
            <div className="card p-6 sm:p-8 mb-6">
                <h2 className="font-display text-lg font-bold mb-1">Next Steps</h2>
                <p className="text-sm text-foreground-muted mb-4">Download your detailed compliance report or start a new assessment.</p>
                <div className="flex flex-col sm:flex-row gap-3">
                    <button onClick={handleDownloadReport} className="btn-primary flex-1 inline-flex items-center justify-center gap-2">
                        <FileText size={16} />
                        Download PDF Report
                    </button>
                    <button onClick={handleResetAssessment} className="btn-secondary flex-1 inline-flex items-center justify-center gap-2">
                        <RotateCcw size={16} />
                        New Assessment
                    </button>
                </div>
            </div>

            {/* Stay current — no sign-up, because we don't collect email addresses */}
            <section className="card mt-6 mb-6 rounded-xl px-5 py-6 sm:px-6 sm:py-8">
                <p className="section-label mb-2">Stay current</p>
                <h3 className="text-xl sm:text-2xl font-bold tracking-tight mb-2">
                    Track policy changes without giving us your email
                </h3>
                <p className="text-sm text-foreground-muted mb-5 max-w-2xl">
                    Every week we re-scan each vendor whose policy we can read and publish what moved. There is no mailing list to join,
                    because we don&apos;t collect email addresses at all — subscribe to the changes feed instead
                    and the updates come to you without us knowing who you are.
                </p>
                <div className="flex flex-wrap gap-3">
                    <Link to="/changes" className="btn-secondary inline-flex items-center gap-2">
                        Browse recent changes
                        <ArrowRight size={16} />
                    </Link>
                    <a href="/api/changes-rss" className="btn-ghost inline-flex items-center gap-2">
                        RSS feed
                    </a>
                </div>
            </section>

            {/* Feedback CTA */}
            <div className="card p-6 sm:p-8 text-center">
                <h3 className="font-bold mb-1">Was this assessment useful?</h3>
                <p className="text-sm text-foreground-muted mb-4 max-w-md mx-auto">
                    PromptPrivacy is free to use, and its code is public to read. Your feedback helps us improve the questions, recommendations, and frameworks we cover.
                </p>
                <a
                    href="https://forms.gle/N22RjemScvY5JDuM8"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary inline-flex items-center gap-2"
                >
                    Share feedback
                    <ArrowRight size={16} />
                </a>
            </div>
        </div>
    );
};

const ComplianceChecker: React.FC = () => {
    usePageMeta('AI Compliance Checker', 'A free self-assessment against GDPR, UK GDPR, HIPAA and the EU AI Act. No sign-up and no email required.');
    const [currentComplianceAreaId, setCurrentComplianceAreaId] = useState<string>('');
    const [calculatedOverallPercentage, setCalculatedOverallPercentage] = useState(0);
    const [generatedComplianceAreaInsights, setGeneratedComplianceAreaInsights] = useState<ComplianceAreaInsight[]>([]);
    const [answers, setAnswers] = useState<Record<string, string>>({});
    const [showResultsScreen, setShowResultsScreen] = useState(false);
    const [selectedFrameworks, setSelectedFrameworks] = useState<string[]>([]);
    const [expandedInfo, setExpandedInfo] = useState<Record<string, boolean>>({});
    const [isGeneratingReport, setIsGeneratingReport] = useState(false);
    const [loadingPhase, setLoadingPhase] = useState<'calculating' | 'ai'>('calculating');
    const [isAssessmentStarted, setIsAssessmentStarted] = useState(false);
    const [generatedRecommendations, setGeneratedRecommendations] = useState<AIRecommendation[]>([]);
    // Whether that list came from the AI route or the built-in fallback, so the
    // PDF can say which.
    const [recommendationsAreAiWritten, setRecommendationsAreAiWritten] = useState(false);

    // Track impression whenever the results screen becomes visible
    useEffect(() => {
        if (showResultsScreen) {
            track('compliance_results_subscribe_shown');
        }
    }, [showResultsScreen]);


    const handleAnswer = (questionId: string, value: string) => {
        setAnswers(prev => ({ ...prev, [questionId]: value }));
    };

    const toggleInfo = (questionId: string) => {
        setExpandedInfo(prev => ({ ...prev, [questionId]: !prev[questionId] }));
    };

    const toggleFramework = (frameworkId: string) => {
        setSelectedFrameworks(prev =>
            prev.includes(frameworkId)
                ? prev.filter(f => f !== frameworkId)
                : [...prev, frameworkId]
        );
    };

    const filteredQuestions = useMemo(() => {
        if (selectedFrameworks.length === 0) return [];
        return questions.filter(q => {
            if (!q.frameworks || q.frameworks.length === 0) return true;
            return q.frameworks.some(f => selectedFrameworks.includes(f));
        });
    }, [selectedFrameworks]);

    // Optimization: Group questions by area for O(1) lookups instead of O(N) array filtering
    const questionsByArea = useMemo(() => {
        const map = new Map<string, Question[]>();
        filteredQuestions.forEach(q => {
            if (!map.has(q.complianceAreaId)) {
                map.set(q.complianceAreaId, []);
            }
            map.get(q.complianceAreaId)!.push(q);
        });
        return map;
    }, [filteredQuestions]);

    const activeComplianceAreas = useMemo(() => {
        return complianceAreas.filter(area => questionsByArea.has(area.id));
    }, [questionsByArea]);

    const calculateComplianceAreaProgress = (complianceAreaId: string): number => {
        const areaQuestions = questionsByArea.get(complianceAreaId) || [];
        if (areaQuestions.length === 0) return 0;
        let totalScore = 0;
        areaQuestions.forEach(question => {
            const selectedAnswer = answers[question.id];
            if (selectedAnswer) {
                const numOptions = question.options.length;
                const selectedIndex = question.options.indexOf(selectedAnswer);
                if (selectedIndex !== -1 && numOptions > 1) {
                    totalScore += ((numOptions - 1 - selectedIndex) / (numOptions - 1)) * 100;
                } else if (numOptions === 1) {
                    totalScore += 100;
                }
            }
        });
        return Math.round(totalScore / areaQuestions.length);
    };

    const calculatePercentageComplete = (): number => {
        if (filteredQuestions.length === 0) return 0;
        let totalScore = 0;
        filteredQuestions.forEach(question => {
            const selectedAnswer = answers[question.id];
            if (selectedAnswer) {
                const numOptions = question.options.length;
                const selectedIndex = question.options.indexOf(selectedAnswer);
                if (selectedIndex !== -1 && numOptions > 1) {
                    totalScore += ((numOptions - 1 - selectedIndex) / (numOptions - 1)) * 100;
                } else if (numOptions === 1) {
                    totalScore += 100;
                }
            }
        });
        return Math.round(totalScore / filteredQuestions.length);
    };

    const getCurrentComplianceAreaQuestions = () => questionsByArea.get(currentComplianceAreaId) || [];

    const areCurrentComplianceAreaQuestionsAnswered = () => {
        const currentQuestions = getCurrentComplianceAreaQuestions();
        return currentQuestions.length === 0 || currentQuestions.every(q => answers[q.id] && answers[q.id] !== '');
    };

    const isAssessmentComplete = () => {
        if (filteredQuestions.length === 0) return false;
        // Optimization: Avoid O(N*M) nested loops. Iterate over filteredQuestions once and check answers O(1).
        return filteredQuestions.every(q => q.id in answers);
    };

    const handleNextComplianceArea = () => {
        const currentIndex = activeComplianceAreas.findIndex(area => area.id === currentComplianceAreaId);
        if (currentIndex + 1 < activeComplianceAreas.length) {
            setCurrentComplianceAreaId(activeComplianceAreas[currentIndex + 1]?.id);
        }
        window.scrollTo(0, 0);
    };

    const handleStartAssessment = () => {
        if (selectedFrameworks.length === 0) return;
        if (activeComplianceAreas.length > 0) {
            setCurrentComplianceAreaId(activeComplianceAreas[0].id);
        }
        setIsAssessmentStarted(true);
        setAnswers({});
        setShowResultsScreen(false);
        window.scrollTo(0, 0);
    };

    const handleResetAssessment = () => {
        setSelectedFrameworks([]);
        setIsAssessmentStarted(false);
        setCurrentComplianceAreaId('');
        setAnswers({});
        setShowResultsScreen(false);
        setIsGeneratingReport(false);
        window.scrollTo(0, 0);
    };

    const handleFinishAssessment = async () => {
        setIsGeneratingReport(true);

        // Calculate scores first
        const overallScore = calculatePercentageComplete();
        // Only areas that had questions for the chosen frameworks. An area with
        // none scores 0, and used to be reported (and sent to the AI) as a gap.
        const areaInsights = activeComplianceAreas.map(area => ({
            id: area.id,
            name: area.name,
            progress: calculateComplianceAreaProgress(area.id),
            icon: area.icon
        }));

        setCalculatedOverallPercentage(overallScore);
        setGeneratedComplianceAreaInsights(areaInsights);

        // Build assessment data for AI
        const assessmentData = {
            questions: filteredQuestions.map(q => ({
                id: q.id,
                text: q.text,
                answer: answers[q.id] || 'Not answered',
                source: q.source,
                frameworks: q.frameworks || []
            })),
            selectedFrameworks,
            overallScore,
            domainScores: areaInsights.map(a => ({ name: a.name, score: a.progress }))
        };

        // Try the AI recommendations first, fallback to static recommendations
        setLoadingPhase('ai');
        try {
            const aiRecs = await generateAIRecommendations(assessmentData);
            if (aiRecs.length > 0) {
                setGeneratedRecommendations(aiRecs);
                setRecommendationsAreAiWritten(true);
            } else {
                // Fallback to static recommendations
                const triggeredIds: string[] = [];
                questions.forEach(q => {
                    const answer = answers[q.id];
                    let triggerRecommendation = false;
                    if (q.triggerOptionValues && q.triggerOptionValues.includes(answer)) triggerRecommendation = true;
                    else if (!q.triggerOptionValues && q.recommendationTriggerId && answer === q.options[q.options.length - 1]) triggerRecommendation = true;
                    if (q.recommendationTriggerId && triggerRecommendation && !triggeredIds.includes(q.recommendationTriggerId)) {
                        triggeredIds.push(q.recommendationTriggerId);
                    }
                });
                const staticRecs = getStaticRecommendations(triggeredIds);
                setGeneratedRecommendations(staticRecs);
                setRecommendationsAreAiWritten(false);
            }
        } catch (error) {
            console.error('Error generating recommendations:', error);
            // Fallback to static recommendations on error
            const triggeredIds: string[] = [];
            questions.forEach(q => {
                const answer = answers[q.id];
                let triggerRecommendation = false;
                if (q.triggerOptionValues && q.triggerOptionValues.includes(answer)) triggerRecommendation = true;
                else if (!q.triggerOptionValues && q.recommendationTriggerId && answer === q.options[q.options.length - 1]) triggerRecommendation = true;
                if (q.recommendationTriggerId && triggerRecommendation && !triggeredIds.includes(q.recommendationTriggerId)) {
                    triggeredIds.push(q.recommendationTriggerId);
                }
            });
            const staticRecs = getStaticRecommendations(triggeredIds);
            setGeneratedRecommendations(staticRecs);
            setRecommendationsAreAiWritten(false);
        }

        setIsGeneratingReport(false);
        // Results are shown immediately. There is no email gate: asking for a
        // work email to unlock a privacy compliance score was a bad look on a
        // site that grades other people for exactly that kind of trade.
        setShowResultsScreen(true);
        window.scrollTo(0, 0);
    };


    const handleDownloadReport = async () => {
        await generateAndDownloadPDF();
    };

    const generateAndDownloadPDF = async () => {
        // Rate Limiting
        const now = Date.now();
        const lastGenerated = localStorage.getItem('compliance_last_generated');
        if (lastGenerated && now - parseInt(lastGenerated) < 5000) {
            // Rate limited
            return;
        }
        localStorage.setItem('compliance_last_generated', now.toString());
        track('compliance_pdf_downloaded');
        setIsGeneratingReport(true);

        try {
            const doc = new jsPDF();
            const pageWidth = doc.internal.pageSize.width;
            const pageHeight = doc.internal.pageSize.height;
            const margin = 20;
            const contentWidth = pageWidth - (margin * 2);
            let yPos = 25;

            // Helper: Check for new page
            const checkPageBreak = (neededHeight: number) => {
                if (yPos + neededHeight > pageHeight - margin) {
                    doc.addPage();
                    yPos = margin + 10;
                    return true;
                }
                return false;
            };

            // ===== HEADER =====
            doc.setFontSize(18);
            doc.setTextColor(23, 23, 23); // #171717
            doc.setFont('helvetica', 'bold');
            doc.text('PromptPrivacy', margin, yPos + 4);

            // Report metadata (right aligned)
            doc.setFontSize(9);
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(82, 82, 82); // #525252
            // Month in words: 10/11/2026 reads as October to a US reader.
            const reportDate = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
            doc.text(`ASSESSMENT REPORT | ${reportDate}`, pageWidth - margin, yPos, { align: 'right' });

            yPos += 20;

            // Executive Summary Title
            doc.setFontSize(18);
            doc.setTextColor(23, 23, 23);
            doc.text('Executive Summary', margin, yPos);
            yPos += 12;

            // Overall Score Box
            const currentMaturity = getMaturityLevel(calculatedOverallPercentage);
            doc.setFillColor(250, 250, 250); // #fafafa
            doc.setDrawColor(229, 229, 229); // #e5e5e5
            doc.roundedRect(margin, yPos, contentWidth, 45, 3, 3, 'FD');

            doc.setFontSize(32);
            doc.setTextColor(currentMaturity.color);
            doc.text(`${calculatedOverallPercentage}%`, margin + 10, yPos + 20);

            doc.setFontSize(10);
            doc.setTextColor(82, 82, 82);
            doc.text('OVERALL COMPLIANCE SCORE', margin + 10, yPos + 30);

            doc.setFontSize(14);
            doc.setTextColor(currentMaturity.color);
            doc.text(`${currentMaturity.name} Stage`, margin + contentWidth - 10, yPos + 15, { align: 'right' });

            doc.setFontSize(9);
            doc.setTextColor(82, 82, 82);
            const maturityDescLines = doc.splitTextToSize(currentMaturity.description, contentWidth / 2);
            doc.text(maturityDescLines, margin + contentWidth - 10, yPos + 25, { align: 'right' });

            yPos += 55;

            // Frameworks Section
            doc.setFontSize(14);
            doc.setTextColor(23, 23, 23);
            doc.text('Assessment Scope', margin, yPos);
            yPos += 8;

            doc.setFontSize(10);
            doc.setTextColor(82, 82, 82);
            const frameworksText = selectedFrameworks.map(fwId => {
                const fw = REGULATORY_FRAMEWORKS.find(f => f.id === fwId);
                return fw ? fw.fullName : fwId;
            }).join(', ');
            doc.text(`Frameworks analysed: ${frameworksText}`, margin, yPos);

            yPos += 15;

            // Domain Performance Section
            doc.setFontSize(16);
            doc.setTextColor(23, 23, 23);
            doc.text('Domain Performance Analysis', margin, yPos);
            yPos += 10;

            generatedComplianceAreaInsights.forEach((area) => {
                checkPageBreak(15);
                const status = getDomainInsightStatus(area.progress);

                doc.setFontSize(11);
                doc.setFont('helvetica', 'bold');
                doc.setTextColor(23, 23, 23);
                doc.text(area.name, margin, yPos);

                doc.setFontSize(9);
                doc.setTextColor(status.color);
                doc.text(status.tag.toUpperCase(), pageWidth - margin, yPos, { align: 'right' });

                yPos += 5;

                doc.setFillColor(229, 229, 229);
                doc.rect(margin, yPos, contentWidth, 2, 'F');

                doc.setFillColor(status.color);
                doc.rect(margin, yPos, (contentWidth * area.progress) / 100, 2, 'F');

                doc.setFontSize(9);
                doc.setFont('helvetica', 'normal');
                doc.setTextColor(82, 82, 82);
                doc.text(`${area.progress}%`, margin + (contentWidth * area.progress) / 100, yPos + 6, { align: 'center' });

                yPos += 12;
            });

            yPos += 10;

            // Recommendations Section
            if (generatedRecommendations.length > 0) {
                // Room for the heading plus the start of the first recommendation.
                checkPageBreak(45);
                doc.setFontSize(16);
                doc.setTextColor(23, 23, 23);
                doc.text('Priority Compliance Recommendations', margin, yPos);
                yPos += 8;

                // A recommendation with its steps and sources can run past the
                // bottom of a page, so it is written a line at a time. Each line
                // draws its own piece of the priority strip, which keeps the strip
                // unbroken across a page break. Inside this section yPos is the
                // top of the next line, not its baseline.
                const textX = margin + 6;
                const textWidth = contentWidth - 6;
                let stripColor: string = SCORE_HEX.accent;
                const writeLines = (lines: string[], lineHeight: number, x = textX, url?: string) => {
                    lines.forEach((line) => {
                        checkPageBreak(lineHeight);
                        doc.setFillColor(stripColor);
                        doc.rect(margin, yPos, 1.5, lineHeight, 'F');
                        doc.text(line, x, yPos + lineHeight * 0.75);
                        if (url) doc.link(x, yPos, doc.getTextWidth(line), lineHeight, { url });
                        yPos += lineHeight;
                    });
                };

                generatedRecommendations.forEach((rec, i) => {
                    stripColor = rec.priority === 'high' ? SCORE_HEX.danger : rec.priority === 'medium' ? SCORE_HEX.warning : SCORE_HEX.accent;

                    // Font before splitting: splitTextToSize measures with the
                    // current font, and splitting first wrapped recommendation 1
                    // at the section heading's 16pt.
                    doc.setFontSize(10);
                    doc.setFont('helvetica', 'bold');
                    const titleLines: string[] = doc.splitTextToSize(pdfSafe(`${i + 1}. ${rec.title}`), textWidth);
                    // Keep the title with its label and the start of the description.
                    checkPageBreak(titleLines.length * 5 + 5 + 3 * 4.5);
                    doc.setTextColor(23, 23, 23);
                    writeLines(titleLines, 5);

                    // Priority in words: the strip's colour is lost in greyscale.
                    const frameworkName = REGULATORY_FRAMEWORKS.find(f => f.id === rec.framework)?.name;
                    doc.setFontSize(8);
                    doc.setTextColor(82, 82, 82);
                    writeLines([[`${rec.priority} priority`, frameworkName].filter(Boolean).join('  |  ').toUpperCase()], 5);

                    doc.setFontSize(9);
                    doc.setFont('helvetica', 'normal');
                    writeLines(doc.splitTextToSize(pdfSafe(rec.description), textWidth), 4.5);

                    if (rec.guidanceSteps && rec.guidanceSteps.length > 0) {
                        writeLines([''], 2);
                        checkPageBreak(5 + 4.5);
                        doc.setFontSize(8);
                        doc.setFont('helvetica', 'bold');
                        writeLines(['ACTION STEPS'], 5);
                        doc.setFontSize(9);
                        doc.setFont('helvetica', 'normal');
                        rec.guidanceSteps.forEach((step, stepIdx) => {
                            checkPageBreak(4.5);
                            doc.text(`${stepIdx + 1}.`, textX, yPos + 4.5 * 0.75);
                            writeLines(doc.splitTextToSize(pdfSafe(step), textWidth - 6), 4.5, textX + 6);
                        });
                    }

                    // The URL is printed in full so it survives on paper.
                    const sources = (rec.sources ?? []).flatMap(source => {
                        const url = pdfLinkUrl(source.url);
                        return url ? [{ label: source.label, url }] : [];
                    });
                    if (sources.length > 0) {
                        writeLines([''], 2);
                        checkPageBreak(5 + 4);
                        doc.setFontSize(8);
                        doc.setFont('helvetica', 'bold');
                        writeLines(['SOURCES'], 5);
                        doc.setFont('helvetica', 'normal');
                        sources.forEach((source) => {
                            writeLines(doc.splitTextToSize(`${pdfSafe(source.label)}: ${source.url}`, textWidth), 4, textX, source.url);
                        });
                    }

                    yPos += 7;
                });
            }

            // Footer: where the recommendations came from, then the disclaimer
            doc.setFontSize(8);
            doc.setFont('helvetica', 'normal');
            const provenance = recommendationsAreAiWritten
                ? 'The recommendations in this report were written by an AI model (Claude, by Anthropic) from your answers and have not been reviewed by a person. Check each one against the sources listed before acting on it.'
                : "The recommendations in this report are PromptPrivacy's standard guidance, selected from your answers.";
            const disclaimer = "DISCLAIMER: This report is a tool to assist in assessing your organisation's AI compliance readiness. It does not constitute legal advice. PromptPrivacy recommends consulting with a legal professional regarding specific regulatory compliance requirements.";
            const footerLines: string[] = [
                ...(generatedRecommendations.length > 0 ? [...doc.splitTextToSize(provenance, contentWidth), ''] : []),
                ...doc.splitTextToSize(disclaimer, contentWidth),
            ];
            const footerTop = pageHeight - 23 - footerLines.length * 3.3;
            if (yPos > footerTop - 4) doc.addPage();
            yPos = footerTop;
            doc.setDrawColor(229, 229, 229);
            doc.line(margin, yPos, pageWidth - margin, yPos);
            yPos += 8;

            doc.setTextColor(82, 82, 82);
            doc.text(footerLines, margin, yPos);

            doc.save('PromptPrivacy-Compliance-Assessment-Results.pdf');
        } catch (error) {
            console.error("PDF Generation Error", error);
            alert("There was an error generating your report. Please try again.");
        } finally {
            setIsGeneratingReport(false);
        }
    };

    // Optimization: Avoid O(N*M) nested loops by checking answers for each filteredQuestion instead of mapping Object.keys.
    const answeredCount = filteredQuestions.filter(q => q.id in answers).length;
    const totalQuestions = filteredQuestions.length;
    const overallProgress = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 100) : 0;
    const hasStartedAssessment = isAssessmentStarted && Object.keys(answers).length > 0;

    return (
        <div className="max-w-content mx-auto px-4 sm:px-6 pt-8 pb-16">
            {/* Loading Overlay */}
            {isGeneratingReport && (
                <div className="fixed inset-0 bg-surface/90 flex flex-col items-center justify-center z-50">
                    <div className="w-12 h-12 border-4 border-border border-t-accent rounded-full animate-spin mb-4" />
                    {loadingPhase === 'ai' ? (
                        <>
                            <p className="font-semibold">Generating Recommendations...</p>
                            <p className="text-sm text-foreground-muted mt-1">Analysing your gaps and drafting personalised guidance</p>
                        </>
                    ) : (
                        <>
                            <p className="font-semibold">Analysing Your Results...</p>
                            <p className="text-sm text-foreground-muted mt-1">Calculating scores across all compliance areas</p>
                        </>
                    )}
                </div>
            )}

            {/* Header Controls */}
            <div className="flex justify-end mb-6">
                {hasStartedAssessment && !showResultsScreen && (
                    <button onClick={handleResetAssessment} className="btn-ghost text-xs inline-flex items-center gap-1.5">
                        <RotateCcw size={14} />
                        Start Over
                    </button>
                )}
            </div>

            {/* Page Title */}
            {!showResultsScreen && (
                <div className="mb-8">
                    <p className="section-label mb-3">Free self-assessment</p>
                    <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-2">AI Compliance Assessment</h1>
                    <p className="text-foreground-muted">
                        Benchmark your organisation against key AI regulations including the EU AI Act, GDPR, and HIPAA.
                    </p>
                </div>
            )}

            {/* Main Content */}
            {!isAssessmentStarted ? (
                /* Framework Selection */
                <div className="max-w-content mx-auto">
                    <div className="card rounded-lg p-6 sm:p-8 mb-6">
                        <h2 className="font-display text-lg font-bold mb-1">Select Regulatory Frameworks</h2>
                        <p className="text-sm text-foreground-muted mb-6">Choose the compliance frameworks relevant to your organisation.</p>

                        <div className="grid sm:grid-cols-2 gap-3 mb-6">
                            {REGULATORY_FRAMEWORKS.map(fw => {
                                const isSelected = selectedFrameworks.includes(fw.id);
                                return (
                                    <button
                                        key={fw.id}
                                        onClick={() => toggleFramework(fw.id)}
                                        className={`p-4 text-left rounded-lg border-2 transition-colors ${
                                            isSelected
                                                ? 'border-accent bg-accent/[0.06]'
                                                : 'border-border-strong hover:border-foreground-muted'
                                        }`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <span className="text-xs font-mono font-semibold px-1.5 py-0.5 rounded-sm text-foreground-muted bg-foreground/[0.06]">{fw.region}</span>
                                            <div className="flex-1">
                                                <span className="font-semibold text-sm">{fw.name}</span>
                                                <p className="text-xs text-foreground-muted">{fw.fullName}</p>
                                            </div>
                                            <div className={`w-5 h-5 flex items-center justify-center shrink-0 rounded-sm border-2 ${
                                                isSelected ? 'border-accent bg-accent' : 'border-border-strong'
                                            }`}>
                                                {isSelected && <CheckCircle2 size={12} className="text-surface-dim" />}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        <button
                            onClick={handleStartAssessment}
                            disabled={selectedFrameworks.length === 0}
                            className="btn-primary w-full sm:w-auto inline-flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                            Start Assessment
                            <ArrowRight size={16} />
                        </button>
                    </div>

                    {/* What you'll get */}
                    <div className="card rounded-lg p-6 sm:p-8">
                        <h3 className="font-semibold mb-3">What you'll get</h3>
                        <ul className="space-y-2 text-sm text-foreground-muted">
                            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-score-good shrink-0" /> Overall Readiness Score</li>
                            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-score-good shrink-0" /> Area-by-Area Gap Analysis</li>
                            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-score-good shrink-0" /> AI-Powered Recommendations</li>
                            <li className="flex items-center gap-2"><CheckCircle2 size={14} className="text-score-good shrink-0" /> Downloadable PDF Report</li>
                        </ul>
                    </div>
                </div>
            ) : showResultsScreen ? (
                <ResultsScreen
                    handleDownloadReport={handleDownloadReport}
                    handleResetAssessment={handleResetAssessment}
                    overallCompletionPercentage={calculatedOverallPercentage}
                    complianceAreaInsightsData={generatedComplianceAreaInsights}
                    recommendations={generatedRecommendations}
                    selectedFrameworks={selectedFrameworks}
                />
            ) : (
                /* Questionnaire */
                <div className="max-w-content mx-auto">
                    {/* Selected Frameworks Pills */}
                    <div className="mb-4 flex flex-wrap gap-1.5">
                        {selectedFrameworks.map(fwId => {
                            const fw = REGULATORY_FRAMEWORKS.find(f => f.id === fwId);
                            return fw ? (
                                <span key={fw.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-border-strong">
                                    <span className="font-mono text-foreground-muted">{fw.region}</span>
                                    {fw.name}
                                </span>
                            ) : null;
                        })}
                    </div>

                    {/* Domain Tabs */}
                    <div className="flex flex-wrap gap-1 mb-4 border-b border-border pb-3">
                        {activeComplianceAreas.map(area => {
                            const isActive = currentComplianceAreaId === area.id;
                            const areaQuestions = questionsByArea.get(area.id) || [];
                            const areaAnswered = areaQuestions.length > 0 && areaQuestions.every(q => answers[q.id]);
                            const hasQuestions = areaQuestions.length > 0;

                            if (!hasQuestions) return null;

                            return (
                                <button
                                    key={area.id}
                                    onClick={() => setCurrentComplianceAreaId(area.id)}
                                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-sm font-medium transition-colors ${isActive ? 'bg-accent text-surface-dim' : 'text-foreground-muted hover:bg-surface'}`}
                                >
                                    {area.name}
                                    {areaAnswered && <CheckCircle2 size={12} className={isActive ? 'text-surface-dim' : 'text-score-good'} />}
                                </button>
                            );
                        })}
                    </div>

                    {/* Progress Bar */}
                    <div className="mb-6">
                        <div className="flex justify-between text-sm text-foreground-muted mb-1.5">
                            <span>{answeredCount} of {totalQuestions} questions</span>
                            <span className="font-mono font-semibold text-accent">{overallProgress}%</span>
                        </div>
                        <div className="progress-bar">
                            <div className="progress-bar-fill bg-accent" style={{ width: `${overallProgress}%` }} />
                        </div>
                    </div>

                    {/* Questions Card */}
                    <div className="card p-6 sm:p-8">
                        <div className="flex items-center gap-3 mb-6 pb-4 border-b border-border">
                            <span className="w-8 h-8 rounded tint-accent text-accent flex items-center justify-center font-mono font-bold text-sm">
                                {complianceAreas.find(a => a.id === currentComplianceAreaId)?.icon}
                            </span>
                            <div className="flex-1">
                                <h2 className="font-bold">{complianceAreas.find(a => a.id === currentComplianceAreaId)?.name}</h2>
                                <p className="text-sm text-foreground-muted">
                                    {complianceAreas.find(a => a.id === currentComplianceAreaId)?.description}
                                    {' '}
                                    <span className="text-xs">
                                        ({getCurrentComplianceAreaQuestions().length} question{getCurrentComplianceAreaQuestions().length !== 1 ? 's' : ''} for your selected frameworks)
                                    </span>
                                </p>
                            </div>
                        </div>

                        <div className="space-y-6">
                            {getCurrentComplianceAreaQuestions().map((question) => (
                                <div key={question.id} className="py-4 border-b border-border/50 last:border-0">
                                    <h3 className="text-sm font-medium mb-2">{question.text}</h3>

                                    {/* Framework tags and Info Toggle */}
                                    <div className="flex flex-wrap items-center gap-1.5 mb-3">
                                        {question.frameworks && question.frameworks.length > 0 && (
                                            question.frameworks.filter(f => selectedFrameworks.includes(f)).map(fId => {
                                                const fw = REGULATORY_FRAMEWORKS.find(f => f.id === fId);
                                                const token = fw?.token ?? '--fg-muted';
                                                return (
                                                    <span key={fId} className="text-xs px-1.5 py-0.5 rounded font-medium tint-own" style={{ '--tag-colour': `var(${token})` } as React.CSSProperties}>
                                                        {fw?.name}
                                                    </span>
                                                );
                                            })
                                        )}
                                        {question.info && (
                                            <button
                                                onClick={() => toggleInfo(question.id)}
                                                className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded font-medium transition-colors ${expandedInfo[question.id]
                                                    ? 'tint-warning text-score-warning'
                                                    : 'text-foreground-muted hover:text-score-warning'
                                                }`}
                                            >
                                                <Lightbulb size={11} />
                                                Why this matters
                                                <ChevronDown size={11} className={`transition-transform ${expandedInfo[question.id] ? 'rotate-180' : ''}`} />
                                            </button>
                                        )}
                                    </div>

                                    <div className="relative">
                                        <select value={answers[question.id] || ''} onChange={(e) => handleAnswer(question.id, e.target.value)} className="select pr-10">
                                            <option value="">Select your answer...</option>
                                            {question.options.map(option => <option key={option} value={option}>{option}</option>)}
                                        </select>
                                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground-muted pointer-events-none" />
                                    </div>

                                    {/* Expanded Info Panel */}
                                    {expandedInfo[question.id] && (
                                        <div className="mt-3 p-3 rounded bg-surface border border-score-warning/20 text-sm text-foreground-muted leading-relaxed">
                                            {question.info}
                                            {question.source && (
                                                <div className="mt-2 pt-2 border-t border-score-warning/10">
                                                    {isValidUrl(SOURCE_URLS[question.source]) ? (
                                                        <a
                                                            href={getSafeUrl(SOURCE_URLS[question.source])}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 text-xs text-accent-link hover:underline"
                                                        >
                                                            <FileText size={11} />
                                                            {question.source}
                                                            <ExternalLink size={9} />
                                                        </a>
                                                    ) : (
                                                        <span className="text-xs">
                                                            <FileText size={11} className="inline mr-1" />
                                                            {question.source}
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Navigation */}
                        <div className="mt-8 flex justify-end">
                            {isAssessmentComplete() ? (
                                <button onClick={handleFinishAssessment} className="btn-primary inline-flex items-center gap-2">
                                    View Results
                                    <ArrowRight size={16} />
                                </button>
                            ) : (
                                <button onClick={handleNextComplianceArea} disabled={!areCurrentComplianceAreaQuestionsAnswered()} className="btn-primary inline-flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                                    Next Section
                                    <ArrowRight size={16} />
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            )}

        </div>
    );
};

export default ComplianceChecker;
