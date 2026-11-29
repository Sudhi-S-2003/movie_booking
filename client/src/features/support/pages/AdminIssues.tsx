import { SupportPage } from '../../../components/dashboard/index.js';
import { SEO } from '../../../components/common/SEO.js';

export const AdminIssues = () => {
  return (
    <>
      <SEO title="Admin Support Issues" description="Overview and management of all support tickets across the platform." />
      <SupportPage
      title="Support"
      subtitle="Review, reply to and resolve tickets from users and partners."
      adminMode
    />
    </>
  );
};
