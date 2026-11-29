import React from 'react';
import { MessageCircle } from 'lucide-react';

interface EmptyStateProps {
  icon?:    React.ReactNode;
  title:    string;
  subtitle: string;
  action?:  React.ReactNode;
}

export const EmptyState: React.FC<EmptyStateProps> = ({ icon, title, subtitle, action }) => (
  <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 text-center p-8">
    <div className="w-16 h-16 rounded-2xl bg-surface-2 border border-line flex items-center justify-center text-muted">
      {icon ?? <MessageCircle size={28} />}
    </div>
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-muted">
        {title}
      </p>
      <p className="text-xs text-muted font-medium max-w-xs">
        {subtitle}
      </p>
    </div>
    {action}
  </div>
);
