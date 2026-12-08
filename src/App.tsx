import { Routes, Route, Link, useLocation, Navigate } from 'react-router-dom';
import { lazy, Suspense, useState, useEffect } from 'react';
import Footer from './components/Footer';
import Logo from './components/Logo';
import LandingPage from './pages/LandingPage';
import CookieConsent from './components/CookieConsent';
import FeedbackButton from './components/FeedbackButton';
import ThemeToggle from './components/ThemeToggle';
import { Menu, X as CloseIcon } from 'lucide-react';
import { Analytics } from '@vercel/analytics/react';
import { onConsentChange, readConsent } from './lib/consent';

const ComplianceChecker = lazy(() => import('./pages/ComplianceChecker'));
const ModelDirectory = lazy(() => import('./pages/ModelDirectory'));
const ModelPage = lazy(() => import('./pages/ModelPage'));
const Guides = lazy(() => import('./pages/Guides'));
const Privacy = lazy(() => import('./pages/Privacy'));
const Cookies = lazy(() => import('./pages/Cookies'));
const About = lazy(() => import('./pages/About'));
const ComparePage = lazy(() => import('./pages/ComparePage'));
const Methodology = lazy(() => import('./pages/Methodology'));
const ChangesFeed = lazy(() => import('./pages/ChangesFeed'));
const Terms = lazy(() => import('./pages/Terms'));
const AiTransparency = lazy(() => import('./pages/AiTransparency'));
const NotFound = lazy(() => import('./pages/NotFound'));

function PageLoader() {
  return (
    <div className="flex items-center justify-center min-h-[40vh]">
      <div className="w-6 h-6 border-2 border-border border-t-accent rounded-full animate-spin" />
    </div>
  );
}

function App() {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  // Analytics stays unmounted — script never fetched, no request made — until
  // the user actively opts in. Re-reads on change so accepting takes effect
  // immediately and rejecting later unmounts it.
  const [analyticsAllowed, setAnalyticsAllowed] = useState(() => readConsent()?.analytics === true);
  useEffect(() => onConsentChange(state => setAnalyticsAllowed(state.analytics)), []);

  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location]);

  const navLinks = [
    { to: '/directory', label: 'Directory' },
    { to: '/changes', label: 'Changes' },
    { to: '/compare', label: 'Compare' },
    { to: '/methodology', label: 'Methodology' },
    { to: '/compliance-checker', label: 'Compliance Checker' },
    { to: '/about', label: 'About' },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      {/* WCAG 2.4.1 (Bypass Blocks). Every page carries the same six-item nav,
          so a keyboard or screen-reader user otherwise tabs through all of it
          before reaching the content. Visually hidden until focused. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[200] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-accent focus:text-surface-dim focus:font-semibold"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-50 bg-surface-dim/85 backdrop-blur-sm border-b border-border">
        <div className="max-w-content mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center" aria-label="PromptPrivacy home">
            <Logo className="h-7 w-7" />
          </Link>

          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map(link => {
              const active = location.pathname === link.to;
              return (
                <Link
                  key={link.to}
                  to={link.to}
                  aria-current={active ? 'page' : undefined}
                  className={`relative px-3 py-1.5 text-sm transition-colors after:absolute after:left-3 after:right-3 after:-bottom-px after:h-px after:origin-left after:bg-accent after:transition-transform after:duration-200 ${
                    active
                      ? 'text-accent font-semibold after:scale-x-100'
                      : 'text-foreground-muted hover:text-foreground after:scale-x-0'
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1">
            <ThemeToggle />
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="md:hidden btn-ghost p-2"
              aria-label="Toggle menu"
            >
              {isMobileMenuOpen ? <CloseIcon size={20} /> : <Menu size={20} />}
            </button>
          </div>
        </div>

        {isMobileMenuOpen && (
          <div className="md:hidden animate-fade-in border-t border-border">
            <nav className="flex flex-col p-2">
              {navLinks.map(link => {
                const active = location.pathname === link.to;
                return (
                  <Link
                    key={link.to}
                    to={link.to}
                    aria-current={active ? 'page' : undefined}
                    className={`px-3 py-2.5 text-sm transition-colors ${
                      active
                        ? 'text-accent font-semibold'
                        : 'text-foreground-muted hover:text-foreground'
                    }`}
                  >
                    {link.label}
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </header>

      <main id="main-content" tabIndex={-1} className="flex-grow">
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<LandingPage />} />
            <Route path="/directory" element={<ModelDirectory />} />
            <Route path="/model/:slug" element={<ModelPage />} />
            <Route path="/compliance-checker" element={<ComplianceChecker />} />
            <Route path="/guides" element={<Guides />} />
            <Route path="/knowledge-base" element={<Navigate to="/guides" replace />} />
            <Route path="/privacy" element={<Privacy />} />
            <Route path="/cookies" element={<Cookies />} />
            <Route path="/about" element={<About />} />
            <Route path="/compare" element={<ComparePage />} />
            <Route path="/methodology" element={<Methodology />} />
            <Route path="/changes" element={<ChangesFeed />} />
            <Route path="/terms" element={<Terms />} />
            <Route path="/ai-transparency" element={<AiTransparency />} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </Suspense>
      </main>

      <Footer />
      <CookieConsent />
      <FeedbackButton />
      {analyticsAllowed && <Analytics />}
    </div>
  );
}

export default App;
