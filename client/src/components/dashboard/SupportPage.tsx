import React from 'react';
import { IssueSuite } from '../../features/support/components/IssueSuite.js';

interface SupportPageProps {
  title?: string;
  subtitle?: string;
  adminMode?: boolean;
  contextMetadata?: Record<string, any>;
}

/**
 * Help-desk layout: the ticket list + thread own the full viewport-bounded
 * area provided by DashboardLayout (FILL_VIEWPORT). The page title lives in
 * the list pane header instead of a separate PageHeader/card wrapper.
 */
export const SupportPage: React.FC<SupportPageProps> = ({
  title = 'Help and support',
  subtitle = 'Get help with your bookings and account.',
  adminMode = false,
  contextMetadata,
}) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
    <IssueSuite adminMode={adminMode} contextMetadata={contextMetadata} title={title} subtitle={subtitle} />
  </div>
);
