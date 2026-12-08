// training-status.test.ts — the directory's "Training policy" badge.
// Run: node --test test/training-status.test.ts   (Node strips the types)
//
// These tests cover one rule: a vendor that does not train, but says the
// providers it passes your data to may train or follow their own policies,
// gets "Check policy", not "No training". A wrong green badge is the worst
// mistake this site can make, so the rule may only ever take a badge away.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classifyTraining } from '../src/lib/trainingStatus.ts';

// Live training_policy wording from the models table, 8 December 2026.
const OTHERS_MAY_TRAIN: Record<string, string> = {
    OpenRouter:
        'Does not train on your content. OpenRouter states it does not use your inputs or outputs for model training. You can opt in to let OpenRouter use your prompts to improve the product, in exchange for a 1% discount; this is off by default. The individual AI providers that OpenRouter routes to have their own policies, and some may train on your prompts. OpenRouter labels these providers and lets you block routing to them in your account settings, with separate settings for paid and free models.',
    'Hugging Face Inference Providers':
        "Does not train on your content. The Inference Providers documentation states that Hugging Face does not store any user data for training purposes and does not store request bodies or responses. How each external provider handles data is governed by that provider's own policies.",
    HuggingChat:
        'Does not train on your content. The policy states that Hugging Face does not store any user data for training purposes. External model providers handle data under their own policies.',
};

for (const [name, text] of Object.entries(OTHERS_MAY_TRAIN)) {
    test(`${name}: providers may train, so no green badge`, () => {
        assert.equal(classifyTraining(text), 'unknown');
    });
}

test('a plain denial with no provider caveat is still "No training"', () => {
    // Live Scite wording.
    assert.equal(
        classifyTraining('Does not train on your content. The policy states that Customer Data is not used to train, fine-tune, retrain or otherwise improve any large language models or other AI/ML systems.'),
        'no_training',
    );
});

test('"neither we nor our providers train" keeps the badge it has on main', () => {
    // Live Notion AI wording. It is "Check policy" on main because of the "no
    // right to train its own models" sentence; this rule must not change that.
    assert.equal(
        classifyTraining('Does not train on your content. Neither Notion nor its AI providers use your customer data to train models. Contracts with every provider in the chain, including inference providers, prohibit training on your data. Using Notion AI gives Notion no right to train its own models on your data.'),
        'unknown',
    );
});

test('a provider ban on training is not read as providers training', () => {
    assert.equal(
        classifyTraining('Does not train on your content. Its contracts forbid model providers from training on your data.'),
        'no_training',
    );
});

test('"trains" and "opt-out" badges are unchanged', () => {
    assert.equal(classifyTraining('Used to train AI. Human reviewers may access your chats.'), 'trains');
    assert.equal(
        classifyTraining('Used to train AI models unless manually opted out in settings. Third-party providers may train on your data.'),
        'opt_out',
    );
});
