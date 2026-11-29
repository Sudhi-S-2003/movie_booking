import { BrowserRouter } from 'react-router-dom';
import { currentPortal } from './features/tenancy/tenant.js';
import { BookingSessionProvider } from './providers/BookingSessionProvider.js';
import { BillingProvider } from './providers/BillingProvider.js';
import { NotificationRoot } from './components/notifications/NotificationRoot.js';
import { ConnectionBanner } from './components/common/ConnectionBanner.js';
import { useRoleRedirect } from './hooks/useRoleRedirect.js';
import { ScrollToTop } from './components/common/ScrollToTop.js';
import { Toaster, ConfirmHost } from './components/ui/notify.js';
import { SEO } from './components/common/SEO.js';
import { AppRoutes } from './routes/AppRoutes.js';
import { ThemeRuntime } from './features/theme/useTheme.js';

const RoleRedirectHandler = () => {
  useRoleRedirect();
  return null;
};

const App = () => {
  return (
    <BrowserRouter basename={currentPortal.basename}>
      <ThemeRuntime />
      <ScrollToTop />
      <RoleRedirectHandler />
      <SEO />
      <NotificationRoot />
      <ConnectionBanner />
      <BillingProvider>
        <BookingSessionProvider>
          <Toaster />
          <ConfirmHost />
          <AppRoutes />
        </BookingSessionProvider>
      </BillingProvider>
    </BrowserRouter>
  );
};

export default App;