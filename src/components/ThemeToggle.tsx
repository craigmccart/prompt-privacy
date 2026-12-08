import { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { currentTheme, setTheme, type Theme } from '../lib/theme';

/**
 * Header switch between the light theme (the default) and dark.
 *
 * The button names the theme it switches to, with a word as well as an icon,
 * so it never relies on the icon alone. The spoken name carries the same word
 * (WCAG 2.5.3, Label in Name).
 */
export default function ThemeToggle() {
    const [theme, setThemeState] = useState<Theme>(currentTheme);
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    const Icon = next === 'dark' ? Moon : Sun;

    return (
        <button
            type="button"
            onClick={() => {
                setTheme(next);
                setThemeState(next);
            }}
            className="btn-ghost px-2.5 py-1.5"
            aria-label={`Switch to ${next} theme`}
        >
            <Icon size={16} aria-hidden="true" />
            <span>{next === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
    );
}
