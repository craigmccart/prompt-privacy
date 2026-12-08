import React from 'react';

interface LogoProps {
    className?: string;
    showText?: boolean;
}

/**
 * PromptPrivacy mark: a prompt-input box holding a redaction bar and a blinking
 * caret, tying the product's two ideas together - you type a prompt, we tell you
 * what stays private. The box and bar inherit `currentColor`; the caret is the
 * brand teal. Reduced-motion users get a static caret (handled in index.css).
 */
const Logo: React.FC<LogoProps> = ({ className = "h-8 w-8", showText = true }) => {
    return (
        <div className="flex items-center gap-2.5">
            <div className={`relative flex items-center justify-center ${className}`}>
                <svg
                    viewBox="0 0 32 32"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    className="w-full h-full"
                    aria-hidden="true"
                >
                    {/* Prompt box */}
                    <rect
                        x="2.5" y="6.5" width="27" height="19" rx="5"
                        stroke="currentColor" strokeWidth="2"
                    />
                    {/* Redaction bar (the private value) */}
                    <rect
                        x="7" y="13.5" width="11.5" height="5" rx="1.5"
                        fill="currentColor"
                    />
                    {/* Blinking caret, from its own token in each theme. */}
                    <rect
                        className="caret-blink"
                        x="21" y="12" width="2.2" height="8" rx="1.1"
                        style={{ fill: 'hsl(var(--logo-caret))' }}
                    />
                </svg>
            </div>

            {showText && (
                <span className="font-display font-bold text-lg tracking-tight leading-none">
                    PromptPrivacy
                </span>
            )}
        </div>
    );
};

export default Logo;
