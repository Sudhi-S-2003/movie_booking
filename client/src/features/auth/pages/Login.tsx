import { useState, useRef } from 'react';
import { useLocation, Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff, Fingerprint } from 'lucide-react';
import { useAuthStore } from '../../../store/authStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { authApi } from '../../../services/api/auth.api.js';
import { safeSession } from '../../../utils/storage.js';
import { currentPortal, portalPath } from '../../tenancy/tenant.js';
import { passkeyService } from '../../../services/passkey.service.js';
import { Captcha, type CaptchaRef } from '../components/Captcha.js';
import { Button, Field, IconButton, Input, Notice } from '../../../components/ui/index.js';

export const Login = () => {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');

  // Captcha States
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaText, setCaptchaText] = useState('');
  const captchaRef = useRef<CaptchaRef>(null);

  const location = useLocation();
  const { setAuth } = useAuthStore();

  // Use location state first, then fallback to sessionStorage safely
  // In-app destination after sign-in, keeping the query string (e.g. OAuth
  // consent parameters). Router paths are relative to the reseller portal.
  const fromLocation = location.state?.from as { pathname?: string; search?: string } | undefined;
  const from = fromLocation?.pathname
    ? `${fromLocation.pathname}${fromLocation.search ?? ''}`
    : safeSession.getItem('redirectPath') || '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const res = await authApi.login({
        identifier: loginId.trim(),
        password: password,
        captchaText: captchaText.trim(),
        captchaToken: captchaToken,
      });

      if (res.requires2FA && res.tempToken) {
        // Persist token and destination safely in sessionStorage
        safeSession.setItem('temp_2fa_token', res.tempToken);
        safeSession.setItem('redirect_from', typeof from === 'string' ? from : '/');
        // Redirect cleanly to the dedicated 2FA verification route
        navigate('/login/verify-2fa');
      } else {
        setAuth(res.user, res.token, res.refreshToken || '');
        // Clear the redirect path from sessionStorage safely after use
        safeSession.removeItem('redirectPath');
        window.location.href = portalPath(currentPortal.code, from);
      }
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Authentication failed');
      captchaRef.current?.refresh(); // Refresh captcha on failure
    } finally {
      setLoading(false);
    }
  };

  const handlePasskeyLogin = async () => {
    try {
      setLoading(true);
      setError('');

      const emailQuery = loginId.trim() && loginId.includes('@') ? loginId.trim() : undefined;
      const res = await passkeyService.authenticate(emailQuery);

      // Authenticate successfully!
      setAuth(res.user, res.token, res.refreshToken || '');
      // Clear redirect path safely
      safeSession.removeItem('redirectPath');
      window.location.href = portalPath(currentPortal.code, from);
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Passkey authentication cancelled or failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title={PAGE_META.AUTH.LOGIN.TITLE} description={PAGE_META.AUTH.LOGIN.DESCRIPTION} />

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Email or username" required>
          <Input
            type="text"
            autoComplete="username"
            value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
            required
          />
        </Field>

        <Field label="Password" required>
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="pr-11"
            />
            <IconButton
              size="sm"
              label={showPassword ? 'Hide password' : 'Show password'}
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2"
            >
              {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
            </IconButton>
          </div>
        </Field>

        {/* Security Captcha */}
        <Captcha ref={captchaRef} onTokenChange={setCaptchaToken} value={captchaText} onChange={setCaptchaText} />

        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm font-medium text-primary hover:underline">
            Forgot password?
          </Link>
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <Button type="submit" block size="lg" loading={loading}>
          Sign in
        </Button>

        <Button type="button" variant="secondary" block size="lg" disabled={loading} onClick={handlePasskeyLogin}>
          <Fingerprint className="h-4 w-4" aria-hidden /> Sign in with a passkey
        </Button>
      </form>

      <p className="text-center text-sm text-muted">
        New here?{' '}
        <Link to="/register" className="font-medium text-primary hover:underline">Create a free account</Link>
      </p>
    </div>
  );
};
