import React from 'react';
import { MessageSquarePlus } from 'lucide-react';

const FeedbackButton: React.FC = () => {
    return (
        <a
            href="https://forms.gle/N22RjemScvY5JDuM8"
            target="_blank"
            rel="noopener noreferrer"
            className="fixed bottom-6 right-6 z-[60] btn-primary px-3 py-2.5 shadow-md"
            title="Give feedback or suggest a model"
        >
            <MessageSquarePlus size={16} />
            <span className="hidden sm:inline text-sm">Feedback</span>
        </a>
    );
};

export default FeedbackButton;
