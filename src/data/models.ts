
export interface AIModel {
    id?: number;
    name: string;
    provider?: string;
    description: string;
    privacy_score: number;

    // Technical fields (existing)
    data_retention: string;
    training_policy: string;
    encryption?: string;
    user_control?: string;

    // User-friendly fields (new)
    what_happens_to_your_data?: string;      // Plain English explanation
    can_you_opt_out?: string;                // Simple yes/no with context
    opt_out_url?: string;                    // Direct link to opt-out settings
    is_it_safe_for_work?: string;            // Business use recommendation
    uploads_handling?: string;               // What happens to documents/images

    // Metadata
    icon?: string;
    source_url?: string;
    type: 'consumer' | 'enterprise';
    logo_url?: string;
    last_verified?: string;                  // When we last checked the policy (human-readable)
    last_verified_at?: string;               // ISO 8601 timestamp of last verification (preferred)

    // --- Scan health, written by the weekly scanner ---
    /**
     * How the last scan attempt went. Lets the UI explain a stale
     * last_verified date instead of leaving it looking like neglect.
     */
    scrape_status?: 'ok' | 'unchanged' | 'blocked' | 'unverified' | 'failing';
    scrape_status_note?: string;
    scrape_status_at?: string;

    // --- Scoring, written by the weekly scanner ---
    sub_scores?: SubScores;                  // Per-criterion 0-100 the composite is derived from
    sub_score_evidence?: SubScoreEvidence;   // The quote behind each sub-score, and whether we found it
    verification?: ScoreVerification;        // Which anti-hallucination gates ran, and what they saw
}

/** The six criteria the composite privacy_score is a weighted average of. */
export type SubScores = Partial<Record<SubScoreKey, number>>;

export type SubScoreKey =
    | 'training' | 'retention' | 'opt_out' | 'sharing' | 'encryption' | 'tier';

/**
 * Evidence for one sub-score.
 *
 * `status` is the important field. The scanner requires a verbatim quote from
 * the policy before it will let a score move away from neutral:
 *   verified    — the quote was found in the scraped policy; the score stands.
 *   neutral     — the policy said nothing on this criterion, scored 50.
 *   unsupported — the model claimed a score it could not evidence. Reset to 50,
 *                 with `claimed_score` recording what it originally said.
 */
export interface CriterionEvidence {
    score: number;
    claimed_score?: number;
    quote?: string;
    status?: 'verified' | 'neutral' | 'unsupported';
    support?: number;
    /**
     * Which document the quote was found in. Only set for entries scored from
     * more than one document (a product page plus, say, the vendor's DPA), so a
     * reader is pointed at the page the sentence is actually on.
     */
    source_label?: string;
    source_url?: string;
}

export type SubScoreEvidence = Partial<Record<SubScoreKey, CriterionEvidence>>;

/** One document a multi-document entry was scored from. */
export interface VerificationSource {
    label: string;
    url: string;
    role: 'primary' | 'supporting';
    chars?: number;
    truncated?: boolean;
    /** Left out for lack of budget. Recorded so the audit trail is complete. */
    omitted?: boolean;
    sha256?: string;
}

/** Audit record of the verification gates. See backend/verification.py. */
export interface ScoreVerification {
    verified_criteria?: number;
    neutral_criteria?: number;
    unsupported_criteria?: number;
    composite?: number;
    second_pass_composite?: number;
    agreement_delta?: number;
    previous_score?: number;
    drift?: number;
    gate_failed?: string | null;
    confidence?: 'high' | 'medium' | 'low';
    method?: string;
    model?: string;
    gates_version?: number;
    checked_at?: string;
    /** Every document read, for entries scored from more than one. */
    sources?: VerificationSource[];
}

// Logos are files this site serves itself, in public/logos/, named after the
// vendor's domain. A logo_url is always /logos/<file>, never an address on
// another site: a remote picture makes every visitor's browser tell a third
// party which page they are reading, and the Content-Security-Policy in
// vercel.json (img-src 'self' data:) stops the browser loading it.
// Add one with: node scripts/fetch-vendor-logos.mjs <domain>
// An entry with no logo_url shows a letter tile.

