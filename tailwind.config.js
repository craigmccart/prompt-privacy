/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        surface: {
          DEFAULT: 'hsl(var(--surface) / <alpha-value>)',
          raised: 'hsl(var(--surface-raised) / <alpha-value>)',
          bright: 'hsl(var(--surface-bright) / <alpha-value>)',
          dim: 'hsl(var(--surface-dim) / <alpha-value>)',
        },
        foreground: {
          DEFAULT: 'hsl(var(--fg) / <alpha-value>)',
          muted: 'hsl(var(--fg-muted) / <alpha-value>)',
        },
        border: {
          DEFAULT: 'hsl(var(--border) / <alpha-value>)',
          strong: 'hsl(var(--border-strong) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent) / <alpha-value>)',
          hover: 'hsl(var(--accent-hover) / <alpha-value>)',
          link: 'hsl(var(--accent) / <alpha-value>)',
          muted: 'hsl(var(--accent) / 0.12)',
        },
        score: {
          good: 'hsl(var(--good) / <alpha-value>)',
          warning: 'hsl(var(--warning) / <alpha-value>)',
          danger: 'hsl(var(--danger) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['"Schibsted Grotesk Variable"', 'system-ui', '-apple-system', 'sans-serif'],
        display: ['"Cabinet Grotesk"', '"Schibsted Grotesk Variable"', 'system-ui', 'sans-serif'],
        mono: ['"IBM Plex Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      maxWidth: {
        prose: '720px',
        content: '1080px',
      },
    },
  },
  plugins: [],
};
