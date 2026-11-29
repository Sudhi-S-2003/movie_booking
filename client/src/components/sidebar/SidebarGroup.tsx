import React from 'react';

interface SidebarGroupProps {
  label: string;
  children: React.ReactNode;
}

export const SidebarGroup: React.FC<SidebarGroupProps> = ({ label, children }) => (
  <div>
    <p className="mb-1 px-3 text-xs font-medium text-muted/80">{label}</p>
    <div className="space-y-0.5">{children}</div>
  </div>
);
