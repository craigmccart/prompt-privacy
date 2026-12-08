import { useEffect, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { supabase } from '../lib/supabaseClient';
import { modelNameToSlug } from '../lib/slug';
import { DEFAULT_TITLE } from '../lib/usePageMeta';
import { ModelDetail } from '../components/ModelDetail';
import { ChangesTab } from '../components/ChangesTab';
import { ArrowLeft, RefreshCw } from 'lucide-react';

type Tab = 'assessment' | 'changes';

type AnyModel = Record<string, any>;

export default function ModelPage() {
  const { slug } = useParams<{ slug: string }>();
  const [model, setModel] = useState<AnyModel | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<Tab>('assessment');

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setNotFound(false);
      setLoadFailed(false);
      // Drop the previous model as well. Going from one model page to another
      // that fails to load, or doesn't exist, otherwise left the first model's
      // title, description and JSON-LD in the page head.
      setModel(null);
      let data: AnyModel[] | null = null;
      let failed = false;
      try {
        const result = await supabase.from('models').select('*');
        data = result.data;
        failed = Boolean(result.error) || !result.data;
      } catch {
        failed = true;
      }
      if (cancelled) return;
      if (failed || !data) {
        // A request that failed is not a missing model. Saying "not found"
        // here told visitors we had no entry when the database was only slow.
        setLoadFailed(true);
        setLoading(false);
        return;
      }
      const match = data.find((row: AnyModel) => modelNameToSlug(row.name) === slug);
      if (!match) {
        setNotFound(true);
      } else {
        setModel(match);
      }
      setLoading(false);
    }
    load();
    return () => { cancelled = true; };
  }, [slug, attempt]);

  useEffect(() => {
    if (!model) return;
    const title = `${model.name} privacy: training, retention & data use | PromptPrivacy`;
    const description =
      (model.what_happens_to_your_data && String(model.what_happens_to_your_data).slice(0, 155)) ||
      `Independent privacy assessment for ${model.name} by ${model.provider}. Checked weekly where the vendor lets us read the policy.`;

    document.title = title;

    const metaDesc = document.querySelector('meta[name="description"]');
    const prevDesc = metaDesc?.getAttribute('content') ?? '';
    metaDesc?.setAttribute('content', description);

    const ogTitle = document.querySelector('meta[property="og:title"]');
    const prevOgTitle = ogTitle?.getAttribute('content') ?? '';
    ogTitle?.setAttribute('content', title);

    const ogDesc = document.querySelector('meta[property="og:description"]');
    const prevOgDesc = ogDesc?.getAttribute('content') ?? '';
    ogDesc?.setAttribute('content', description);

    let canonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    const created = !canonical;
    if (!canonical) {
      canonical = document.createElement('link');
      canonical.rel = 'canonical';
      document.head.appendChild(canonical);
    }
    const prevCanonical = canonical.href;
    const canonicalUrl = `${window.location.origin}/model/${modelNameToSlug(model.name)}`;
    canonical.href = canonicalUrl;

    // JSON-LD structured data
    const ldId = 'model-page-jsonld';
    document.getElementById(ldId)?.remove();

    const product: Record<string, unknown> = {
      '@type': 'Product',
      name: model.name,
      description:
        (model.what_happens_to_your_data && String(model.what_happens_to_your_data).slice(0, 200)) ||
        `Independent privacy assessment for ${model.name} by ${model.provider}.`,
      brand: { '@type': 'Brand', name: model.provider },
      url: canonicalUrl,
    };
    if (model.last_updated) {
      try {
        product.dateModified = new Date(model.last_updated).toISOString();
      } catch {
        // ignore bad dates
      }
    }
    // No aggregateRating: our score is our own assessment, not aggregated user
    // reviews. A ratingCount of 1 is self-serving and risks a structured-data
    // penalty, so we omit it rather than fake review signals.

    const breadcrumb = {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${window.location.origin}/` },
        { '@type': 'ListItem', position: 2, name: 'Directory', item: `${window.location.origin}/directory` },
        { '@type': 'ListItem', position: 3, name: model.name, item: canonicalUrl },
      ],
    };

    const graph = {
      '@context': 'https://schema.org',
      '@graph': [breadcrumb, product],
    };

    const ldScript = document.createElement('script');
    ldScript.type = 'application/ld+json';
    ldScript.id = ldId;
    ldScript.text = JSON.stringify(graph);
    document.head.appendChild(ldScript);

    return () => {
      // The site default, not the title on the way in. Model pages are
      // prerendered, so on a direct visit the title "on the way in" is already
      // this model's, and restoring it left the model's name in the tab on the
      // homepage, on "Model not found" and on the load error. usePageMeta
      // restores the default for the same reason.
      document.title = DEFAULT_TITLE;
      metaDesc?.setAttribute('content', prevDesc);
      ogTitle?.setAttribute('content', prevOgTitle);
      ogDesc?.setAttribute('content', prevOgDesc);
      if (created) {
        canonical?.remove();
      } else if (canonical) {
        canonical.href = prevCanonical;
      }
      document.getElementById(ldId)?.remove();
    };
  }, [model]);

  if (loading) {
    return (
      <div className="max-w-content mx-auto px-4 sm:px-6 py-16 text-center text-foreground-muted">
        Loading model details...
      </div>
    );
  }

  if (loadFailed) {
    return (
      <div className="max-w-content mx-auto px-4 sm:px-6 py-16 text-center">
        {/* The alert is the message only, so a screen reader announces the
            problem without reading the buttons out as part of it. */}
        <div role="alert">
          <h1 className="font-display text-2xl font-bold mb-2">We couldn't load this assessment</h1>
          <p className="text-foreground-muted mb-6">
            Our database didn't answer. That is usually brief, so please try again.
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => setAttempt(a => a + 1)}
            className="btn-primary inline-flex items-center gap-2"
          >
            <RefreshCw size={16} /> Try again
          </button>
          <Link to="/directory" className="btn-secondary inline-flex items-center gap-2">
            <ArrowLeft size={16} /> Back to the directory
          </Link>
        </div>
      </div>
    );
  }

  if (notFound || !model) {
    return (
      <div className="max-w-content mx-auto px-4 sm:px-6 py-16 text-center">
        <h1 className="font-display text-2xl font-bold mb-2">Model not found</h1>
        <p className="text-foreground-muted mb-6">
          We don't have privacy details for that model yet.
        </p>
        <Link to="/directory" className="btn-primary inline-flex items-center gap-2">
          <ArrowLeft size={16} /> Back to the directory
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="max-w-content mx-auto px-4 sm:px-6 pt-6">
        <Link to="/directory" className="text-sm text-foreground-muted hover:text-foreground inline-flex items-center gap-1">
          <ArrowLeft size={14} /> Back to the directory
        </Link>
      </div>

      {/* Tab bar */}
      <div className="max-w-content mx-auto px-4 sm:px-6 mt-6">
        <div
          className="flex gap-1 mb-0 border-b border-border-strong"
          role="tablist"
        >
          {(['assessment', 'changes'] as Tab[]).map(t => (
            <button
              key={t}
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`px-4 py-2 text-sm capitalize transition-colors -mb-px ${
                tab === t
                  ? 'font-semibold border-b-2 border-accent text-accent'
                  : 'text-foreground-muted hover:text-foreground border-b-2 border-transparent'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {tab === 'assessment' ? (
        <ModelDetail model={model as any} />
      ) : (
        <div className="max-w-content mx-auto px-4 sm:px-6 py-8">
          <h2 className="font-display text-xl font-bold mb-2">Change history</h2>
          <p className="text-sm text-foreground-muted mb-6">
            One entry per scan where the policy content changed. Scans with no change are deduplicated.
          </p>
          <ChangesTab modelId={model.id} />
        </div>
      )}
    </>
  );
}
