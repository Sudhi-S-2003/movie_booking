import { lazy, Suspense } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { ApiKeyChat } from '../features/chat/pages/ApiKeyChat.js';
import { CodeShare } from '../features/codeShare/pages/CodeShare.js';
import { CodeShareV2 } from '../features/codeShare/pages/CodeShareV2.js';
import { PublicRoutes } from './PublicRoutes.js';
import { OwnerRoutes } from './OwnerRoutes.js';
import { AdminRoutes } from './AdminRoutes.js';
import { UserRoutes } from './UserRoutes.js';

const BotPreviewPage = lazy(() => import('../features/chatbot/pages/BotPreviewPage.js'));

export const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/chat/:conversationId" element={<ApiKeyChat />} />
      <Route path="/code-share/:id" element={<CodeShare />} />
      <Route path="/code-share-v2/:id" element={<CodeShareV2 />} />
      <Route path="/bot-preview/:token" element={<Suspense fallback={null}><BotPreviewPage /></Suspense>} />

      {PublicRoutes()}
      {OwnerRoutes()}
      {AdminRoutes()}
      {UserRoutes()}

      <Route path="/my-bookings" element={<Navigate to="/user/bookings" replace />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};
