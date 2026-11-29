import { Shield } from 'lucide-react';
import { SessionManager } from '../components/SessionManager.js';
import { SEO } from '../../../components/common/SEO.js';
import { PageContainer, PageHeader } from '../../../components/ui/index.js';

const SessionsPage = () => (
  <PageContainer width="narrow">
    <PageHeader
      title="Security and sessions"
      description="See where you're signed in and sign out of devices you don't recognise."
      icon={<Shield className="h-5 w-5" aria-hidden />}
    />
    <SEO title="Security & Sessions" description="Manage your active sessions and account security settings." />
    <SessionManager />
  </PageContainer>
);

export default SessionsPage;
