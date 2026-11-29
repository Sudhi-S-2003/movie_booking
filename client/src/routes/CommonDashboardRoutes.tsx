import { Route, Navigate } from 'react-router-dom';
import { Chat } from '../features/chat/pages/Chat.js';
import { ChatMembers } from '../features/chat/pages/ChatMembers.js';
import { ChatJoinRequests } from '../features/chat/pages/ChatJoinRequests.js';
import { ApiKeys } from '../features/apiKeys/ApiKeysRoute.js';
import { Integrations } from '../features/integrations/IntegrationsPage.js';
import { lazy, Suspense } from 'react';
import { BotsPage } from '../features/chatbot/pages/BotsPage.js';
import { Spinner } from '../components/ui/index.js';
// The editor (React Flow canvas) is code-split.
const BotEditorPage = lazy(() => import('../features/chatbot/pages/BotEditorPage.js'));
import { SecurityLayout } from '../components/layout/SecurityLayout.js';
import { TwoFactorManager } from '../features/auth/components/TwoFactorManager.js';
import { PasskeyManager } from '../features/auth/components/PasskeyManager.js';
import SessionsPage from '../features/auth/pages/SessionsPage.js';
import { ServicesPage } from '../features/services/ServicesPage.js';
import { BillingPage } from '../features/billing/BillingPage.js';
import { CustomersPage } from '../features/customers/CustomersPage.js';
import { CustomerDetailPage } from '../features/customers/CustomerDetailPage.js';
import { PricingPage } from '../features/pricing/PricingPage.js';
import { ThemeEditorPage } from '../features/theme/ThemeEditorPage.js';
import { PlatformOverviewPage } from '../features/admin/PlatformOverviewPage.js';
import { ApplicationsPage } from '../features/admin/ApplicationsPage.js';
import { AuditPage } from '../features/admin/AuditPage.js';
import { AccountPage } from '../features/account/AccountPage.js';
import { ApiDocsPage } from '../features/developer/ApiDocsPage.js';
import { OAuthAppsPage } from '../features/developer/OAuthAppsPage.js';

export const CommonDashboardRoutes = () => {
  return (
    <>
      {/* Platform core — available in every dashboard area; the server enforces permissions. */}
      <Route path="services" element={<ServicesPage />} />
      <Route path="billing" element={<BillingPage />} />
      <Route path="account" element={<AccountPage />} />
      <Route path="customers" element={<CustomersPage />} />
      <Route path="customers/:id" element={<CustomerDetailPage />} />
      <Route path="pricing" element={<PricingPage />} />
      <Route path="theme" element={<ThemeEditorPage />} />
      <Route path="platform" element={<PlatformOverviewPage />} />
      <Route path="applications" element={<ApplicationsPage />} />
      <Route path="audit" element={<AuditPage />} />
      <Route path="chat" element={<Chat />} />
      <Route path="chat/:conversationId" element={<Chat />} />
      <Route path="chat/:conversationId/members" element={<ChatMembers />} />
      <Route path="chat/:conversationId/join-requests" element={<ChatJoinRequests />} />
      <Route path="api-keys" element={<ApiKeys />} />
      <Route path="oauth-apps" element={<OAuthAppsPage />} />
      <Route path="api-docs" element={<ApiDocsPage />} />
      <Route path="api-docs/:section" element={<ApiDocsPage />} />
      <Route path="integrations" element={<Integrations />} />
      <Route path="chatbots" element={<BotsPage />} />
      <Route path="chatbots/:id" element={<Suspense fallback={<Spinner />}><BotEditorPage /></Suspense>} />
      <Route path="security" element={<SecurityLayout />}>
        <Route index element={<Navigate to="2fa" replace />} />
        <Route path="2fa" element={<TwoFactorManager />} />
        <Route path="pass-key" element={<PasskeyManager />} />
        <Route path="sessions" element={<SessionsPage />} />
      </Route>
    </>
  );
};
