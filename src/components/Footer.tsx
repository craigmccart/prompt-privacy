import React from 'react';
import { Link } from 'react-router-dom';
import { Github, Mail } from 'lucide-react';
import Logo from './Logo';
import { reopenConsentBanner } from '../lib/consent';

const Footer: React.FC = () => {
    return (
        <footer className="border-t border-border mt-auto py-10">
            <div className="max-w-content mx-auto px-4 sm:px-6">
                <div className="flex flex-col sm:flex-row justify-between items-start gap-8">
                    <div className="space-y-3">
                        <Logo className="h-6 w-6" />
                        <p className="text-xs text-foreground-muted max-w-xs leading-relaxed">
                            Dated, defensible privacy assessments of AI tools, rescanned weekly where the vendor lets us read the policy.
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground-muted">
                        <Link to="/directory" className="hover:text-foreground transition-colors">Directory</Link>
                        <Link to="/changes" className="hover:text-foreground transition-colors">Changes</Link>
                        <Link to="/guides" className="hover:text-foreground transition-colors">Knowledge Base</Link>
                        <Link to="/compliance-checker" className="hover:text-foreground transition-colors">Compliance Checker</Link>
                        <Link to="/about" className="hover:text-foreground transition-colors">About</Link>
                        <Link to="/ai-transparency" className="hover:text-foreground transition-colors">AI Transparency</Link>
                        <Link to="/privacy" className="hover:text-foreground transition-colors">Privacy</Link>
                        <Link to="/cookies" className="hover:text-foreground transition-colors">Cookies</Link>
                        <Link to="/terms" className="hover:text-foreground transition-colors">Terms</Link>
                        {/* GDPR Art. 7(3): withdrawing consent must be as easy as giving it,
                            so the choice is reachable from every page, not just the banner. */}
                        <button
                            type="button"
                            onClick={reopenConsentBanner}
                            className="hover:text-foreground transition-colors text-left"
                        >
                            Cookie settings
                        </button>
                    </div>
                </div>

                <div className="mt-8 pt-6 border-t border-border flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                    <p className="text-xs text-foreground-muted font-mono">
                        &copy; 2026 PromptPrivacy
                    </p>
                    <div className="flex items-center gap-4 text-foreground-muted">
                        <a href="https://github.com/craigmccart/prompt-privacy" target="_blank" rel="noopener noreferrer" className="hover:text-accent transition-colors" aria-label="GitHub repository"><Github size={18} /></a>
                        <a href="mailto:support@promptprivacy.com" className="hover:text-accent transition-colors" aria-label="Email"><Mail size={18} /></a>
                    </div>
                </div>
            </div>
        </footer>
    );
};

export default Footer;
