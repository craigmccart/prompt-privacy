import React from 'react';
import { useReveal } from '../lib/useReveal';

interface RedactedProps {
  children: React.ReactNode;
  /** Tint the censor bar with the accent teal (for hero / headline moments). */
  accent?: boolean;
  /** Delay the wipe, in ms, for staggered reveals. */
  delay?: number;
  className?: string;
  /** Render as a block-level element instead of inline. */
  as?: 'span' | 'div';
}

/**
 * Signature detail. Renders its children under a solid redaction bar that wipes
 * away when scrolled into view. The value is always present in the DOM, so it is
 * accessible, selectable and SEO-safe; reduced-motion simply drops the bar.
 */
const Redacted: React.FC<RedactedProps> = ({
  children,
  accent = false,
  delay = 0,
  className = '',
  as = 'span',
}) => {
  const [ref, revealed] = useReveal<HTMLElement>();
  const Tag = as as 'span';

  return (
    <Tag
      ref={ref as React.RefObject<HTMLSpanElement>}
      className={`redact-reveal${accent ? ' redact-reveal--accent' : ''}${
        revealed ? ' is-revealed' : ''
      } ${className}`}
      style={delay ? ({ '--reveal-delay': `${delay}ms` } as React.CSSProperties) : undefined}
    >
      {children}
    </Tag>
  );
};

export default Redacted;
