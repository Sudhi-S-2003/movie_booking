import { Route, Navigate } from 'react-router-dom';
import { OwnerOverview } from '../features/movies/operations/OwnerOverview.js';
import { OwnerArchitecture } from '../features/movies/operations/OwnerArchitecture.js';
import { OwnerTimeline } from '../features/movies/operations/OwnerTimeline.js';
import { OwnerBoxOffice } from '../features/movies/operations/OwnerBoxOffice.js';
import { OwnerSupport } from '../features/support/pages/OwnerSupport.js';
import { OwnerLayout } from '../layouts/OwnerLayout.js';
import { ProtectedRoute } from '../features/auth/components/ProtectedRoute.js';
import { CommonDashboardRoutes } from './CommonDashboardRoutes.js';

export const OwnerRoutes = () => (
  <Route
    path="/owner"
    element={
      <ProtectedRoute>
        <OwnerLayout />
      </ProtectedRoute>
    }
  >
    <Route index element={<Navigate to="overview" replace />} />
    <Route path="overview" element={<OwnerOverview />} />
    <Route path="architecture" element={<OwnerArchitecture />} />
    <Route path="timeline" element={<OwnerTimeline />} />
    <Route path="box-office" element={<OwnerBoxOffice />} />
    <Route path="support" element={<OwnerSupport />} />
    <Route path="support/:issueId" element={<OwnerSupport />} />
    {CommonDashboardRoutes()}
    <Route path="settings" element={<Navigate to="../account" replace />} />
  </Route>
);
