import { Route, Navigate } from 'react-router-dom';
import { Home } from '../features/movies/pages/Home.js';
import { MovieDetails } from '../features/movies/pages/MovieDetails.js';
import { SeatBooking } from '../features/movies/pages/SeatBooking.js';
import { Checkout } from '../features/movies/pages/Checkout.js';
import { Success } from '../features/movies/pages/Success.js';
import { Login } from '../features/auth/pages/Login.js';
import { Register } from '../features/auth/pages/Register.js';
import { Search } from '../features/social/pages/Search.js';
import { Dashboard } from '../pages/Dashboard.js';
import { TheatreDetails } from '../features/movies/pages/TheatreDetails.js';
import { ReviewsPage } from '../features/movies/pages/ReviewsPage.js';
import { MarketingLayoutWrapper } from '../layouts/MarketingLayout.js';
import { AuthLayout } from '../layouts/AuthLayout.js';
import { ProtectedRoute } from '../features/auth/components/ProtectedRoute.js';
import { PublicRoute } from '../features/auth/components/PublicRoute.js';
import { UserDetails } from '../features/social/pages/UserDetails.js';
import { ProfileEdit } from '../features/social/pages/ProfileEdit.js';
import { Movies } from '../features/movies/pages/Movies.js';
import { Theatres } from '../features/movies/pages/Theatres.js';
import { Hashtag } from '../features/social/pages/Hashtag.js';
import { PostDetail } from '../features/social/pages/PostDetail.js';
import { PublicChat } from '../features/chat/pages/PublicChat.js';
import { ChatInvite } from '../features/chat/pages/ChatInvite.js';
import PublicTicket from '../features/movies/pages/PublicTicket.js';
import { ApiDocsPage } from '../features/developer/ApiDocsPage.js';
import { PublicPricingPage } from '../features/pricing/PublicPricingPage.js';
import { ConsentPage } from '../features/oauth/ConsentPage.js';
import { TwoFactorSetup } from '../features/auth/pages/TwoFactorSetup.js';
import { LoginVerify2FA } from '../features/auth/pages/LoginVerify2FA.js';

export const PublicRoutes = () => (
  <Route element={<MarketingLayoutWrapper />}>
    <Route path="/" element={<Home />} />
    <Route element={<PublicRoute><AuthLayout /></PublicRoute>}>
      <Route path="/login" element={<Login />} />
      <Route path="/login/verify-2fa" element={<LoginVerify2FA />} />
      <Route path="/register" element={<Register />} />
    </Route>

    <Route path="/movie/:id" element={<MovieDetails />} />
    <Route path="/movie/:id/reviews" element={<ReviewsPage type="Movie" />} />
    <Route path="/theatre/:id" element={<TheatreDetails />} />
    <Route path="/theatre/:id/reviews" element={<ReviewsPage type="Theatre" />} />
    <Route path="/movies" element={<Movies />} />
    <Route path="/cinemas" element={<Theatres />} />
    <Route path="/hashtag/:tag" element={<Hashtag />} />
    <Route path="/post/:postId" element={<PostDetail />} />
    <Route path="/user/:username" element={<UserDetails />} />
    <Route path="/user/:username/edit" element={<ProtectedRoute><ProfileEdit /></ProtectedRoute>} />
    <Route path="/settings/2fa" element={<ProtectedRoute><TwoFactorSetup /></ProtectedRoute>} />
    <Route path="/booking/:showtimeId" element={<SeatBooking />} />
    <Route path="/search" element={<Search />} />

    <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />

    <Route path="/checkout" element={<ProtectedRoute><Checkout /></ProtectedRoute>} />
    <Route path="/success" element={<ProtectedRoute><Success /></ProtectedRoute>} />
    <Route path="/pricing" element={<PublicPricingPage />} />
    <Route path="/oauth/authorize" element={<ProtectedRoute><ConsentPage /></ProtectedRoute>} />
    <Route path="/subscription" element={<Navigate to="/pricing" replace />} />

    <Route path="/chat/g/:publicName" element={<PublicChat />} />
    <Route path="/chat/invite/:token" element={<ChatInvite />} />
    <Route path="/ticket/:id" element={<PublicTicket />} />
    <Route path="/developers" element={<ApiDocsPage />} />
    <Route path="/docs-test" element={<Navigate to="/developers" replace />} />
    <Route path="/docs/signed-service" element={<Navigate to="/developers" replace />} />
  </Route>
);
