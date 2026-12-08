/**
 * Compliance Checker recommendations, written by Claude on our server.
 * Calls the server-side /api/recommendations endpoint — the API key
 * never touches the browser.
 */

export interface AIRecommendation {
    id: string;
    title: string;
    description: string;
    priority: 'high' | 'medium' | 'low';
    framework?: string;
    guidanceSteps: string[];
    sources: { label: string; url: string }[];
}

export interface AssessmentData {
    questions: {
        id: string;
        text: string;
        answer: string;
        source?: string;
        frameworks: string[];
    }[];
    selectedFrameworks: string[];
    overallScore: number;
    domainScores: { name: string; score: number }[];
}

/**
 * Generate intelligent recommendations via the server-side API endpoint.
 */
export async function generateAIRecommendations(assessmentData: AssessmentData): Promise<AIRecommendation[]> {
    const gapsIdentified = assessmentData.questions
        .filter(q => {
            const options = ['Yes', 'Full', 'Comprehensive', 'Yes,'];
            return !options.some(opt => q.answer.startsWith(opt));
        })
        .map(q => ({
            question: q.text,
            answer: q.answer,
            source: q.source,
            frameworks: q.frameworks,
        }));

    try {
        const response = await fetch('/api/recommendations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                // Ids, not names: the server names them and limits every tag to these.
                frameworks: assessmentData.selectedFrameworks,
                overallScore: assessmentData.overallScore,
                domainScores: assessmentData.domainScores,
                gapsIdentified: gapsIdentified.slice(0, 10),
            }),
        });

        if (!response.ok) {
            throw new Error(`Recommendations API error: ${response.status}`);
        }

        return await response.json();
    } catch (error) {
        console.error('Error generating AI recommendations:', error);
        return [];
    }
}

/**
 * Fallback static recommendations when AI is unavailable.
 */
export function getStaticRecommendations(triggeredIds: string[]): AIRecommendation[] {
    const staticRecs: Record<string, AIRecommendation> = {
        'REC_DATA_GOVERNANCE': {
            id: 'REC_DATA_GOVERNANCE',
            title: 'Strengthen Data Governance & Privacy Frameworks',
            description: 'Your responses indicate potential gaps in data handling and privacy policies. Consider establishing robust frameworks to ensure compliance with GDPR and HIPAA requirements.',
            priority: 'high',
            framework: 'gdpr',
            guidanceSteps: [
                'Conduct a comprehensive data mapping exercise to identify all personal data flows',
                'Establish clear data governance policies with defined roles and responsibilities',
                'Implement a Data Protection Impact Assessment (DPIA) process for new AI initiatives',
                'Create a vendor assessment framework for third-party AI services',
            ],
            sources: [
                { label: 'ICO Data Protection Guidance', url: 'https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/' },
                { label: 'GDPR Official Text', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32016R0679' },
            ],
        },
        'REC_MODEL_SECURITY': {
            id: 'REC_MODEL_SECURITY',
            title: 'Enhance AI Model Security & Integrity',
            description: 'Concerns regarding AI model security were noted. Consider implementing security assessments and model hardening practices.',
            priority: 'high',
            framework: 'euaiact',
            guidanceSteps: [
                'Conduct a security assessment of all AI systems for adversarial vulnerabilities',
                'Implement input validation and output monitoring for all AI interfaces',
                'Establish a security testing programme including red-teaming exercises',
                'Deploy monitoring for model drift and anomalous behaviour',
            ],
            sources: [
                { label: 'NIST AI Risk Management Framework', url: 'https://www.nist.gov/itl/ai-risk-management-framework' },
                { label: 'EU AI Act Article 15', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32024R1689' },
            ],
        },
        'REC_EU_AI_ACT_PREP': {
            id: 'REC_EU_AI_ACT_PREP',
            title: 'Prepare for EU AI Act Obligations',
            description: 'Formalise your approach to EU AI Act compliance, including risk classification, conformity assessments, and technical documentation.',
            priority: 'high',
            framework: 'euaiact',
            guidanceSteps: [
                'Complete risk classification for all AI systems using Annex III criteria',
                'Develop technical documentation per Annex IV requirements',
                'Establish a quality management system per Article 17',
                'Put AI literacy measures in place for relevant staff, matched to their role (Article 4)',
                'Plan for registration in the EU AI database where required',
            ],
            sources: [
                { label: 'EU AI Act Full Text', url: 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32024R1689' },
                { label: 'EU AI Office Guidance', url: 'https://digital-strategy.ec.europa.eu/en/policies/ai-office' },
            ],
        },
        'REC_HIPAA_ENHANCEMENT': {
            id: 'REC_HIPAA_ENHANCEMENT',
            title: 'Strengthen HIPAA Safeguards',
            description: 'Ensure all AI systems handling PHI have appropriate administrative, physical, and technical safeguards in place.',
            priority: 'high',
            framework: 'hipaa',
            guidanceSteps: [
                'Review and update Business Associate Agreements for all AI vendors processing PHI',
                'Implement encryption for PHI at rest and in transit',
                'Establish minimum necessary access controls for AI systems',
                'Conduct a security risk assessment per the HIPAA Security Rule',
                'Develop incident response procedures for potential PHI breaches',
            ],
            sources: [
                { label: 'HHS HIPAA Security Rule', url: 'https://www.hhs.gov/hipaa/for-professionals/security/index.html' },
                { label: 'HIPAA Privacy Rule', url: 'https://www.hhs.gov/hipaa/for-professionals/privacy/index.html' },
            ],
        },
        'REC_DATA_PROTECTION_ENHANCEMENT': {
            id: 'REC_DATA_PROTECTION_ENHANCEMENT',
            title: 'Enhance Data Protection Practices',
            description: 'Implement data minimisation, purpose limitation, and enhanced security measures for personal data processing.',
            priority: 'high',
            framework: 'gdpr',
            guidanceSteps: [
                'Review lawful basis documentation for all AI processing activities',
                'Implement data minimisation controls in AI data pipelines',
                'Update privacy notices to include AI-specific transparency requirements',
                'Establish processes for handling data subject rights requests related to AI',
            ],
            sources: [
                { label: 'ICO AI Guidance', url: 'https://ico.org.uk/for-organisations/uk-gdpr-guidance-and-resources/artificial-intelligence/' },
                { label: 'EDPB Guidelines on AI', url: 'https://www.edpb.europa.eu/' },
            ],
        },
    };

    return triggeredIds
        .filter(id => staticRecs[id])
        .map(id => staticRecs[id])
        .slice(0, 5);
}
