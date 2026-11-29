import { Route, Navigate } from 'react-router-dom';
import { AdminOverview } from '../features/movies/admin/AdminOverview.js';
import { AdminMovies } from '../features/movies/admin/AdminMovies.js';
import { AdminTheatres } from '../features/movies/admin/AdminTheatres.js';
import { AdminIssues } from '../features/support/pages/AdminIssues.js';
import { AdminLayout } from '../layouts/AdminLayout.js';
import { ProtectedRoute } from '../features/auth/components/ProtectedRoute.js';
import { CommonDashboardRoutes } from './CommonDashboardRoutes.js';

export const AdminRoutes = () => (
  <Route
    path="/admin"
    element={
      <ProtectedRoute>
        <AdminLayout />
      </ProtectedRoute>
    }
  >
    <Route index element={<Navigate to="overview" replace />} />
    <Route path="overview" element={<AdminOverview />} />
    <Route path="movies" element={<AdminMovies />} />
    <Route path="theatres" element={<AdminTheatres />} />
    <Route path="issues" element={<AdminIssues />} />
    <Route path="issues/:issueId" element={<AdminIssues />} />
    {CommonDashboardRoutes()}
    <Route path="settings" element={<Navigate to="../account" replace />} />
  </Route>
);
