// Classify a vendor's free-text training_policy into a coarse status.
//
// NOTE: this is a conservative heuristic over prose and is deliberately biased
// toward NOT claiming "no training" unless the text clearly says so. A compliance
// tool must never show a green "No training" badge for a vendor that trains on
// user data by default. The robust long-term fix is a dedicated enum emitted by
// the scanner's model analysis and validated in backend/schemas.py; until then, this keeps
// the directory honest.

export type TrainingStatus = 'no_training' | 'opt_out' | 'trains' | 'unknown';

// Phrases that mention opting out only to say there is no opt-out, or no need
// for one: "no opt-out is needed", "you cannot opt out", "nothing to opt out of".
// They are blanked before any other check, so they don't count as an opt-out and
// their "no" / "cannot" is not read as a negation of training either ("you cannot
// opt out of training" must never become a green "No training").
const NEGATED_OPT_OUT: RegExp[] = [
    /\bno\s+(?:need\s+(?:to|for\s+an?)\s+|way\s+to\s+|option\s+to\s+)?opt[\s-]?outs?\b/g,
    /\bnothing\s+to\s+opt[\s-]?out\b/g,
    /\b(?:do(?:es)?\s+not|don['’]?t|doesn['’]?t|never)\s+(?:need|have)\s+to\s+opt[\s-]?out\b/g,
    /\b(?:do(?:es)?\s+not|don['’]?t|doesn['’]?t)\s+(?:offer|provide|have)\s+(?:an?\s+|any\s+)?opt[\s-]?outs?\b/g,
    /\b(?:cannot|can['’]?t|unable\s+to|not\s+(?:possible|able|required|necessary|needed)\s+to)\s+opt[\s-]?out\b/g,
    /\bwithout\s+(?:an?|any|needing\s+to|having\s+to)\s+opt[\s-]?outs?\b/g,
    /\bopt[\s-]?outs?\s+(?:(?:is|are)(?:\s+not|n['’]?t)|not)\b/g,
];

// A sentence where training only happens once the user opts in ("chats are used
// to train our models only if you opt in") describes opt-in training, not
// training by default.
const OPT_IN_GATED_SENTENCE =
    /[^.!?;]*\b(?:if|when|once|after)\s+(?:you|users?|customers?)\s+(?:have\s+|are\s+)?(?:explicitly\s+|choose\s+to\s+)?opt(?:s|ed)?[\s-]?in\b[^.!?;]*/g;

// The vendor may not train, but the text says other companies (the model
// providers it passes your data to) may train, or follow their own policies.
// "No training" would then promise more than the text does, so it gets "Check policy".
const OTHERS_MAY_TRAIN =
    /\b(?:providers?|partners?|third[\s-]part(?:y|ies))\b[^.!?;]{0,80}?(?:\bown\s+(?:privacy\s+)?(?:polic(?:y|ies)|terms)\b|\b(?:may|can|might)\s+(?:also\s+)?train)/;

export function classifyTraining(policy?: string | null): TrainingStatus {
    if (!policy) return 'unknown';
    const t = policy.toLowerCase().trim();
    if (!t || t.includes('not specified') || t === 'unknown') return 'unknown';

    // Explicitly non-committal — never assert a status from a "we don't say" policy.
    if (/not\s+(?:explicitly\s+)?(?:stated|specified|clear|disclosed|mentioned)/.test(t) ||
        /\b(?:unclear|not\s+disclosed|no\s+information)\b/.test(t)) {
        return 'unknown';
    }

    const tScan = NEGATED_OPT_OUT.reduce((s, re) => s.replace(re, ' '), t);

    // Opt-out available ⇒ trains by default but can be turned off.
    // Note the plural/tense forms: "opts out", "opted out", "opting out".
    // Opt-in is deliberately NOT here: an opt-in vendor doesn't train by default.
    const optOut = /\bopt(?:s|ed|ing)?[\s-]?out\b/.test(tScan);

    // Explicit negation of training.
    const negTrain =
        /\bnot\s+used\s+(?:for|to)\b[^.!?]{0,20}\btrain/.test(tScan) ||
        /\b(do(?:es)?\s+not|don['’]?t|never|will\s+not|won['’]?t|cannot|can['’]?t|no\s+longer|not)\b[^.!?]{0,20}\btrain/.test(tScan) ||
        /\bno\s+(?:model\s+)?training\b/.test(tScan) ||
        /\bexcluded\s+from\s+(?:model\s+)?training\b/.test(tScan);

    // Affirmative training — but blank out negated "(not) used to train" clauses
    // FIRST so "data is NOT used to train" is not read as an affirmative.
    const tAffirm = tScan
        .replace(/\bnot\s+used\s+(?:for|to)\b[^.!?]{0,20}\btrain\w*/g, ' ')
        .replace(/\b(?:do(?:es)?\s+not|don['’]?t|never|will\s+not|won['’]?t|cannot|can['’]?t)\b[^.!?]{0,20}\btrain\w*/g, ' ');
    const affirms = (s: string) =>
        /\bused\s+to\s+(?:improve\s+(?:and\s+)?)?train\b/.test(s) ||
        /\b(is|are|may\s+be|can\s+be|will\s+be|being)\s+used\s+(?:to|for)\b[^.!?]{0,25}\btrain/.test(s) ||
        /\bwe\s+(?:use|may\s+use)\b[^.!?]{0,40}\btrain/.test(s) ||
        /\b(?:your|user)\s+(?:data|content|inputs?|prompts?|conversations?)\b[^.!?]{0,30}\bto\s+train/.test(s) ||
        /\bto\s+train\s+(?:and\s+(?:improve|enhance)\s+)?(?:our|its|their|the)?\s*models?\b/.test(s) ||
        /\btrain\s+(?:proprietary\s+|our\s+|its\s+|their\s+|the\s+)?(?:safety\s+)?(?:algorithms?|systems?|networks?|ai\b)/.test(s) ||
        // The scanner's opener, "Trains on your content by default." Anchored to the
        // start of a sentence so "doesn't train on your content" can't match.
        /(?:^|[.!?;]\s+)(?:we\s+|it\s+)?trains?\s+on\s+(?:your|users?|customers?)\b/.test(s);
    const affirmTrain = affirms(tAffirm);
    const affirmByDefault = affirms(tAffirm.replace(OPT_IN_GATED_SENTENCE, ' '));

    // A conditional negation ("not used to train WHEN X") is not an unconditional
    // "no training" claim — don't over-promise privacy.
    const conditional = /\b(?:when|if|provided|as\s+long\s+as|only\s+(?:if|when))\b/.test(t);

    if (optOut) return 'opt_out';
    if (negTrain && affirmTrain) return 'unknown';        // mixed (e.g. free trains, pro doesn't)
    if (negTrain) return conditional || OTHERS_MAY_TRAIN.test(t) ? 'unknown' : 'no_training';
    // Training only after an opt-in isn't "by default", but with no explicit
    // "does not train" it can't be green either.
    if (affirmTrain) return affirmByDefault ? 'trains' : 'unknown';
    return 'unknown';
}

// Presentation metadata for the directory / compare chips.
export const TRAINING_LABEL: Record<TrainingStatus, string> = {
    no_training: 'No training',
    opt_out: 'Trains · opt-out',
    trains: 'Trains by default',
    unknown: 'Check policy',
};

// Tailwind text-colour class per status. Score tokens, so right in both themes.
export const TRAINING_CLASS: Record<TrainingStatus, string> = {
    no_training: 'text-score-good',
    opt_out: 'text-score-warning',
    trains: 'text-score-danger',
    unknown: 'text-foreground-muted',
};