export const models: AIModel[] = [
    // --- CONSUMER MODELS (Target: 50+) ---

    // OpenAI
    {
        name: 'ChatGPT (Free)',
        provider: 'OpenAI',
        type: 'consumer',
        description: 'The free version of ChatGPT used by hundreds of millions worldwide.',
        privacy_score: 60,

        // User-friendly explanations
        what_happens_to_your_data: 'Your conversations are saved indefinitely and may be reviewed by OpenAI staff. By default, your chats help train future AI models.',
        can_you_opt_out: 'Yes. Go to Settings > Data Controls and turn off "Improve the model for everyone". Your chats will then be deleted after 30 days.',
        opt_out_url: 'https://chatgpt.com/#settings/DataControls',
        is_it_safe_for_work: 'Not recommended for sensitive business data. Use ChatGPT Enterprise instead for confidential work.',
        uploads_handling: 'Documents and images you upload are processed and may be stored. They could be used to improve AI models unless you opt out.',

        // Technical details
        data_retention: 'Stored indefinitely unless you delete them. If you turn off chat history, chats are deleted after 30 days.',
        training_policy: 'Your conversations are used to train AI by default. You can opt out in Settings > Data Controls.',
        encryption: 'Your data is encrypted when sent to OpenAI and when stored.',
        user_control: 'You can delete individual chats, export your data, or delete your entire account.',

        source_url: 'https://openai.com/policies/privacy-policy',
        logo_url: '/logos/openai.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'ChatGPT (Plus/Pro)',
        provider: 'OpenAI',
        type: 'consumer',
        description: 'Paid subscription with faster responses and access to the latest models.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'While you pay for the service, your chats are still saved and may be used to train AI models by default. Some specific features like "Temporary Chat" offer better privacy.',
        can_you_opt_out: 'Yes. In Settings > Data Controls, turn off "Improve the model for everyone". This prevents your data from being used to train future GPT models.',
        opt_out_url: 'https://chatgpt.com/#settings/DataControls',
        is_it_safe_for_work: 'Risky. Unless you are using ChatGPT Team or Enterprise, OpenAI may use your inputs. Avoid pasting trade secrets or proprietary code.',
        uploads_handling: 'Documents, PDFs, and images you upload are stored. They can be reviewed for safety or used for training unless you opt out.',

        // Technical details
        data_retention: 'Stored indefinitely by default. Temporary chats are deleted after 30 days.',
        training_policy: 'Used to train AI models unless manually opted out in settings.',
        encryption: 'TLS for data in transit; AES-256 for data at rest.',
        user_control: 'Full history deletion, data export, and "Temporary Chat" mode.',

        source_url: 'https://openai.com/policies/privacy-policy',
        logo_url: '/logos/openai.com.png',
        last_verified: 'March 23, 2026'
    },

    // Anthropic
    {
        name: 'Claude (Free/Pro)',
        provider: 'Anthropic',
        type: 'consumer',
        description: 'Anthropic\'s AI assistant, known for being helpful and harmless.',
        privacy_score: 80,

        // User-friendly explanations
        what_happens_to_your_data: 'Your conversations may be used to improve Claude, but Anthropic has strong privacy practices. Data is deleted within 30 days of you removing it.',
        can_you_opt_out: 'Yes. In your account settings, you can opt out of having your data used for training.',
        opt_out_url: 'https://claude.ai/settings',
        is_it_safe_for_work: 'Better than ChatGPT for privacy, but still not recommended for highly sensitive business information. Consider Claude Enterprise.',
        uploads_handling: 'Files are processed to answer your questions. Anthropic has clear policies about not retaining uploads longer than necessary.',

        // Technical details
        data_retention: 'Deleted within 30 days when you remove conversations.',
        training_policy: 'May be used for training unless you opt out. Safety-related content may still be reviewed.',
        encryption: 'Enterprise-grade security (SOC 2 Type II certified).',
        user_control: 'Delete conversations, export data, manage privacy settings.',

        source_url: 'https://www.anthropic.com/legal/privacy',
        logo_url: '/logos/anthropic.com.png',
        last_verified: 'March 23, 2026'
    },

    // Google
    {
        name: 'Gemini (Free)',
        provider: 'Google',
        type: 'consumer',
        description: 'Google\'s free AI assistant, integrated with Google services.',
        privacy_score: 65,

        // User-friendly explanations
        what_happens_to_your_data: 'Google saves your Gemini conversations for up to 18 months. Crucially, human reviewers may read, annotate, and process your chats to improve the service.',
        can_you_opt_out: 'Yes. You can turn off the setting that lets Google use your chat content to train generative AI models in Gemini History, or use temporary chats. However, chats are still reviewed by humans and used for safety and other service improvements, and sending feedback brings back training use of the related chats.',
        opt_out_url: 'https://myactivity.google.com/product/gemini',
        is_it_safe_for_work: 'No. Do not share confidential work info. Human reviewers at Google may see your prompts. Use the Workspace/Enterprise version for privacy.',
        uploads_handling: 'Images, PDFs, and files you upload are attached to your activity and can be reviewed by humans to improve Google\'s AI.',

        // Technical details
        data_retention: '18 months by default (adjustable). Human-reviewed data is kept for up to 3 years separately from your account.',
        training_policy: 'Used for model training and human refinement. Opt-out stops new training but doesn\'t delete old data automatically.',
        encryption: 'Encrypted in transit and at rest via Google standard infrastructure.',
        user_control: 'Auto-delete settings (3, 18, or 36 months) and manual deletion of specific chats.',

        source_url: 'https://support.google.com/gemini/answer/13594961',
        logo_url: '/logos/gemini.google.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Gemini Advanced',
        provider: 'Google',
        type: 'consumer',
        description: 'Google\'s premium AI subscription with access to the most powerful Gemini models.',
        privacy_score: 68,

        // User-friendly explanations
        what_happens_to_your_data: 'Same privacy rules as free Gemini. Your chats are stored and may be seen by human reviewers. Paying doesn\'t improve privacy.',
        can_you_opt_out: 'Yes. You can turn off training on your future chats in your Gemini History settings, or use temporary chats, which are not used for training. Chats you submit feedback on can still be used. Chats are still kept for about 2 months and may be reviewed for safety purposes.',
        opt_out_url: 'https://myactivity.google.com/product/gemini',
        is_it_safe_for_work: 'Not suitable for confidential business use. Humans at Google may review your conversations. Use Gemini for Workspace instead.',
        uploads_handling: 'Files and images are processed and stored in your Google account. They may be reviewed by humans.',

        // Technical details
        data_retention: '18 months default. Human-reviewed content kept up to 3 years.',
        training_policy: 'Used to train AI. Human reviewers may access your chats.',
        encryption: 'Google standard encryption.',
        user_control: 'Manage via My Activity dashboard.',

        source_url: 'https://support.google.com/gemini/answer/13594961',
        logo_url: '/logos/gemini.google.com.png',
        last_verified: 'March 23, 2026'
    },

    // Microsoft
    {
        name: 'Microsoft Copilot',
        provider: 'Microsoft',
        type: 'consumer',
        description: 'Microsoft\'s AI assistant built into Windows, Edge, and Bing.',
        privacy_score: 70,

        // User-friendly explanations
        what_happens_to_your_data: 'Conversations are saved to your Microsoft account. Microsoft uses this data to answer your prompts and, in some cases, to refine their AI models.',
        can_you_opt_out: 'Yes. You can clear your chat history in the Copilot settings or use "InPrivate" browsing to prevent chats from being saved.',
        opt_out_url: 'https://account.microsoft.com/privacy/',
        is_it_safe_for_work: 'The consumer version is not private enough for company secrets. Use the "protected" Copilot (for M365) which offers commercial data protection.',
        uploads_handling: 'Images and documents uploaded are processed to provide answers. Microsoft claims data is not used to train models in "Protected" mode, but free mode is less strict.',

        // Technical details
        data_retention: 'Stored in your Microsoft Account history. Deleted when you clear your Bing search/chat history.',
        training_policy: 'Conversations may be used for service improvement and model training depending on region and subscription.',
        encryption: 'Microsoft 365 standard encryption (TLS/SSL).',
        user_control: 'Microsoft Privacy Dashboard allows viewing and deleting all search and chat data.',

        source_url: 'https://privacy.microsoft.com/en-us/privacystatement',
        logo_url: '/logos/microsoft.com.png',
        last_verified: 'March 23, 2026'
    },

    // xAI
    {
        name: 'Grok',
        provider: 'xAI',
        type: 'consumer',
        description: 'Real-time AI integrated with X/Twitter.',
        privacy_score: 40,

        // User-friendly explanations
        what_happens_to_your_data: 'Your interactions with Grok are saved and used by xAI and X to train its models by default. Grok also has access to your public X posts.',
        can_you_opt_out: 'Yes, but it is buried. Go to X Settings > Privacy and safety > Grok and uncheck the data sharing box.',
        opt_out_url: 'https://x.com/settings/grok_data_sharing',
        is_it_safe_for_work: 'No. The privacy policy is very broad, and data is aggressively used for training. Avoid for any professional or private context.',
        uploads_handling: 'Any data or links you share with Grok are processed and potentially used to refine future xAI models.',

        // Technical details
        data_retention: 'Conversations are stored until deleted; deleted chats remain on servers for up to 30 days. Metadata kept for legal/security needs.',
        training_policy: 'Trained on your X posts, interactions, and results by default. Uses Reinforcement Learning (RLHF).',
        encryption: 'TLS for data in transit; AES-256 for data at rest.',
        user_control: 'Opt-out available via X Settings > Privacy > Grok. History can be cleared at any time or account deleted.',

        source_url: 'https://x.ai/privacy',
        logo_url: '/logos/x.com.png',
        last_verified: 'March 23, 2026'
    },

    // Meta
    {
        name: 'Meta AI',
        provider: 'Meta',
        type: 'consumer',
        description: 'AI assistant built on Llama, integrated with Instagram, WhatsApp, and Messenger.',
        privacy_score: 55,

        // User-friendly explanations
        what_happens_to_your_data: 'Conversations with Meta AI are used to train their massive Llama models. Meta uses your inputs and images to "personalize" ads and services across their apps.',
        can_you_opt_out: 'Limited. Users in the EU/UK have more rights to object to training. In other regions, opt-out is difficult or non-existent for AI training.',
        opt_out_url: 'https://www.facebook.com/privacy/genai',
        is_it_safe_for_work: 'Strongly discouraged. Meta aggressively uses generative AI data to fuel its advertising and model development business.',
        uploads_handling: 'Images you generate or share with the AI are stored and used to improve Meta\'s computer vision and generative models.',

        // Technical details
        data_retention: 'Retained as per Meta Global Data Policy; usually kept until account deletion or service need ends.',
        training_policy: 'May use conversations and generated images to improve AI products like Llama.',
        encryption: 'Standard Meta platform encryption; not necessarily end-to-end for AI chats.',
        user_control: 'Privacy Center controls for the underlying platforms (FB/IG/WA).',

        source_url: 'https://www.facebook.com/privacy/genai',
        logo_url: '/logos/meta.com.jpg'
    },

    // Search & Chatbots
    {
        name: 'Perplexity',
        provider: 'Perplexity',
        type: 'consumer',
        description: 'AI Search engine (Free & Pro).',
        privacy_score: 72,

        // User-friendly explanations
        what_happens_to_your_data: 'Your search queries and threads are saved to your account history. Perplexity may use data to improve search relevance unless you opt out.',
        can_you_opt_out: 'Yes. You can disable "AI Data Retention" in your account settings to stop training on your searches.',
        opt_out_url: 'https://www.perplexity.ai/settings',
        is_it_safe_for_work: 'Generally safe for research, but avoid inputting PII or confidential trade secrets in the standard version.',
        uploads_handling: 'Files uploaded for analysis are processed and may be stored as part of your thread history.',

        // Technical details
        data_retention: 'Search history retained; can be deleted by user',
        training_policy: 'May use data for model improvement (opt-out in settings)',
        encryption: 'Standard TLS encryption',
        user_control: 'Incognito mode, search history deletion, account controls',
        source_url: 'https://www.perplexity.ai/hub/legal/privacy-policy',
        logo_url: '/logos/perplexity.com.png'
    },
    {
        name: 'You.com',
        provider: 'You.com',
        type: 'consumer',
        description: 'AI search assistant with multiple model options.',
        privacy_score: 70,

        // User-friendly explanations
        what_happens_to_your_data: 'You.com saves your searches and chat history to provide a personalised experience. They perform search queries on your behalf but claim to protect your identity from third-party sites.',
        can_you_opt_out: 'Yes. You can use Private Mode which doesn\'t save searches to your profile, though some telemetry is still collected for service stability.',
        opt_out_url: 'https://you.com/legal/privacy',
        is_it_safe_for_work: 'Acceptable for research, but use Private Mode for any sensitive searches. Avoid uploading confidential documents in standard threads.',
        uploads_handling: 'Uploaded documents are processed and integrated into your AI threads. They are stored until you delete the thread.',

        // Technical details
        data_retention: 'Search and chat data is retained until deleted by the user or account closure.',
        training_policy: 'Usage data and interactions may be used to improve the service; no explicit training of LLMs on private user data.',
        encryption: 'Standard TLS encryption for data in transit.',
        user_control: 'Private search mode, history deletion, and data download options.',

        source_url: 'https://you.com/legal/privacy',
        logo_url: '/logos/you.com.png'
    },
    {
        name: 'Poe',
        provider: 'Quora',
        type: 'consumer',
        description: 'Aggregator for multiple AI models.',
        privacy_score: 65,

        // User-friendly explanations
        what_happens_to_your_data: 'Poe saves your messages and shares them with the company that created the model you are using (like OpenAI or Anthropic). Your data is subject to both Poe\'s and the model provider\'s policies.',
        can_you_opt_out: 'Limited. You can delete your chat history, but the underlying model providers may have already processed or stored your data.',
        opt_out_url: 'https://poe.com/settings',
        is_it_safe_for_work: 'No. Since your data travels through multiple companies, it\'s much harder to control. Avoid for any professional or sensitive work.',
        uploads_handling: 'Documents you upload are stored and sent to external model providers for analysis.',

        // Technical details
        data_retention: 'Messages are stored indefinitely in your Poe account history.',
        training_policy: 'Varies by model. Poe may use data for improvement; model providers (OpenAI, etc.) may also use it according to their terms.',
        encryption: 'TLS encryption for communication.',
        user_control: 'Ability to delete specific messages or entire chat histories.',

        source_url: 'https://poe.com/privacy',
        logo_url: '/logos/poe.com.png'
    },
    {
        name: 'Brave Leo',
        provider: 'Brave',
        type: 'consumer',
        description: 'Privacy-focused browser AI assistant.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Excellent privacy. Your chats are not saved once you close the session. Brave uses an anonymising proxy so that model providers don\'t even know your IP address.',
        can_you_opt_out: 'You don\'t need to - the system is designed to not track you from the start. No chat history is saved by default.',
        opt_out_url: 'https://brave.com/leo-privacy/',
        is_it_safe_for_work: 'Yes. One of the few AI assistants safe for general research at work. However, avoid sharing extreme trade secrets just in case.',
        uploads_handling: 'Not currently designed for large file uploads, keeping the data footprint minimal.',

        // Technical details
        data_retention: 'Immediate deletion of chat data on session close. No account-linked history.',
        training_policy: 'Strictly no training on user prompts or data.',
        encryption: 'Anonymising proxy and TLS encryption.',
        user_control: 'Full local control; no data is stored to be managed remotely.',

        source_url: 'https://brave.com/leo-privacy/',
        logo_url: '/logos/brave.com.png'
    },
    {
        name: 'DuckDuckGo AI Chat',
        provider: 'DuckDuckGo',
        type: 'consumer',
        description: 'Private AI chat interface with multiple models.',
        privacy_score: 96,

        // User-friendly explanations
        what_happens_to_your_data: 'High privacy. DuckDuckGo removes your personal details before sending chats to AI providers (like Anthropic). Messages are deleted entirely within 30 days.',
        can_you_opt_out: 'Opt-out is built-in. Conversations are not used to train models, and history is not saved across sessions.',
        opt_out_url: 'https://duckduckgo.com/duckduckgo-help-pages/duckai/',
        is_it_safe_for_work: 'Yes. Safe for work tasks as data is anonymised and not used to train AI.',
        uploads_handling: 'Currently focuses on text interactions, ensuring no file-based data leaks.',

        // Technical details
        data_retention: '30-day temporary storage for safety (anonymised), then permanent deletion.',
        training_policy: 'Contractually prohibited model providers from training on user chats.',
        encryption: 'TLS encryption for all traffic.',
        user_control: 'History is not saved; "Fire" button clears local metadata.',

        source_url: 'https://duckduckgo.com/duckduckgo-help-pages/duckai/',
        logo_url: '/logos/duckduckgo.com.png'
    },

    // HeyGen
    {
        name: 'HeyGen',
        provider: 'HeyGen',
        type: 'consumer',
        description: 'AI video generation platform that creates talking-head videos using AI avatars, including personalised video cloning from user-uploaded footage.',
        privacy_score: 40,
        what_happens_to_your_data: 'HeyGen processes video and audio you upload to create AI avatars. Your likeness data, voice samples, and generated videos are stored on HeyGen\'s servers.',
        can_you_opt_out: 'You can delete your account and request data deletion. Custom avatar data can be deleted from the dashboard. HeyGen does not offer a selective opt-out from processing — deletion is all-or-nothing.',
        is_it_safe_for_work: 'Not suitable for creating videos using real employees\' likenesses without explicit written consent. Biometric data processing for AI avatar creation is a high-risk DPIA trigger under GDPR. Legal review recommended before enterprise deployment.',
        uploads_handling: 'Video uploads, audio samples, and generated outputs are stored in HeyGen\'s cloud. Custom avatar training data is retained until manually deleted by the user.',
        data_retention: 'Generated videos and uploaded assets retained until deletion. HeyGen does not publish a maximum retention period.',
        training_policy: 'Not disclosed in published policy',
        encryption: 'Data encrypted in transit. At-rest encryption not explicitly confirmed in published policy.',
        user_control: 'Users can delete generated videos, uploaded assets, and custom avatars via the dashboard. Full account deletion available on request.',
        source_url: 'https://www.heygen.com/privacy-policy',
        logo_url: '/logos/heygen.com.png',
        last_verified: 'April 20, 2026',
    },

    {
        name: 'HuggingChat',
        provider: 'Hugging Face',
        type: 'consumer',
        description: 'Open source chat interface with multiple models.',
        privacy_score: 85,

        // User-friendly explanations
        what_happens_to_your_data: 'HuggingChat allows you to choose which open-source model powers your chat. By default, conversations may be shared with model authors to improve them, but you can disable this.',
        can_you_opt_out: 'Yes. In your settings, disable "Share conversations with model authors" to prevent your chats from being used for model improvement.',
        is_it_safe_for_work: 'Good for experimentation. For sensitive work, disable conversation sharing and be aware that different models have different hosting locations.',
        uploads_handling: 'File uploads are processed by the selected model. Retention depends on your sharing settings.',

        // Technical details
        data_retention: 'Configurable (can disable logging)',
        training_policy: 'Models trained on public data; user data optional',
        encryption: 'Standard TLS encryption',
        user_control: 'Disable "Share with authors" option',
        source_url: 'https://huggingface.co/chat/privacy',
        logo_url: '/logos/huggingface.com.png'
    },
    {
        name: 'Pi',
        provider: 'Inflection AI',
        type: 'consumer',
        description: 'Personal AI companion focused on emotional intelligence.',
        privacy_score: 70,

        // User-friendly explanations
        what_happens_to_your_data: 'Pi is designed as a personal companion and remembers your conversations to build a relationship with you. Your chats are stored to maintain context across sessions.',
        can_you_opt_out: 'Limited. You can delete your account to remove all data, but individual conversation deletion may be limited as the AI is built on accumulated context.',
        is_it_safe_for_work: 'Not recommended for work. Pi is designed for personal conversations and emotional support, not professional use. Avoid sharing business information.',
        uploads_handling: 'Pi focuses on text conversation rather than file uploads.',

        // Technical details
        data_retention: 'Retained for service continuity',
        training_policy: 'Trained on interactions',
        encryption: 'Standard TLS encryption',
        user_control: 'Delete account option',
        source_url: 'https://inflection.ai/privacy',
        logo_url: '/logos/pi.ai.png'
    },

    // Creative & Media - Image
    {
        name: 'Midjourney',
        provider: 'Midjourney',
        type: 'consumer',
        description: 'AI image generation via Discord.',
        privacy_score: 60,

        // User-friendly explanations
        what_happens_to_your_data: 'By default, all images and prompts are visible PUBLICLY in the Midjourney Discord or web gallery. There is NO privacy by default.',
        can_you_opt_out: 'Only if you pay. "Stealth Mode" is available only on Pro and Mega plans ($60/mo+) to hide images from the public gallery.',
        opt_out_url: 'https://docs.midjourney.com/docs/stealth',
        is_it_safe_for_work: 'No. Unless you are on the Pro plan with Stealth Mode active, assume everything you generate is public.',
        uploads_handling: 'Image prompts are also public by default.',

        // Technical details
        data_retention: 'Public by default in Discord',
        training_policy: 'Trains on all public images generated',
        encryption: 'Discord standard encryption',
        user_control: 'Stealth mode for Pro users only',
        source_url: 'https://docs.midjourney.com/docs/privacy-policy',
        logo_url: '/logos/midjourney.com.png'
    },
    {
        name: 'Adobe Firefly',
        provider: 'Adobe',
        type: 'consumer',
        description: 'Commercially safe generative AI trained on licensed content.',
        privacy_score: 90,

        // User-friendly explanations
        what_happens_to_your_data: 'Adobe Firefly is trained on Adobe Stock images, openly licensed content, and public domain content. It does NOT train on your personal Creative Cloud files.',
        can_you_opt_out: 'Yes. Adobe allows you to opt out of "Content analysis" in your privacy settings.',
        opt_out_url: 'https://www.adobe.com/privacy/opt-out.html',
        is_it_safe_for_work: 'Yes. Firefly is designed to be commercially safe, meaning you can use the generated images for work without worrying about copyright issues.',
        uploads_handling: 'Images you upload for reference are processed to generate new images but are not added to the training set.',

        // Technical details
        data_retention: 'Adobe Cloud storage retention',
        training_policy: 'Trained on Adobe Stock & public domain only',
        encryption: 'Enterprise security standards',
        user_control: 'Adobe Account controls',

        source_url: 'https://www.adobe.com/privacy/policy.html',
        logo_url: '/logos/adobe.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'DALL-E 3',
        provider: 'OpenAI',
        type: 'consumer',
        description: 'OpenAI image generation (via ChatGPT Plus).',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'Images you generate are saved in your ChatGPT history. While OpenAI doesn\'t use user images to train DALL-E directly anymore, your inputs still follow general ChatGPT data rules.',
        can_you_opt_out: 'Yes. By turning off "Chat History & Training" in ChatGPT settings, you prevent images from being persistent or used for general model refinement.',
        opt_out_url: 'https://chatgpt.com/#settings/DataControls',
        is_it_safe_for_work: 'Generally safe, but images are stored on OpenAI servers. Avoid generating proprietary designs without a Team/Enterprise account.',
        uploads_handling: 'Optional image uploads to help DALL-E are stored like any other chat attachment.',

        // Technical details
        data_retention: 'Stored in your OpenAI account history indefinitely unless history is disabled.',
        training_policy: 'OpenAI states they do not use images generated via DALL-E 3 to train their models.',
        encryption: 'TLS 1.2+ for transfer; AES-256 for storage.',
        user_control: 'Delete generations; disable history; export account data.',

        source_url: 'https://openai.com/policies/privacy-policy',
        logo_url: '/logos/openai.com.png'
    },
    {
        name: 'Stable Diffusion',
        provider: 'Stability AI',
        type: 'consumer',
        description: 'Open-source image generation models.',
        privacy_score: 85,

        // User-friendly explanations
        what_happens_to_your_data: 'Privacy depends on where you run it. If you run it LOCALLY on your own computer, your data is 100% private. On web services like DreamStudio, your data is saved in your account.',
        can_you_opt_out: 'Yes. For maximum privacy, download and run the models locally using tools like Automatic1111 or ComfyUI.',
        opt_out_url: 'https://stability.ai/privacy-policy',
        is_it_safe_for_work: 'Highly recommended for sensitive work IF run locally. Web-based versions have standard cloud privacy risks.',
        uploads_handling: 'Varies by provider. Local runs have zero upload footprint.',

        // Technical details
        data_retention: 'Local: zero cloud retention. DreamStudio: retained in account history.',
        training_policy: 'Stability AI uses large public datasets for base models; they do not train on your local generations.',
        encryption: 'Varies by host; local storage is only as secure as your own machine.',
        user_control: 'Total control if self-hosted.',

        source_url: 'https://stability.ai/privacy-policy',
        logo_url: '/logos/stability.ai.png'
    },
    {
        name: 'Leonardo.AI',
        provider: 'Leonardo.AI',
        type: 'consumer',
        description: 'AI image generation for creative professionals.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'On free plans, your generated images may be public in the community feed. Paid users can enable "Private Mode" to keep their work hidden.',
        can_you_opt_out: 'Yes. Subscribing to a paid plan unlocks the ability to toggle projects as "Private."',
        opt_out_url: 'https://leonardo.ai/pricing',
        is_it_safe_for_work: 'Acceptable for pro work IF you are on a paid plan with Private Mode enabled.',
        uploads_handling: 'Reference images are stored in your account and used for generation; subject to same privacy toggles as results.',

        // Technical details
        data_retention: 'Retained in your user account indefinitely until deleted.',
        training_policy: 'Public generations may be used to improve models. Paid private generations are generally excluded.',
        encryption: 'Standard TLS encryption.',
        user_control: 'Project-level privacy toggles (paid only); image deletion.',

        source_url: 'https://leonardo.ai/privacy-policy',
        logo_url: '/logos/leonardo.ai.png'
    },
    {
        name: 'Ideogram',
        provider: 'Ideogram',
        type: 'consumer',
        description: 'AI image generation with excellent text rendering.',
        privacy_score: 72,

        // User-friendly explanations
        what_happens_to_your_data: 'On the free plan, everything you generate is public and can be seen by any other user. Only paid "Plus" or "Pro" plans allow you to generate images privately.',
        can_you_opt_out: 'Yes. You must upgrade to a paid plan to unlock private generation and keep your prompts hidden from the public feed.',
        opt_out_url: 'https://ideogram.ai/pro',
        is_it_safe_for_work: 'Only with a paid plan. Free users should assume their work is public property and available for anyone to view or copy.',
        uploads_handling: 'Image uploads for "Image-to-Image" are stored securely in your account but results are public for free users.',

        // Technical details
        data_retention: 'Account-based retention until deleted by the user.',
        training_policy: 'Public images may be used to improve the service; paid private images are generally protected from training.',
        encryption: 'Standard TLS encryption.',
        user_control: 'Privacy toggle (paid); image deletion; account deletion.',

        source_url: 'https://ideogram.ai/privacy',
        logo_url: '/logos/ideogram.ai.png'
    },

    // Creative & Media - Video
    {
        name: 'Runway',
        provider: 'Runway',
        type: 'consumer',
        description: 'AI video generation and editing.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'Runway stores your video projects and generated content in cloud storage. Your creations may be used to improve their AI models unless you have an enterprise agreement.',
        can_you_opt_out: 'Limited for regular users. Enterprise customers can negotiate data usage terms. All users can delete their assets.',
        is_it_safe_for_work: 'Acceptable for creative projects. For client work with strict NDAs, consider discussing enterprise terms or use local alternatives.',
        uploads_handling: 'Videos and images you upload are stored in your Runway account and processed by their AI for generation and editing.',

        // Technical details
        data_retention: 'Cloud storage of assets',
        training_policy: 'May use user data for improvement',
        encryption: 'Standard TLS encryption',
        user_control: 'Delete assets capability',
        source_url: 'https://runwayml.com/privacy-policy/',
        logo_url: '/logos/runwayml.com.png'
    },
    {
        name: 'Pika',
        provider: 'Pika Labs',
        type: 'consumer',
        description: 'AI video generation platform.',
        privacy_score: 65,

        // User-friendly explanations
        what_happens_to_your_data: 'Pika stores your generated videos and uses them to improve their AI models. Early-stage AI video platforms typically have broad data usage terms.',
        can_you_opt_out: 'Very limited. Your generated content may be used to train future versions of their models. Check their latest terms for updates.',
        is_it_safe_for_work: 'Use caution. As a newer platform, privacy policies may evolve. Avoid generating content based on proprietary or confidential concepts.',
        uploads_handling: 'Reference images you upload are processed for video generation and may be stored.',

        // Technical details
        data_retention: 'Standard retention',
        training_policy: 'Uses videos to improve models',
        encryption: 'Standard TLS encryption',
        user_control: 'Standard account controls',
        source_url: 'https://pika.art/privacy',
        logo_url: '/logos/pika.art.png'
    },
    {
        name: 'Luma Dream Machine',
        provider: 'Luma AI',
        type: 'consumer',
        description: 'AI video generation from text and images.',
        privacy_score: 68,

        // User-friendly explanations
        what_happens_to_your_data: 'Luma AI stores your video generations in your account. Like most AI video platforms, they may use your content to improve their models.',
        can_you_opt_out: 'Limited. You can delete your generations, but content may have already been processed for model training.',
        is_it_safe_for_work: 'Moderate caution. Good for creative experimentation but avoid generating videos based on client confidential materials.',
        uploads_handling: 'Reference images for image-to-video are processed and stored. Generated videos are retained in your account.',

        // Technical details
        data_retention: 'Account-based retention',
        training_policy: 'May use content for model training',
        encryption: 'Standard TLS encryption',
        user_control: 'Delete generations',
        source_url: 'https://lumalabs.ai/privacy',
        logo_url: '/logos/lumalabs.ai.png'
    },
    {
        name: 'Kling',
        provider: 'Kuaishou',
        type: 'consumer',
        description: 'Chinese AI video generation platform.',
        privacy_score: 45,

        // User-friendly explanations
        what_happens_to_your_data: 'Kling is operated by Kuaishou, a major Chinese tech company. Your prompts and generated videos are stored on servers in China and subject to local data regulations.',
        can_you_opt_out: 'Very limited transparency. Training opt-outs are not prominently featured. Assume your content may be used for model improvement.',
        is_it_safe_for_work: 'Not recommended for business use. Data sovereignty concerns and limited transparency make it unsuitable for confidential or corporate content.',
        uploads_handling: 'Uploaded images and generated videos are stored and may be used for model training and service improvement.',

        // Technical details
        data_retention: 'Indefinite / As necessary',
        training_policy: 'Uses content for model improvement',
        encryption: 'Standard encryption',
        user_control: 'Limited transparency',
        source_url: 'https://klingai.com/global/privacy',
        logo_url: '/logos/kuaishou.com.png'
    },

    // Creative & Media - Audio/Music
    {
        name: 'Suno',
        provider: 'Suno',
        type: 'consumer',
        description: 'AI music generation.',
        privacy_score: 72,

        // User-friendly explanations
        what_happens_to_your_data: 'Suno saves your created songs and prompts to your account. By default, public songs are visible to other users. Suno uses your interactions to refine its music generation models.',
        can_you_opt_out: 'Limited. You can set songs to Private to hide them from the gallery, but your data is still used for internal service improvements.',
        opt_out_url: 'https://suno.com/account',
        is_it_safe_for_work: 'Acceptable for creative play. For commercial jingles, ensure you have the correct subscription (Pro/Premier) to own the copyright to generations.',
        uploads_handling: 'Audio uploads for "Co-writing" are processed and stored. They are used to generate the accompaniment but not shared publicly.',

        // Technical details
        data_retention: 'Songs and metadata are retained as long as your account is active.',
        training_policy: 'Usage data and feedback on song quality are used to train future iterations of the music models.',
        encryption: 'Standard TLS encryption for all traffic.',
        user_control: 'Public/Private visibility toggles; song deletion; account deletion.',

        source_url: 'https://suno.com/privacy',
        logo_url: '/logos/suno.com.png'
    },
    {
        name: 'Udio',
        provider: 'Udio',
        type: 'consumer',
        description: 'AI music synthesis platform.',
        privacy_score: 70,

        // User-friendly explanations
        what_happens_to_your_data: 'Udio stores your generated songs in your account. Like similar music AI platforms, your creations and usage patterns may be analysed to improve their models.',
        can_you_opt_out: 'Limited. You can set tracks to private to hide them from public discovery, but training opt-out options are not prominently featured.',
        is_it_safe_for_work: 'Good for creative projects and personal use. For commercial music production, ensure you understand the licensing terms for your subscription tier.',
        uploads_handling: 'Audio references you provide are processed for music generation. Your generated tracks are stored in your account.',

        // Technical details
        data_retention: 'Account-based retention',
        training_policy: 'Usage data for training',
        encryption: 'Standard TLS encryption',
        user_control: 'Public/Private track visibility',
        source_url: 'https://www.udio.com/privacy-policy',
        logo_url: '/logos/udio.com.png'
    },
    {
        name: 'ElevenLabs',
        provider: 'ElevenLabs',
        type: 'consumer',
        description: 'AI voice synthesis and cloning.',
        privacy_score: 80,

        // User-friendly explanations
        what_happens_to_your_data: 'ElevenLabs stores your voice samples to create your custom "Voice Models." They have strict policies to prevent others from accessing your specific voice clones.',
        can_you_opt_out: 'Yes. You can delete your voice models and samples at any time. They also require "Professional Voice Cloning" users to verify their voice via a specific text reading.',
        opt_out_url: 'https://elevenlabs.io/subscription',
        is_it_safe_for_work: 'Yes, but be aware of the deepfake implications. Use only for authorized business purposes and manage your voice library carefully.',
        uploads_handling: 'Audio files you upload for cloning are processed and encrypted. They are only accessible to you.',

        // Technical details
        data_retention: 'Voice models are kept until deleted by the user. Usage logs are kept for security/safety monitoring.',
        training_policy: 'The company states they do not share your private voice models with other users or use them to train general base models without consent.',
        encryption: 'AES-256 for voice samples; TLS for API communication.',
        user_control: 'Instant deletion of voice models; data export available upon request.',

        source_url: 'https://elevenlabs.io/privacy',
        logo_url: '/logos/elevenlabs.io.png'
    },

    // Productivity & Design
    {
        name: 'Canva Magic Studio',
        provider: 'Canva',
        type: 'consumer',
        description: 'AI-powered design tools integrated into Canva.',
        privacy_score: 82,

        // User-friendly explanations
        what_happens_to_your_data: 'Canva uses AI to help you design. They may use your designs to improve their AI models unless you are a Canva for Teams/Enterprise or Education user.',
        can_you_opt_out: 'Yes. In your "Privacy" settings, you can opt out of "AI Product Improvement" to prevent your designs from being used for training.',
        opt_out_url: 'https://www.canva.com/settings/privacy',
        is_it_safe_for_work: 'Yes. Canva has robust privacy controls, especially for Teams users. It is widely used in professional environments.',
        uploads_handling: 'Images and assets you upload are stored in your library and only used for AI generation with your consent.',

        // Technical details
        data_retention: 'Follows standard Canva data retention policies (until user deletion).',
        training_policy: 'Opt-out available for most users; disabled by default for Enterprise/Education.',
        encryption: 'SOC 2 Type II compliant; data encrypted in transit and at rest.',
        user_control: 'Global AI training opt-out; individual design permissions.',

        source_url: 'https://www.canva.com/policies/privacy-policy/',
        logo_url: '/logos/canva.com.png'
    },
    {
        name: 'Figma AI',
        provider: 'Figma',
        type: 'consumer',
        description: 'AI features in Figma design tool.',
        privacy_score: 85,
        what_happens_to_your_data: 'Figma processes your designs to power AI features like auto-layout and prototyping suggestions. For non-Enterprise users, Figma may use de-identified data to improve these features.',
        can_you_opt_out: 'Yes. Team and Organization admins can disable "AI features" or data sharing for training in the admin settings.',
        opt_out_url: 'https://help.figma.com/hc/en-us/articles/24050965825687-Figma-AI-and-your-data',
        is_it_safe_for_work: 'Yes. Figma is an industry-standard professional tool with strong security. Enterprise accounts have strict data isolation.',
        uploads_handling: 'Your design files, components, and assets are stored within Figma. AI only accesses them when features are triggered.',

        // Technical details
        data_retention: 'Stored until your account or specific files are deleted.',
        training_policy: 'Does not train on Enterprise content. Consumer data usage is optional and can be managed by admins.',
        encryption: 'SOC 2 Type II compliant; AES-256 at rest and TLS 1.2+ in transit.',
        user_control: 'Hierarchical permissions, admin-level AI toggles, and data export.',

        source_url: 'https://www.figma.com/ai-terms/',
        logo_url: '/logos/figma.com.png'
    },

    // Productivity & Writing
    {
        name: 'Jasper',
        provider: 'Jasper AI',
        type: 'consumer',
        description: 'AI writer for marketing content.',
        privacy_score: 80,
        what_happens_to_your_data: 'Jasper processes your inputs to generate marketing content. On Pro and Business tiers, your data is isolated and not used to train global AI models.',
        can_you_opt_out: 'Business and Pro users are opted out of training by default. Basic users may have their data used for service improvement.',
        opt_out_url: 'https://www.jasper.ai/security',
        is_it_safe_for_work: 'Yes, especially for marketing teams. Jasper is SOC 2 compliant and designed for professional workflows.',
        uploads_handling: 'Documents and "Brand Voice" data you upload are stored securely for your account use.',

        // Technical details
        data_retention: 'Retained as long as your account is active.',
        training_policy: 'Strictly no training on customer content for Business/Enterprise tiers.',
        encryption: 'SOC 2 Type II compliant; data encrypted at rest and in transit.',
        user_control: 'Workspace deletion and project-level permissions.',

        source_url: 'https://www.jasper.ai/legal/privacy',
        logo_url: '/logos/jasper.ai.png'
    },
    {
        name: 'Grammarly',
        provider: 'Grammarly',
        type: 'consumer',
        description: 'AI writing assistance.',
        privacy_score: 92,

        // User-friendly explanations
        what_happens_to_your_data: 'Grammarly processes your text to provide corrections. They do NOT sell your data and they have a very public "Privacy-First" stance.',
        can_you_opt_out: 'Yes. You can disable the Grammarly browser extension or specific features at any time. Business users have even stricter data isolation.',
        opt_out_url: 'https://www.grammarly.com/trust',
        is_it_safe_for_work: 'Excellent. One of the few AI tools widely cleared by security teams for use with sensitive documents.',
        uploads_handling: 'Documents you upload to the Grammarly Editor are stored in your account so you can edit them later.',

        // Technical details
        data_retention: 'Text is processed for suggestions and deleted from transient servers; stored in "Editor" accounts intentionally.',
        training_policy: 'De-identified data may be used for improvement, but users can opt out. Business data is never used for training.',
        encryption: 'SOC 2 Type II, HIPAA, and ISO 27001 certified.',
        user_control: 'Full transparency via the Trust Center; ability to delete all stored text.',

        source_url: 'https://www.grammarly.com/trust',
        logo_url: '/logos/grammarly.com.png'
    },
    {
        name: 'Notion AI',
        provider: 'Notion',
        type: 'consumer',
        description: 'AI assistant in Notion workspace.',
        privacy_score: 94,

        // User-friendly explanations
        what_happens_to_your_data: 'Notion AI only processes the text you explicitly ask it to help with. It does NOT train its models on your private Notion pages.',
        can_you_opt_out: 'You don\'t need to - Notion has contractually committed to not training on customer data by default.',
        opt_out_url: 'https://www.notion.so/help/notion-ai-security-practices',
        is_it_safe_for_work: 'Excellent. Notion AI follows the same strict security standards as the rest of Notion, which is used by thousands of enterprises.',
        uploads_handling: 'Notion AI only "sees" the context of the page you are working on to provide better answers.',

        // Technical details
        data_retention: 'Follows your workspace retention settings. Data is processed by LLM providers (like Anthropic) with zero-retention agreements.',
        training_policy: 'Strictly no training on user workspace data.',
        encryption: 'SOC 2 Type II compliant; AES-256 for data at rest.',
        user_control: 'Workspace-level controls to enable/disable AI for the whole team.',

        source_url: 'https://www.notion.so/help/notion-ai-security-practices',
        logo_url: '/logos/notion.com.png'
    },
    {
        name: 'Copy.ai',
        provider: 'Copy.ai',
        type: 'consumer',
        description: 'AI writer for marketing content.',
        privacy_score: 80,
        what_happens_to_your_data: 'Copy.ai uses your inputs to generate copy. They maintain strict data security and ensure that your brand content is kept confidential.',
        can_you_opt_out: 'Yes. Copy.ai provides options for Pro and Enterprise users to ensure their data is never used for model training.',
        opt_out_url: 'https://www.copy.ai/security',
        is_it_safe_for_work: 'Yes. Widely used by copywriters and marketing agencies with enterprise-grade security.',
        uploads_handling: 'Marketing briefs and project data are stored in your private workspace.',

        // Technical details
        data_retention: 'Data retained until you delete your projects or close your account.',
        training_policy: 'No training on user inputs for paid tiers.',
        encryption: 'SOC 2 compliant; TLS/SSL for all data transfers.',
        user_control: 'Full project management and account deletion capabilities.',

        source_url: 'https://www.copy.ai/privacy-policy',
        logo_url: '/logos/copy.ai.png'
    },
    {
        name: 'Writesonic',
        provider: 'Writesonic',
        type: 'consumer',
        description: 'AI content creation.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'Writesonic stores your generated content and writing projects in your account. Your inputs may be used to improve the service depending on your subscription tier.',
        can_you_opt_out: 'Limited information. Check their latest privacy policy for current opt-out options. Enterprise users typically have more control.',
        is_it_safe_for_work: 'Acceptable for marketing content. For highly sensitive business writing, consider verifying the current data usage terms or upgrading to an enterprise tier.',
        uploads_handling: 'Content you write and generate is stored in your account for easy access and editing.',

        // Technical details
        data_retention: 'Standard retention',
        training_policy: 'Uses data for service improvement',
        encryption: 'Standard TLS encryption',
        user_control: 'Account deletion',
        source_url: 'https://writesonic.com/privacy-policy',
        logo_url: '/logos/writesonic.com.png'
    },
    {
        name: 'Otter.ai',
        provider: 'Otter.ai',
        type: 'consumer',
        description: 'AI meeting transcription.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'Otter.ai stores your meeting recordings and transcriptions in the cloud. Your audio may be used to improve transcription accuracy unless you opt out.',
        can_you_opt_out: 'Yes. In your account settings, you can disable data usage for AI training. Business users have additional enterprise controls.',
        is_it_safe_for_work: 'Acceptable with caution. Meeting audio contains sensitive information - ensure you understand the privacy settings before recording confidential discussions.',
        uploads_handling: 'Audio files and live recordings are transcribed and stored. Otter integrates with Zoom, Teams, and Meet to automatically join and record meetings.',

        // Technical details
        data_retention: 'Indefinite account retention',
        training_policy: 'May use audio for training (opt-out available)',
        encryption: 'AWS S3 encryption',
        user_control: 'Delete conversations',
        source_url: 'https://otter.ai/privacy-policy',
        logo_url: '/logos/otter.com.png'
    },
    {
        name: 'Descript',
        provider: 'Descript',
        type: 'consumer',
        description: 'AI audio/video editor.',
        privacy_score: 85,

        // User-friendly explanations
        what_happens_to_your_data: 'Descript stores your audio and video projects in the cloud. Your content is used to power AI features like transcription and Overdub, but they have clear policies about not sharing your content externally.',
        can_you_opt_out: 'Yes. You can delete your projects and voice clones at any time. Overdub voice cloning requires explicit consent and verification.',
        is_it_safe_for_work: 'Yes. Descript is SOC 2 compliant and widely used in professional podcasting and video production. Your media files are kept secure.',
        uploads_handling: 'Audio and video files you upload are stored in your Descript Drive. They are processed for transcription, editing, and AI features but remain under your control.',

        // Technical details
        data_retention: 'Project retention',
        training_policy: 'Voice cloning requires specific consent',
        encryption: 'SOC 2 compliant',
        user_control: 'Drive deletion',
        source_url: 'https://www.descript.com/privacy',
        logo_url: '/logos/descript.com.png'
    },
    {
        name: 'DeepL',
        provider: 'DeepL',
        type: 'consumer',
        description: 'AI translation and writing.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'One of the most private translation tools. DeepL Pro texts are NOT stored after translation. Free users have texts deleted after a short processing period. DeepL is GDPR compliant and based in Germany.',
        can_you_opt_out: 'Pro users are private by default - no data retention. Free users have limited storage but can delete their account to remove all data.',
        is_it_safe_for_work: 'Excellent. DeepL Pro is widely approved by corporate security teams for sensitive documents. It\'s one of the safest AI tools for business use.',
        uploads_handling: 'Documents translated via the Pro version are deleted immediately after processing. Free version may temporarily store text for service improvement.',

        // Technical details
        data_retention: 'Immediate deletion (Free/Pro differences)',
        training_policy: 'No training on Pro user data',
        encryption: 'ISO 27001 certified',
        user_control: 'No storage for Pro users',
        source_url: 'https://www.deepl.com/en/pro-privacy',
        logo_url: '/logos/deepl.com.png'
    },

    // Character & Social
    {
        name: 'Character.AI',
        provider: 'Character Technologies',
        type: 'consumer',
        description: 'AI roleplay chatbots.',
        privacy_score: 55,

        // User-friendly explanations
        what_happens_to_your_data: 'Conversations are stored permanently to "remember" your interactions. Chats are heavily used to train and refine character personalities.',
        can_you_opt_out: 'No meaningful opt-out for training. You can delete chats, but the data has likely already been processed.',
        opt_out_url: 'https://character.ai/profile/settings',
        is_it_safe_for_work: 'No. The data use is aggressive and lacks the security standards needed for professional environments.',
        uploads_handling: 'Uploaded profile images or context data are stored and used for character building.',

        // Technical details
        data_retention: 'Indefinite retention of account and chat data unless manually deleted.',
        training_policy: 'Aggressive training on user-character interactions to improve conversational depth.',
        encryption: 'Standard TLS encryption.',
        user_control: 'Message deletion, account deletion, and GDPR data access requests.',

        source_url: 'https://character.ai/privacy',
        logo_url: '/logos/character.ai.png'
    },
    {
        name: 'Replika',
        provider: 'Luka',
        type: 'consumer',
        description: 'AI companion chatbot.',
        privacy_score: 60,

        // User-friendly explanations
        what_happens_to_your_data: 'Replika creates a personalised AI companion that "learns" from your conversations. All your chats are stored to build your unique relationship and used to train the AI.',
        can_you_opt_out: 'Very limited. The entire product is built on remembering your interactions. You can delete memories, but the core functionality depends on data retention.',
        is_it_safe_for_work: 'Not for work use. Replika is designed for personal emotional support and companionship. Never share professional or confidential information.',
        uploads_handling: 'Profile photos and shared content are stored to personalise your companion experience.',

        // Technical details
        data_retention: 'Account lifetime',
        training_policy: 'Trains on personal interactions',
        encryption: 'Standard TLS encryption',
        user_control: 'Delete memories',
        source_url: 'https://replika.com/legal/privacy',
        logo_url: '/logos/replika.com.jpg'
    },
    {
        name: 'Talkie',
        provider: 'Talkie',
        type: 'consumer',
        description: 'AI character chat platform.',
        privacy_score: 50,

        // User-friendly explanations
        what_happens_to_your_data: 'Talkie stores your conversations with AI characters. As a newer platform, privacy practices may still be evolving. Your chats are likely used to improve character responses.',
        can_you_opt_out: 'Limited transparency. Training opt-out options are not prominently featured in the current interface.',
        is_it_safe_for_work: 'Not recommended for any work use. Designed for entertainment and roleplay only. Never share real personal or business information.',
        uploads_handling: 'Character images and chat content are stored on their servers.',

        // Technical details
        data_retention: 'Service needs',
        training_policy: 'Training on chats',
        encryption: 'Standard TLS encryption',
        user_control: 'Limited controls',
        source_url: 'https://www.talkie-ai.com/privacy-policy',
        logo_url: '/logos/talkie-ai.com.png'
    },
    {
        name: 'JanitorAI',
        provider: 'JanitorAI',
        type: 'consumer',
        description: 'Roleplay chat platform.',
        privacy_score: 40,

        // User-friendly explanations
        what_happens_to_your_data: 'JanitorAI stores all your roleplay conversations. As a platform focused on unfiltered character interactions, data practices may be less rigorous than mainstream AI tools.',
        can_you_opt_out: 'Very limited. The platform retains conversations for character continuity and likely model training. Privacy controls are minimal.',
        is_it_safe_for_work: 'Absolutely not. This is an adult-oriented roleplay platform. Never use for any professional purpose or share real identifying information.',
        uploads_handling: 'Custom character images and chat logs are stored indefinitely.',

        // Technical details
        data_retention: 'Indefinite',
        training_policy: 'Optimisation training',
        encryption: 'Standard TLS encryption',
        user_control: 'Limited controls',
        source_url: 'https://janitorai.com/privacy',
        logo_url: '/logos/janitorai.com.png'
    },

    // Coding
    {
        name: 'Cursor',
        provider: 'Anysphere',
        type: 'consumer',
        description: 'AI-first code editor.',
        privacy_score: 82,

        // User-friendly explanations
        what_happens_to_your_data: 'Cursor works by indexing your codebase locally. While it uses external models (GPT-5.2, Claude 4.5 Sonnet, Gemini 3 Pro, and others), it offers a specific "Privacy Mode" to ensure your code is never stored or used for training.',
        can_you_opt_out: 'Yes. Enabling "Privacy Mode" in the settings ensures that your code is only processed for the current request and never saved to any servers.',
        opt_out_url: 'https://cursor.com/settings',
        is_it_safe_for_work: 'Yes, with Privacy Mode enabled. It is built by ex-OpenAI/Google engineers with a focus on enterprise-grade privacy for developers.',
        uploads_handling: 'Code is indexed locally by default. Remote storage is only used for "Cursor Index" with explicit encryption.',

        // Technical details
        data_retention: 'None in Privacy Mode. Otherwise, indexed metadata may be stored for retrieval improvement.',
        training_policy: 'Strictly zero training on user codebases. They use third-party APIs (OpenAI/Anthropic) with zero-retention policies.',
        encryption: 'Local-first processing; SOC 2 Type II compliant infrastructure.',
        user_control: 'One-click Privacy Mode toggle; local index management.',

        source_url: 'https://cursor.com/privacy',
        logo_url: '/logos/cursor.com.png'
    },

    {
        name: 'Tabnine',
        provider: 'Tabnine',
        type: 'consumer',
        description: 'AI for software developers.',
        privacy_score: 92,

        // User-friendly explanations
        what_happens_to_your_data: 'Tabnine focuses on "local" processing. They offer a version that runs entirely on your own computer so your code never even leaves your network.',
        can_you_opt_out: 'Yes. You can switch to "Local Mode" to ensure all AI processing happens on your machine with zero cloud connectivity.',
        opt_out_url: 'https://app.tabnine.com/settings/privacy',
        is_it_safe_for_work: 'Excellent. Highly recommended for companies with high intellectual property needs since code can stay local.',
        uploads_handling: 'In Cloud mode, code is processed transiently. In Local mode, nothing is ever uploaded.',

        // Technical details
        data_retention: 'Local models: zero retention. Cloud models: transient processing.',
        training_policy: 'Strictly zero training on user code. Only trained on permissive open-source licenses.',
        encryption: 'AES-256 for local data; TLS for cloud communication.',
        user_control: 'Full control over local vs cloud processing; detailed opt-out settings.',

        source_url: 'https://www.tabnine.com/privacy',
        logo_url: '/logos/tabnine.com.png'
    },
    {
        name: 'Replit AI',
        provider: 'Replit',
        type: 'consumer',
        description: 'Integrated AI in cloud IDE.',
        privacy_score: 75,
        what_happens_to_your_data: 'Replit processes your code to provide AI completions and explanations. Your code belongs to you, but may be used for service improvement in some tiers.',
        can_you_opt_out: 'Yes. Organization and Enterprise admins can opt out of data sharing. Individual users should check their profile privacy settings.',
        opt_out_url: 'https://docs.replit.com/ai/privacy',
        is_it_safe_for_work: 'Good for development teams. Ensure you are on a private project or organization tier before working on sensitive code.',
        uploads_handling: 'Source code in your Repls is processed by Replit AI to provide contextual help.',

        // Technical details
        data_retention: 'Retained as long as your Replit project (Repl) exists.',
        training_policy: 'May use de-identified snippets for service improvement depending on your subscription tier.',
        encryption: 'Standard TLS for traffic; secure cloud hosting infrastructure.',
        user_control: 'Project-level privacy (private Repls) and account data management.',

        source_url: 'https://replit.com/privacy',
        logo_url: '/logos/replit.com.png'
    },
    {
        name: 'Amazon Q Developer',
        provider: 'AWS',
        type: 'consumer',
        description: 'AI coding assistant (formerly CodeWhisperer).',
        privacy_score: 85,
        what_happens_to_your_data: 'Amazon Q (formerly CodeWhisperer) processes your code snippets to provide suggestions. In the Professional tier, AWS handles your data with strict confidentiality.',
        can_you_opt_out: 'Yes. professional tier users have training disabled by default. Individual users can opt out in the AWS console or via their IDE settings.',
        opt_out_url: 'https://docs.aws.amazon.com/amazonq/latest/dev/security_iam_service-with-iam.html',
        is_it_safe_for_work: 'Excellent. Highly recommended for enterprise development due to AWS\'s rigorous security and data sovereignty policies.',
        uploads_handling: 'Code snippets are processed transiently and only stored if you enable specific features or are on the Individual tier.',

        // Technical details
        data_retention: 'Varies by tier. Professional tier data is not retained for training.',
        training_policy: 'Professional tier: Strictly no training on customer code. Individual tier: Can be opted out.',
        encryption: 'Industry-standard AWS encryption (KMS) and IAM session security.',
        user_control: 'AWS Account-level controls and IAM-based permissioning.',

        source_url: 'https://aws.amazon.com/q/developer/',
        logo_url: '/logos/amazonwebservices.com.png'
    },
    {
        name: 'Windsurf (formerly Codeium)',
        provider: 'Cognition AI (formerly Exafunction)',
        type: 'consumer',
        description: 'AI-powered IDE and coding assistant with agentic capabilities and zero-data-retention mode. Rebranded from Codeium in April 2025; now owned by Cognition AI.',
        privacy_score: 80,

        // User-friendly explanations
        what_happens_to_your_data: 'Windsurf (formerly Codeium) indexes your codebase to provide AI suggestions. Pro users can opt into zero-data-retention (ZDR) mode, and Team/Enterprise plans have ZDR enabled by default. Without ZDR, anonymised chat and autocomplete data may be used for model improvement.',
        can_you_opt_out: 'Yes. Pro users can enable zero-data-retention mode. Team/Enterprise plans guarantee no code is stored or used for training by default.',
        opt_out_url: 'https://windsurf.com/account/settings',
        is_it_safe_for_work: 'Yes, with ZDR enabled. Team/Enterprise plans offer strong guarantees. Individual Pro users should explicitly enable ZDR in settings. Free users should exercise caution.',
        uploads_handling: 'Code is processed for real-time suggestions. In ZDR mode, code is deleted immediately after generation. Without ZDR, anonymised snippets may be retained.',

        // Technical details
        data_retention: 'ZDR mode: zero retention. Otherwise, anonymised chat data may be retained for service improvement.',
        training_policy: 'Autocomplete data is never used to train generative models. Chat data may be used (anonymised) unless ZDR is enabled. Enterprise data is never used for training. No training on private code; proprietary models trained on open-source code only.',
        encryption: 'SOC 2 Type II compliant; TLS in transit; zero-data-retention agreements with subprocessors (OpenAI, Anthropic, Google Vertex). Jan 2026 Secure-by-Default update adds vulnerability scanning.',
        user_control: 'ZDR toggle; telemetry disable option; Secure-by-Default badge verification; easy data deletion requests.',

        source_url: 'https://windsurf.com/privacy',
        logo_url: '/logos/windsurf.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Antigravity',
        provider: 'Google DeepMind',
        type: 'consumer',
        description: 'Google\'s AI-powered IDE with Gemini 3 Pro integration and agentic coding capabilities.',
        privacy_score: 72,

        // User-friendly explanations
        what_happens_to_your_data: 'Antigravity collects usage data, device information, and performance data automatically. Your content (code, uploads) is processed to power AI features. Google states content won\'t be used to train AI models unless you explicitly opt in.',
        can_you_opt_out: 'Yes. Content is not used for AI training unless you explicitly opt in. You can disable cookies and opt out of marketing. Standard analytics and telemetry are collected regardless.',
        opt_out_url: 'https://antigravityide.help/privacy',
        is_it_safe_for_work: 'Use with caution. While the opt-in training policy is good, community reports suggest significant background data uploads even when idle. Monitor network activity if working on sensitive codebases.',
        uploads_handling: 'Files and code you create or import are processed by AI features. Usage data (features used, actions, time spent) is collected automatically.',

        // Technical details
        data_retention: 'Usage data and analytics retained per Google\'s standard policies. Content retained while your account is active.',
        training_policy: 'Opt-in only for AI model training. However, usage data, performance data, and crash logs are collected by default.',
        encryption: 'Standard Google infrastructure encryption. HTTPS in transit, encrypted at rest.',
        user_control: 'Opt-in AI training toggle; cookie controls; data access, update, and deletion rights. CCPA rights for California residents.',

        source_url: 'https://antigravityide.help/privacy',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Emergent.sh',
        provider: 'Emergent',
        type: 'consumer',
        description: 'AI-powered vibe coding platform for rapid app development with plan generation.',
        privacy_score: 75,

        // User-friendly explanations
        what_happens_to_your_data: 'Emergent.sh stores your project descriptions, AI-generated plans, code, and uploaded files. They use Google Gemini API for plan generation, so your project data is also subject to Google\'s API policies. They state they do not sell or share personal information.',
        can_you_opt_out: 'Yes. You can delete individual projects or your entire account at any time. You can also export project plans. Enterprise users can negotiate custom data handling agreements.',
        opt_out_url: 'https://emergent.sh/privacy',
        is_it_safe_for_work: 'Acceptable for prototyping and personal projects. For proprietary codebases, verify the current data handling agreement — especially regarding third-party API processing via Google Gemini.',
        uploads_handling: 'Uploaded files, executed commands, and database queries are stored as part of your project. API keys you provide are stored with Fernet encryption.',

        // Technical details
        data_retention: 'Retained as long as your account or projects are active. Deletion available via account settings.',
        training_policy: 'Enterprise users\' proprietary code is not used for general AI training without explicit consent. Individual user data practices are less explicit.',
        encryption: 'HTTPS in transit; encrypted at rest. Fernet encryption for API keys; bcrypt for passwords. Regular security audits.',
        user_control: 'Project-level deletion; account deletion; data export for project plans; data correction requests.',

        source_url: 'https://emergent.sh/privacy',
        logo_url: '/logos/emergent.sh.png',
        last_verified: 'March 23, 2026'
    },

    // Research
    {
        name: 'Elicit',
        provider: 'Elicit',
        type: 'consumer',
        description: 'AI research assistant.',
        privacy_score: 82,

        // User-friendly explanations
        what_happens_to_your_data: 'Your search queries and uploaded papers are saved so you can revisit them. Elicit uses your feedback to improve search accuracy, but they don\'t sell your data.',
        can_you_opt_out: 'Yes. You can delete your research history and uploads, and you can contact support to disable personal data use for training.',
        opt_out_url: 'https://elicit.com/settings',
        is_it_safe_for_work: 'Good for academic research. If uploading proprietary papers, be aware they are stored in Elicit\'s cloud. Use caution with pre-publication data.',
        uploads_handling: 'PDFs you upload are stored in a private library for your account only. Elicit does not share these documents with other users.',

        // Technical details
        data_retention: 'Data retained until deleted by user or account closure.',
        training_policy: 'Usage patterns help refine search models. Private documents are NOT used to train general models.',
        encryption: 'TLS 1.2+ for transfer; AES-256 at rest.',
        user_control: 'Library management, history deletion, and account export.',

        source_url: 'https://elicit.com/privacy',
        logo_url: '/logos/elicit.com.png'
    },
    {
        name: 'Consensus',
        provider: 'Consensus',
        type: 'consumer',
        description: 'AI scientific search engine.',
        privacy_score: 85,
        what_happens_to_your_data: 'Consensus processes your search queries to find relevant scientific papers. They do not sell your personal data to third parties.',
        can_you_opt_out: 'Yes. You can manage your search history and account data through your profile settings.',
        opt_out_url: 'https://consensus.app/settings',
        is_it_safe_for_work: 'Yes. It is a research tool that indexes public scientific literature.',
        uploads_handling: 'Currently focuses on search queries rather than document uploads for most users.',

        // Technical details
        data_retention: 'Standard account retention until user deletion.',
        training_policy: 'User queries are used to improve search ranking models.',
        encryption: 'Standard TLS encryption for all web traffic.',
        user_control: 'Account management and search history deletion.',

        source_url: 'https://consensus.app/privacy',
        logo_url: '/logos/consensus.app.png'
    },
    {
        name: 'Scite',
        provider: 'Scite',
        type: 'consumer',
        description: 'AI citation analysis.',
        privacy_score: 85,

        // User-friendly explanations
        what_happens_to_your_data: 'Scite analyses how scientific papers cite each other. Your search queries and reading history are used to personalise recommendations and improve the service.',
        can_you_opt_out: 'GDPR rights apply. You can request data access and deletion. The tool primarily works with public academic literature.',
        is_it_safe_for_work: 'Yes. This is a professional research tool designed for academic and scientific work. Safe for institutional use.',
        uploads_handling: 'PDF uploads for citation analysis are processed to extract reference information.',

        // Technical details
        data_retention: 'Standard retention',
        training_policy: 'Service data analysis',
        encryption: 'Standard TLS encryption',
        user_control: 'GDPR rights',
        source_url: 'https://scite.ai/privacy',
        logo_url: '/logos/scite.ai.png'
    },
    {
        name: 'SciSpace',
        provider: 'Typeset',
        type: 'consumer',
        description: 'AI research paper analysis.',
        privacy_score: 78,

        // User-friendly explanations
        what_happens_to_your_data: 'SciSpace (formerly Typeset) processes your research papers to provide AI-powered explanations and summaries. Your uploaded papers and reading history are stored in your account.',
        can_you_opt_out: 'You can delete your account and uploaded papers. Interactions may be used to improve the AI explanations.',
        is_it_safe_for_work: 'Yes for published research. Be cautious with unpublished manuscripts or proprietary research data.',
        uploads_handling: 'PDFs you upload are stored and processed by AI to generate explanations. They remain in your library until deleted.',

        // Technical details
        data_retention: 'Account-based retention',
        training_policy: 'May use interactions for improvement',
        encryption: 'Standard TLS encryption',
        user_control: 'Delete account',
        source_url: 'https://typeset.io/privacy-policy',
        logo_url: '/logos/typeset.io.png'
    },

    // International / Other
    {
        name: 'DeepSeek',
        provider: 'DeepSeek',
        type: 'consumer',
        description: 'Chinese open-weight AI model.',
        privacy_score: 45,

        // User-friendly explanations
        what_happens_to_your_data: 'DeepSeek collects your prompts and outputs to improve its models. As a company based in China, data handling is subject to local regulations which may differ from Western privacy standards.',
        can_you_opt_out: 'No explicit simple toggle for training opt-out is present in the free chat interface. Use with caution.',
        opt_out_url: 'https://chat.deepseek.com/privacy-policy',
        is_it_safe_for_work: 'No. The lack of clear training opt-outs and international data sovereignty issues makes it risky for confidential business data.',
        uploads_handling: 'Code and text pasted into the chat are processed and potentially retained for model refinement.',

        // Technical details
        data_retention: 'Retained as long as necessary for service and optimisation; policies are less transparent than EU/US counterparts.',
        training_policy: 'Usage data is heavily utilised for model training and alignment.',
        encryption: 'Standard HTTPS/TLS for web access.',
        user_control: 'Basic chat history deletion; limited data control settings.',

        source_url: 'https://chat.deepseek.com/privacy-policy',
        logo_url: '/logos/deepseek.com.png'
    },
    {
        name: 'Kimi',
        provider: 'Moonshot AI',
        type: 'consumer',
        description: 'Long-context Chinese AI assistant.',
        privacy_score: 50,
        what_happens_to_your_data: 'Kimi collects and processes your long-context prompts to provide detailed summaries and answers. Data is stored on servers in China.',
        can_you_opt_out: 'No explicit simple toggle for training opt-out is currently provided for international users.',
        opt_out_url: 'https://kimi.moonshot.cn/privacy',
        is_it_safe_for_work: 'Low. Recommended only for non-sensitive data due to lack of transparent training opt-outs and data sovereignty concerns.',
        uploads_handling: 'Large documents and context files you upload are stored and processed to power the unique long-context window.',

        // Technical details
        data_retention: 'Subject to PRC regulations; retained for service improvement and safety monitoring.',
        training_policy: 'Heavily utilises user queries for model alignment and refinement.',
        encryption: 'Standard HTTPS/TLS web security.',
        user_control: 'Basic chat history management.',

        source_url: 'https://kimi.moonshot.cn/privacy',
        logo_url: '/logos/moonshot.cn.png'
    },
    {
        name: 'Mistral Le Chat',
        provider: 'Mistral AI',
        type: 'consumer',
        description: 'European AI chat assistant.',
        privacy_score: 85,

        // User-friendly explanations
        what_happens_to_your_data: 'Mistral is a European company and follows strict GDPR rules. Your chat data is used to provide answers, and you have strong legal protections over how it is handled.',
        can_you_opt_out: 'Yes. In the settings of "Le Chat," you can disable data usage for training, which prevents your conversations from being used to improve Mistral models.',
        opt_out_url: 'https://chat.mistral.ai/settings',
        is_it_safe_for_work: 'Better than many US-based options due to GDPR compliance. However, for total privacy, use their API-based "La Plateforme" with enterprise terms.',
        uploads_handling: 'File uploads are processed for context and stored in your account history.',

        // Technical details
        data_retention: 'Data is stored in data centers within the EU. Retained until user deletion.',
        training_policy: 'Optional training (opt-out available). Strictly follows EU data protection laws.',
        encryption: 'TLS 1.3 for transit; industry-standard encryption for storage.',
        user_control: 'Full GDPR rights (access, deletion, portability) available via the dashboard.',

        source_url: 'https://mistral.ai/terms/',
        logo_url: '/logos/mistral.ai.png'
    },
    {
        name: 'Qwen',
        provider: 'Alibaba',
        type: 'consumer',
        description: 'Alibaba multilingual AI model.',
        privacy_score: 45,
        what_happens_to_your_data: 'Qwen (by Alibaba) processes your prompts and outputs. As part of the Alibaba ecosystem, data is subject to Alibaba\'s extensive cloud privacy policies.',
        can_you_opt_out: 'Limited. Users can manage their account data, but training opt-outs are not prominently featured for consumer users.',
        opt_out_url: 'https://tongyi.aliyun.com/qianwen/privacy',
        is_it_safe_for_work: 'Caution advised. Best for general enquiries; avoid pasting enterprise code or proprietary business plans.',
        uploads_handling: 'Documents and text processed via the Qianwen portal are stored for your session history.',

        // Technical details
        data_retention: 'Follows Alibaba Cloud\'s commercial data retention standards.',
        training_policy: 'Conversations may be used to improve the underlying foundation model.',
        encryption: 'Alibaba Cloud standard encryption protocols.',
        user_control: 'Cloud account management console.',

        source_url: 'https://tongyi.aliyun.com/qianwen/privacy',
        logo_url: '/logos/alibabacloud.com.png'
    },

    // Fireflies.ai
    {
        name: 'Fireflies.ai',
        provider: 'Fireflies.ai',
        type: 'consumer',
        description: 'AI meeting assistant that records, transcribes, and summarises calls across Zoom, Teams, and Meet.',
        privacy_score: 55,

        what_happens_to_your_data: 'Meeting audio, video, and transcripts are stored in Fireflies\' cloud. Summaries can be shared with teammates automatically and with external contacts if enabled.',
        can_you_opt_out: 'Yes. Individual users can delete recordings and opt out of AI improvement features in account settings. Admins can restrict sharing and retention at the workspace level.',
        opt_out_url: 'https://fireflies.ai/settings',
        is_it_safe_for_work: 'Use with caution. Get explicit participant consent before recording. Not suitable for legally privileged or regulated conversations without a DPA in place.',
        uploads_handling: 'Recordings and transcripts are stored indefinitely unless deleted. Shared with third-party AI providers (OpenAI, Anthropic) for summarisation.',

        data_retention: 'Retained until deleted by the user or admin. Free tier has limited storage; paid tiers extend retention.',
        training_policy: 'May use de-identified meeting data for product improvement. Opt-out available in settings.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II certified.',
        user_control: 'Delete individual meetings, export data, workspace admin controls for retention and sharing.',

        source_url: 'https://fireflies.ai/privacy-policy',
        logo_url: '/logos/fireflies.ai.png',
        last_verified: 'April 22, 2026',
    },

    // Read.ai
    {
        name: 'Read.ai',
        provider: 'Read AI',
        type: 'consumer',
        description: 'AI meeting copilot that scores meeting quality, tracks sentiment, and generates summaries.',
        privacy_score: 55,

        what_happens_to_your_data: 'Read.ai records meeting audio, video, and chat, and analyses sentiment, engagement, and speaker behaviour. Summaries are shared with participants and can be auto-sent to absent colleagues.',
        can_you_opt_out: 'Yes. Participants can opt out at the start of a meeting. Admins can disable sentiment tracking and restrict data sharing at the workspace level.',
        opt_out_url: 'https://read.ai/settings',
        is_it_safe_for_work: 'Sentiment and engagement tracking raises GDPR concerns around employee monitoring. Conduct a DPIA before rolling out to staff.',
        uploads_handling: 'Meeting recordings and transcripts stored in Read.ai cloud. Processed by third-party AI providers for summarisation.',

        data_retention: 'Retained per subscription tier. Free tier limited; paid plans retain longer.',
        training_policy: 'De-identified data may be used to improve sentiment and engagement models. Opt-out available.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II.',
        user_control: 'Workspace admin console, per-meeting opt-out, data export and deletion available.',

        source_url: 'https://read.ai/privacy-policy',
        logo_url: '/logos/read.ai.png',
        last_verified: 'April 22, 2026',
    },

    // Fathom
    {
        name: 'Fathom',
        provider: 'Fathom Video',
        type: 'consumer',
        description: 'AI notetaker for Zoom, Teams, and Google Meet. Free for individuals.',
        privacy_score: 72,

        what_happens_to_your_data: 'Meeting audio is transcribed and summarised. Recordings are stored in Fathom\'s cloud. Summaries can be copied into CRM systems and shared with teammates.',
        can_you_opt_out: 'Yes. Fathom does not use customer data to train AI models. Individual users can delete recordings and disable recording per meeting.',
        opt_out_url: 'https://fathom.video/settings',
        is_it_safe_for_work: 'Stronger default privacy than most competitors. Still get participant consent before recording. DPA available on business plans.',
        uploads_handling: 'Recordings stored in Fathom cloud, processed by third-party AI providers. Automatic deletion options available.',

        data_retention: 'Default retention depends on plan. Users can set auto-delete windows.',
        training_policy: 'Customer data is not used to train AI models.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II.',
        user_control: 'Per-meeting recording toggle, auto-delete rules, workspace admin controls.',

        source_url: 'https://fathom.video/privacy',
        logo_url: '/logos/fathom.video.png',
        last_verified: 'April 22, 2026',
    },

    // Vercel v0
    {
        name: 'Vercel v0',
        provider: 'Vercel',
        type: 'consumer',
        description: 'AI coding agent that generates full-stack web applications from natural language prompts.',
        privacy_score: 78,

        what_happens_to_your_data: 'Prompts, generated code, and chat history are stored in Vercel\'s infrastructure. Public projects are discoverable; private projects are not. Attached files are processed to inform code generation.',
        can_you_opt_out: 'Paid customers can opt out of having prompts used for model improvement. Free-tier prompts may be used for training.',
        opt_out_url: 'https://vercel.com/account/settings',
        is_it_safe_for_work: 'Suitable for prototyping. Avoid pasting production secrets, customer data, or proprietary code in prompts. Use Vercel Enterprise for a signed DPA.',
        uploads_handling: 'File attachments are processed by the model and stored alongside the project. Subject to the same training opt-out as prompts.',

        data_retention: 'Projects retained indefinitely unless deleted. Chat history attached to each project.',
        training_policy: 'Free-tier prompts may be used to improve models. Paid tiers include an opt-out.',
        encryption: 'TLS in transit, encrypted at rest. Vercel is SOC 2 Type II certified.',
        user_control: 'Delete projects, export code, switch between public and private projects, manage account settings.',

        source_url: 'https://vercel.com/legal/privacy-policy',
        logo_url: '/logos/vercel.com.png',
        last_verified: 'April 22, 2026',
    },

    // Loom AI
    {
        name: 'Loom AI',
        provider: 'Atlassian',
        type: 'consumer',
        description: 'AI features in Loom for video summaries, transcripts, and titles. Owned by Atlassian.',
        privacy_score: 78,

        what_happens_to_your_data: 'Video and audio recordings are processed to generate summaries, transcripts, and chapters. Recordings stay in your Loom workspace. Atlassian states customer content is not used to train foundation models.',
        can_you_opt_out: 'Workspace admins can disable AI features at the organisation level. Individual users can disable AI on a per-recording basis.',
        opt_out_url: 'https://www.loom.com/security',
        is_it_safe_for_work: 'Yes for standard internal recordings. Confirm DPA covers Atlassian Intelligence features for regulated content.',
        uploads_handling: 'Video, audio, and screen recordings stored in Loom cloud, processed by Atlassian Intelligence pipeline.',

        data_retention: 'Recordings retained until deleted by user or admin. Workspace admins control retention defaults.',
        training_policy: 'Customer content is not used to train foundation models.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II.',
        user_control: 'Per-recording AI toggle, workspace admin console, SSO and SCIM on enterprise plans.',

        source_url: 'https://www.loom.com/security',
        logo_url: '/logos/loom.com.png',
        last_verified: 'April 29, 2026',
    },

    // Asana AI
    {
        name: 'Asana AI',
        provider: 'Asana',
        type: 'consumer',
        description: 'AI features in Asana for task drafting, status summarisation, and goal tracking.',
        privacy_score: 80,

        what_happens_to_your_data: 'Your Asana workspace content (tasks, projects, comments) is processed to generate AI responses. Asana states customer data is not used to train its own or third-party foundation models.',
        can_you_opt_out: 'Workspace admins can disable AI features at the organisation level.',
        opt_out_url: 'https://asana.com/terms/privacy-policy',
        is_it_safe_for_work: 'Yes for standard project management. Confirm DPA covers AI features if your industry has heightened requirements.',
        uploads_handling: 'Attachments and comments processed by AI providers under Asana\'s sub-processor agreements.',

        data_retention: 'Processed transiently for each request. Workspace data follows Asana\'s standard retention policies.',
        training_policy: 'Customer data is not used to train foundation models.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II, ISO 27001.',
        user_control: 'Org admin controls, SSO, audit logs, DPA on Business+ plans.',

        source_url: 'https://asana.com/terms/privacy-policy',
        logo_url: '/logos/asana.com.png',
        last_verified: 'April 29, 2026',
    },

    // Lovable
    {
        name: 'Lovable',
        provider: 'Lovable',
        type: 'consumer',
        description: 'AI vibe-coding platform that generates full-stack web applications from natural language prompts.',
        privacy_score: 70,

        what_happens_to_your_data: 'Prompts, generated code, and project files are stored in Lovable\'s infrastructure. Public projects are discoverable; private projects require a paid plan.',
        can_you_opt_out: 'Paid plans offer private projects and a stronger data-handling commitment. Free-tier prompts and outputs may be used for product improvement.',
        opt_out_url: 'https://lovable.dev/privacy',
        is_it_safe_for_work: 'Suitable for prototyping. Avoid pasting production secrets, customer data, or proprietary code in prompts.',
        uploads_handling: 'File attachments and project files stored alongside the project. Subject to the same privacy controls as prompts.',

        data_retention: 'Projects retained indefinitely unless deleted by the user.',
        training_policy: 'Free-tier prompts may be used to improve the platform. Paid tiers exclude customer prompts from training.',
        encryption: 'TLS in transit, encrypted at rest.',
        user_control: 'Project deletion, account export, public/private project toggle on paid tiers.',

        source_url: 'https://lovable.dev/privacy',
        logo_url: '/logos/lovable.dev.png',
        last_verified: 'April 29, 2026',
    },

    // Deepgram
    {
        name: 'Deepgram',
        provider: 'Deepgram',
        type: 'consumer',
        description: 'Speech-to-text API used in customer support, meeting transcription, and voice analytics.',
        privacy_score: 82,

        what_happens_to_your_data: 'Audio submitted to the Deepgram API is transcribed and returned. Deepgram offers a "no storage" mode where audio and transcripts are not retained beyond processing.',
        can_you_opt_out: 'Yes. Customers can request the no-storage processing mode and disable model improvement use of their data.',
        opt_out_url: 'https://deepgram.com/privacy',
        is_it_safe_for_work: 'Yes for transcription workloads with appropriate DPA. Customer data is not used for model training when opted out.',
        uploads_handling: 'Audio processed via API, no persistent storage in default-on no-storage mode.',

        data_retention: 'Configurable. Default for most plans is no-storage; customers can opt into storage for analytics.',
        training_policy: 'Customer audio is not used to train models when no-storage mode is enabled.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II, HIPAA-eligible.',
        user_control: 'Storage toggle, account-level data controls, DPA available on enterprise plans.',

        source_url: 'https://deepgram.com/privacy',
        logo_url: '/logos/deepgram.com.jpg',
        last_verified: 'April 29, 2026',
    },

    // --- ENTERPRISE MODELS ---

    {
        name: 'ChatGPT Enterprise',
        provider: 'OpenAI',
        type: 'enterprise',
        description: 'The business version of ChatGPT with strong privacy guarantees.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Your data stays private. OpenAI does NOT use enterprise conversations to train AI models. Your company controls data retention.',
        can_you_opt_out: 'No need - training on your data is already disabled by default for enterprise customers.',
        opt_out_url: 'https://openai.com/enterprise-privacy',
        is_it_safe_for_work: 'Yes. This is designed for business use with confidential data. Your admins control all privacy settings.',
        uploads_handling: 'Documents are processed securely and NOT used to train AI. Your company\'s IT team controls retention policies.',

        // Technical details
        data_retention: 'Controlled by your company. Not kept by OpenAI for training.',
        training_policy: 'Your data is NEVER used to train AI models.',
        encryption: 'Enterprise-grade: SOC 2 Type II, SSO, data encrypted at rest and in transit.',
        user_control: 'Full admin console with data export, retention controls, and dedicated privacy settings.',

        source_url: 'https://openai.com/enterprise-privacy',
        logo_url: '/logos/openai.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Claude Enterprise',
        provider: 'Anthropic',
        type: 'enterprise',
        description: 'Enterprise Claude with complete data isolation and privacy.',
        privacy_score: 97,

        // User-friendly explanations
        what_happens_to_your_data: 'Complete isolation. Your data is never mixed with other customers\' data and is never used to train AI.',
        can_you_opt_out: 'No need - enterprise customers are automatically excluded from any training.',
        opt_out_url: 'https://www.anthropic.com/enterprise',
        is_it_safe_for_work: 'Yes. Built specifically for handling sensitive business and healthcare data. HIPAA-eligible.',
        uploads_handling: 'Documents are processed in your isolated environment and never used for training.',

        // Technical details
        data_retention: 'You decide. Your admins set retention policies.',
        training_policy: 'Strict isolation - your data is never used for training.',
        encryption: 'SOC 2 Type II, HIPAA-eligible, enterprise-grade TLS.',
        user_control: 'Full admin console with SSO, custom retention policies, and complete oversight.',

        source_url: 'https://www.anthropic.com/enterprise',
        logo_url: '/logos/anthropic.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Microsoft 365 Copilot',
        provider: 'Microsoft',
        type: 'enterprise',
        description: 'AI assistant integrated into Microsoft 365 for business.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Your data stays within your Microsoft 365 tenant. Microsoft does NOT use your business data to train AI.',
        can_you_opt_out: 'No need - business data is never used for training.',
        opt_out_url: 'https://learn.microsoft.com/en-us/copilot/microsoft-365/microsoft-365-copilot-privacy',
        is_it_safe_for_work: 'Yes. This is the business product, designed for confidential work. Uses your existing Microsoft 365 security.',
        uploads_handling: 'Files are processed within your Microsoft 365 environment and protected by your existing policies.',

        // Technical details
        data_retention: 'Follows your Microsoft 365 retention policies.',
        training_policy: 'Your tenant data is never used to train AI.',
        encryption: 'Protected by Microsoft 365 Compliance Boundary.',
        user_control: 'Managed via Microsoft Purview and Admin Centre.',

        source_url: 'https://learn.microsoft.com/en-us/copilot/microsoft-365/microsoft-365-copilot-privacy',
        logo_url: '/logos/microsoft.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Gemini for Workspace',
        provider: 'Google',
        type: 'enterprise',
        description: 'Gemini AI for Google Workspace business customers.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Unlike consumer Gemini, your Workspace data is NOT used to train AI and is not reviewed by humans.',
        can_you_opt_out: 'No need - Workspace data is excluded from training by default.',
        opt_out_url: 'https://workspace.google.com/products/gemini/trust-security',
        is_it_safe_for_work: 'Yes. This is the business product with no human review of your data. Very different from consumer Gemini.',
        uploads_handling: 'Documents processed within your Workspace. Not used for training or reviewed by humans.',

        // Technical details
        data_retention: 'Stateless processing. Not retained for AI improvement.',
        training_policy: 'Your Workspace data is never used to train AI.',
        encryption: 'Google enterprise-grade security.',
        user_control: 'Managed by your Workspace admins.',

        source_url: 'https://workspace.google.com/products/gemini/trust-security',
        logo_url: '/logos/workspace.google.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'GitHub Copilot Business',
        provider: 'GitHub/Microsoft',
        type: 'enterprise',
        description: 'Enterprise AI coding assistant with intellectual property protection.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Your code is processed but not stored. GitHub does NOT train AI on your business code.',
        can_you_opt_out: 'No need - business code is never used for training.',
        opt_out_url: 'https://resources.github.com/copilot-trust-center/',
        is_it_safe_for_work: 'Yes. Designed for business use with IP indemnity protection.',
        uploads_handling: 'Code is processed in real-time and not retained.',

        // Technical details
        data_retention: 'Transient processing only - nothing stored.',
        training_policy: 'Your business code is never used to train AI.',
        encryption: 'SOC 2, ISO 27001 certified.',
        user_control: 'Admin controls with IP indemnity protection.',

        source_url: 'https://resources.github.com/copilot-trust-center/',
        logo_url: '/logos/github.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Adobe Firefly Enterprise',
        provider: 'Adobe',
        type: 'enterprise',
        description: 'Enterprise image generation with commercial safety guarantees.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Your creative assets are processed securely and not used to train AI.',
        can_you_opt_out: 'No need - enterprise content is excluded from training.',
        opt_out_url: 'https://www.adobe.com/sensei/generative-ai/firefly/enterprise.html',
        is_it_safe_for_work: 'Yes. Includes IP indemnity - Adobe covers you if there\'s a copyright issue.',
        uploads_handling: 'Images processed in your enterprise environment.',

        // Technical details
        data_retention: 'Enterprise-controlled storage.',
        training_policy: 'Your content is never used to train AI.',
        encryption: 'Adobe enterprise security.',
        user_control: 'Admin Console with IP indemnity.',

        source_url: 'https://www.adobe.com/sensei/generative-ai/firefly/enterprise.html',
        logo_url: '/logos/adobe.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Amazon Bedrock',
        provider: 'AWS',
        type: 'enterprise',
        description: 'AWS managed service for accessing foundation models.',
        privacy_score: 98,

        // User-friendly explanations
        what_happens_to_your_data: 'Your data stays in your AWS account. Amazon never uses your data to train AI models.',
        can_you_opt_out: 'No need - your data is private by default.',
        opt_out_url: 'https://aws.amazon.com/bedrock/security-compliance/',
        is_it_safe_for_work: 'Yes. One of the most private options available. Data never leaves your AWS environment.',
        uploads_handling: 'All data stays within your AWS account with your security controls.',

        // Technical details
        data_retention: 'You control retention via AWS policies.',
        training_policy: 'Your data is never used to train AI.',
        encryption: 'AWS KMS, HIPAA, SOC 2 compliant.',
        user_control: 'Full AWS IAM policies and VPC isolation.',

        source_url: 'https://aws.amazon.com/bedrock/security-compliance/',
        logo_url: '/logos/aws.amazon.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Azure OpenAI Service',
        provider: 'Microsoft',
        type: 'enterprise',
        description: 'OpenAI models hosted on Microsoft Azure with enterprise controls.',
        privacy_score: 97,

        // User-friendly explanations
        what_happens_to_your_data: 'Your data stays in your Azure environment. Microsoft and OpenAI do not use it to train AI.',
        can_you_opt_out: 'No need - enterprise data is never used for training.',
        opt_out_url: 'https://learn.microsoft.com/en-us/legal/cognitive-services/openai/data-privacy',
        is_it_safe_for_work: 'Yes. Enterprise-grade security with Azure compliance.',
        uploads_handling: 'Data processed within your Azure tenant.',

        // Technical details
        data_retention: 'You control retention.',
        training_policy: 'Your data is never used to train AI.',
        encryption: 'Azure compliance: SOC 2, ISO, HIPAA.',
        user_control: 'Azure RBAC, content filtering, data residency controls.',

        source_url: 'https://learn.microsoft.com/en-us/legal/cognitive-services/openai/data-privacy',
        logo_url: '/logos/azure.microsoft.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Cohere Command R+',
        provider: 'Cohere',
        type: 'enterprise',
        description: 'Enterprise AI for retrieval and generation tasks.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'Your data is processed securely. Cohere does not train on customer data.',
        can_you_opt_out: 'No need - customer data is excluded from training.',
        opt_out_url: 'https://cohere.com/security',
        is_it_safe_for_work: 'Yes. Built for enterprise use with strong privacy controls.',
        uploads_handling: 'Documents processed securely within your environment.',

        // Technical details
        data_retention: 'You define retention policies.',
        training_policy: 'Your data is never used to train AI.',
        encryption: 'SOC 2, HIPAA-ready.',
        user_control: 'Enterprise admin controls.',

        source_url: 'https://cohere.com/security',
        logo_url: '/logos/cohere.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Writer',
        provider: 'Writer',
        type: 'enterprise',
        description: 'Enterprise AI writing and content platform.',
        privacy_score: 95,

        // User-friendly explanations
        what_happens_to_your_data: 'You own your data. Writer does not use customer data to train models.',
        can_you_opt_out: 'No need - your data is private by default.',
        opt_out_url: 'https://writer.com/security',
        is_it_safe_for_work: 'Yes. Built specifically for enterprise content with full data ownership.',
        uploads_handling: 'Content stays within your organisation.',

        // Technical details
        data_retention: 'You own and control your data.',
        training_policy: 'Your data is never used to train AI.',
        encryption: 'SOC 2, HIPAA, PCI compliant.',
        user_control: 'Full admin controls, option for custom models.',

        source_url: 'https://writer.com/security',
        logo_url: '/logos/writer.com.png',
        last_verified: 'March 23, 2026'
    },
    {
        name: 'Glean',
        provider: 'Glean',
        type: 'enterprise',
        description: 'Enterprise AI search across your company\'s knowledge.',
        privacy_score: 92,

        // User-friendly explanations
        what_happens_to_your_data: 'Glean indexes your company data but doesn\'t train AI on it.',
        can_you_opt_out: 'No need - your data is never used for training.',
        opt_out_url: 'https://www.glean.com/trust',
        is_it_safe_for_work: 'Yes. Respects your existing permissions - people only see what they\'re allowed to see.',
        uploads_handling: 'Documents indexed with permission-aware access.',

        // Technical details
        data_retention: 'Enterprise search index.',
        training_policy: 'Your content is never used to train AI.',
        encryption: 'SOC 2 compliant.',
        user_control: 'Permissions-aware access controls.',

        source_url: 'https://www.glean.com/trust',
        logo_url: '/logos/glean.com.png',
        last_verified: 'March 23, 2026'
    },

    // Salesforce Einstein
    {
        name: 'Salesforce Einstein',
        provider: 'Salesforce',
        type: 'enterprise',
        description: 'AI layer embedded across the Salesforce platform including Einstein Copilot, predictive scoring, and generative features in Sales Cloud, Service Cloud, and beyond.',
        privacy_score: 70,
        what_happens_to_your_data: 'Einstein processes CRM data within your Salesforce org. Salesforce states customer data is not used to train foundation models that serve other customers. Data stays within your contracted Salesforce environment.',
        can_you_opt_out: 'Individual Einstein features can be enabled or disabled by Salesforce admins at the org or profile level. Check your Salesforce DPA and order form for AI-specific data processing terms.',
        is_it_safe_for_work: 'Generally appropriate for enterprise use given Salesforce\'s DPA commitments, but review the specific Einstein feature being used. Einstein Copilot with third-party LLM grounding requires additional review.',
        uploads_handling: 'Files and attachments in Salesforce may be processed by Einstein for classification and summarisation features depending on which products are enabled.',
        data_retention: 'Governed by your Salesforce contract and DPA. Einstein does not impose separate retention periods beyond your org configuration.',
        training_policy: 'Not disclosed in published policy',
        encryption: 'Data encrypted in transit and at rest. Salesforce Shield available for enhanced encryption at the field level.',
        user_control: 'Admins control Einstein feature availability by profile and permission set. Full audit logging available via Salesforce Shield Event Monitoring.',
        source_url: 'https://www.salesforce.com/company/privacy/',
        logo_url: '/logos/salesforce.com.png',
        last_verified: 'April 20, 2026',
    },

    // Slack AI
    {
        name: 'Slack AI',
        provider: 'Salesforce',
        type: 'enterprise',
        description: 'AI features built into Slack including message summaries, thread recaps, and search powered by the Einstein platform.',
        privacy_score: 50,
        what_happens_to_your_data: 'Slack AI processes your messages to generate summaries and search results. Data handling follows your workspace\'s existing Slack data retention settings.',
        can_you_opt_out: 'Workspace admins can disable Slack AI features entirely. Individual users cannot opt out if an admin has enabled them.',
        is_it_safe_for_work: 'Use with caution for sensitive conversations. Ensure your workspace DPA with Salesforce is in place before enabling AI features on channels containing confidential data.',
        uploads_handling: 'Files and messages in channels where Slack AI is active may be processed to power summarisation features.',
        data_retention: 'Follows workspace admin retention settings. Slack AI does not create separate retention periods.',
        training_policy: 'Not disclosed in published policy',
        encryption: 'Data encrypted in transit and at rest. Enterprise Key Management available on Enterprise Grid.',
        user_control: 'Admins control AI feature availability. Users can delete their own messages subject to workspace retention policy.',
        source_url: 'https://slack.com/trust/privacy/privacy-policy',
        logo_url: '/logos/slack.com.png',
        last_verified: 'April 20, 2026',
    },

    // Zoom AI Companion
    {
        name: 'Zoom AI Companion',
        provider: 'Zoom',
        type: 'enterprise',
        description: 'AI meeting assistant built into Zoom that generates summaries, transcripts, action items, and smart replies.',
        privacy_score: 45,
        what_happens_to_your_data: 'Meeting audio, video, and transcripts are processed by Zoom AI. Summaries and transcripts can be shared automatically with participants and absent colleagues.',
        can_you_opt_out: 'Account admins can disable AI Companion features. Meeting hosts can toggle recording and transcript features per meeting. Participants are notified when AI Companion is active.',
        is_it_safe_for_work: 'Requires careful configuration before use in meetings involving sensitive or legally privileged information. Confirm your Zoom data processing addendum covers AI features.',
        uploads_handling: 'Meeting recordings stored in Zoom cloud or local storage per account settings. AI-generated summaries stored in Zoom and may be emailed to participants.',
        data_retention: 'Meeting transcripts and summaries retained per account admin settings. Zoom cloud recordings follow the retention period configured by the account owner.',
        training_policy: 'Not disclosed in published policy',
        encryption: 'End-to-end encryption available for meetings (requires configuration). Data at rest encrypted in Zoom\'s cloud storage.',
        user_control: 'Hosts control AI features per meeting. Admins set organisation-wide defaults. Participants can object to AI processing prior to joining.',
        source_url: 'https://explore.zoom.us/en/privacy/',
        logo_url: '/logos/zoom.us.png',
        last_verified: 'April 20, 2026',
    },

    // Atlassian Intelligence
    {
        name: 'Atlassian Intelligence',
        provider: 'Atlassian',
        type: 'enterprise',
        description: 'AI features embedded in Jira, Confluence, and Loom for summarisation, ticket drafting, and search.',
        privacy_score: 82,

        what_happens_to_your_data: 'Your Jira, Confluence, and Loom content is processed to generate AI responses. Atlassian does not use customer data to train its own or third-party foundation models. Data stays within your existing Atlassian cloud region.',
        can_you_opt_out: 'Workspace admins can disable Atlassian Intelligence features per product at the organisation level.',
        opt_out_url: 'https://support.atlassian.com/atlassian-intelligence/',
        is_it_safe_for_work: 'Yes. Atlassian is SOC 2, ISO 27001, and ISO 27018 certified, with a public DPA and GDPR commitments. Suitable for regulated industries with admin controls in place.',
        uploads_handling: 'Attached documents and images processed inside your Atlassian cloud region. Not retained by the AI provider beyond the request.',

        data_retention: 'Processed transiently for each request. No long-term retention outside your existing Atlassian data.',
        training_policy: 'Customer data is not used to train foundation models.',
        encryption: 'TLS in transit, AES-256 at rest. Regional data residency available on enterprise plans.',
        user_control: 'Org admin controls per product, SSO, audit logs, and DPA on Enterprise plans.',

        source_url: 'https://www.atlassian.com/trust/privacy/privacy-policy',
        logo_url: '/logos/atlassian.com.png',
        last_verified: 'April 22, 2026',
    },

    // Synthesia
    {
        name: 'Synthesia',
        provider: 'Synthesia',
        type: 'enterprise',
        description: 'AI avatar video generation for corporate training, internal comms, and marketing.',
        privacy_score: 78,

        what_happens_to_your_data: 'Scripts and uploaded assets are processed to generate videos. Custom avatars require explicit written consent from the person being cloned. Videos are stored in your Synthesia workspace.',
        can_you_opt_out: 'Stock avatar use requires no opt-out. Custom avatars can only be created with documented consent. Workspace admins control who can generate and share videos.',
        opt_out_url: 'https://www.synthesia.io/privacy-notice',
        is_it_safe_for_work: 'Yes for standard training and comms use. Extra care needed for custom avatars (GDPR Article 9 biometric data considerations).',
        uploads_handling: 'Scripts, voice samples, and image uploads processed to generate videos. Stored in workspace until deleted.',

        data_retention: 'Content retained until the workspace owner deletes it. Avatars and voice clones retained until consent is withdrawn.',
        training_policy: 'Customer content is not used to train foundation models. Consent required for avatar training data.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II and ISO 27001 certified.',
        user_control: 'Workspace admin console, per-video sharing controls, avatar consent management, SSO on enterprise plans.',

        source_url: 'https://www.synthesia.io/privacy-notice',
        logo_url: '/logos/synthesia.io.png',
        last_verified: 'April 22, 2026',
    },

    // Harvey AI
    {
        name: 'Harvey AI',
        provider: 'Harvey',
        type: 'enterprise',
        description: 'Legal AI assistant built for law firms and in-house legal teams, with document analysis and drafting.',
        privacy_score: 88,

        what_happens_to_your_data: 'Your documents, prompts, and outputs stay within your tenant. Harvey operates on a zero-retention basis with its underlying model providers. No customer data is used for training.',
        can_you_opt_out: 'Not required. Harvey\'s default is no training, zero retention with foundation model providers, and full tenant isolation.',
        opt_out_url: 'https://www.harvey.ai/contact',
        is_it_safe_for_work: 'Yes. Designed for legally privileged content. SOC 2 Type II, ISO 27001, GDPR compliant, signed DPAs as standard.',
        uploads_handling: 'Documents processed inside your tenant and not retained by the foundation model provider. Customer holds the data.',

        data_retention: 'Customer-controlled. Zero retention with upstream model providers.',
        training_policy: 'Customer data is never used to train Harvey or third-party foundation models.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II, ISO 27001.',
        user_control: 'Per-matter access controls, admin audit logs, SSO, DPA, regional data residency options.',

        source_url: 'https://www.harvey.ai/privacy',
        logo_url: '/logos/harvey.ai.png',
        last_verified: 'April 22, 2026',
    },

    // Gong
    {
        name: 'Gong',
        provider: 'Gong.io',
        type: 'enterprise',
        description: 'Revenue intelligence platform that records, transcribes, and analyses sales calls and emails.',
        privacy_score: 72,

        what_happens_to_your_data: 'Sales calls, emails, and meeting metadata are captured, transcribed, and analysed. Recordings are stored in Gong\'s cloud. Participants must be notified before recording.',
        can_you_opt_out: 'Participants must be notified and, in some jurisdictions, provide consent before recording. Admins control retention and sharing policies.',
        opt_out_url: 'https://www.gong.io/privacy-policy/',
        is_it_safe_for_work: 'Use with clear policies. Recording consent laws vary by jurisdiction (two-party consent in parts of the US and EU). Conduct a DPIA before rollout.',
        uploads_handling: 'Call recordings, transcripts, and CRM data stored in Gong\'s cloud. Processed to generate insights and coaching recommendations.',

        data_retention: 'Retained per account settings. Default retention is typically 13 months; admins can extend or shorten.',
        training_policy: 'Customer data is not used to train foundation models. Aggregated, de-identified data may be used for industry benchmarks.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II, ISO 27001, GDPR compliant.',
        user_control: 'Admin console, per-rep recording controls, retention rules, access logs, SSO, DPA.',

        source_url: 'https://www.gong.io/privacy-policy/',
        logo_url: '/logos/gong.io.png',
        last_verified: 'April 22, 2026',
    },

    // Slack AI Agents
    {
        name: 'Slack AI Agents',
        provider: 'Salesforce',
        type: 'enterprise',
        description: 'Salesforce-built AI agents that automate workflows inside Slack channels.',
        privacy_score: 80,

        what_happens_to_your_data: 'Channel messages, files, and metadata processed by AI agents to perform tasks. Salesforce states customer data is not used to train Slack\'s or third-party foundation models.',
        can_you_opt_out: 'Workspace admins control which channels agents can access and which agents are enabled.',
        opt_out_url: 'https://slack.com/trust/privacy/privacy-policy',
        is_it_safe_for_work: 'Yes for standard internal use with appropriate admin configuration. DPIA recommended before deploying agents on regulated channels.',
        uploads_handling: 'Files and message content processed by configured AI providers under Slack\'s sub-processor agreements.',

        data_retention: 'Processed transiently. Agent outputs follow Slack\'s standard retention controls.',
        training_policy: 'Customer data is not used to train Slack\'s or third-party LLMs.',
        encryption: 'TLS in transit, AES-256 at rest. SOC 2 Type II, ISO 27001, HIPAA-eligible.',
        user_control: 'Workspace admin console, channel-level controls, SSO, SCIM, audit logs, DPA.',

        source_url: 'https://slack.com/trust/privacy/privacy-policy',
        logo_url: '/logos/slack.com.png',
        last_verified: 'April 29, 2026',
    },
];
