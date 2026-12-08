import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Search } from 'lucide-react';
import Redacted from '../components/Redacted';

const NotFound: React.FC = () => {
    useEffect(() => {
        document.title = 'Page not found | PromptPrivacy';
        return () => { document.title = 'PromptPrivacy | Free AI Privacy Database & Transparency Platform'; };
    }, []);

    return (
        <div className="pt-20 pb-28">
            <div className="max-w-prose mx-auto px-4 sm:px-6 text-center">
                <div className="font-display font-extrabold text-7xl sm:text-8xl tracking-tight mb-6">
                    <Redacted accent>404</Redacted>
                </div>
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight mb-4">This page doesn't exist</h1>
                <p className="text-foreground-muted mb-8">
                    The link may be out of date, or the model you're after uses a different name.
                    Try the directory to find the AI tool you're looking for.
                </p>
                <div className="flex flex-wrap justify-center gap-3">
                    <Link to="/directory" className="btn-primary inline-flex items-center gap-1.5 text-sm">
                        <Search size={15} /> Browse the directory
                    </Link>
                    <Link to="/" className="text-sm text-accent hover:underline inline-flex items-center gap-1">
                        Back to home <ArrowRight size={14} />
                    </Link>
                </div>
            </div>
        </div>
    );
};

export default NotFound;
