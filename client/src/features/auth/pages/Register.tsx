import { useState, useRef, useEffect } from 'react';
import { currentPortal, goToPortal, portalPath } from '../../tenancy/tenant.js';
import { useLocation, Link } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { useAuthStore } from '../../../store/authStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { PAGE_META } from '../../../constants/seo.constants.js';
import { UsernameSuggestions } from '../components/UsernameSuggestions.js';
import { authApi } from '../../../services/api/auth.api.js';
import { safeSession } from '../../../utils/storage.js';
import { Captcha, type CaptchaRef } from '../components/Captcha.js';
import { Button, Field, IconButton, Input, Notice } from '../../../components/ui/index.js';

export const Register = () => {
  const [loading, setLoading] = useState(false);
  const [formData, setFormData] = useState({ name: '', username: '', email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [usernameSuggestions, setUsernameSuggestions] = useState<string[] | null>(null);

  // Captcha States
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaText, setCaptchaText] = useState('');
  const captchaRef = useRef<CaptchaRef>(null);

  const location = useLocation();
  // Legacy invite links (/register?ref=<code>) move to that reseller's portal,
  // where sign-ups join the reseller automatically (X-Reseller header).
  const legacyRef = new URLSearchParams(location.search).get('ref')?.trim().toLowerCase();
  useEffect(() => {
    if (legacyRef && !currentPortal.code) goToPortal(legacyRef, '/register');
  }, [legacyRef]);
  const { setAuth } = useAuthStore();

  // Use location state first, then fallback to sessionStorage safely
  const from = location.state?.from?.pathname || safeSession.getItem('redirectPath') || '/dashboard';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const { user, token, refreshToken } = await authApi.register({
        ...formData,
        captchaText: captchaText.trim(),
        captchaToken: captchaToken,
      });
      setAuth(user, token, refreshToken || '');

      // Clear the redirect path from sessionStorage safely after use
      safeSession.removeItem('redirectPath');

      window.location.href = portalPath(currentPortal.code, from);
    } catch (err: any) {
      // http throws ApiError; field errors carry the specific validation message.
      const field = err?.fieldErrors ? Object.values(err.fieldErrors as Record<string, string>)[0] : undefined;
      setError(field || err?.message || 'Registration failed');
      setUsernameSuggestions(null);
      captchaRef.current?.refresh(); // Refresh captcha on failure
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <SEO title={PAGE_META.AUTH.REGISTER.TITLE} description={PAGE_META.AUTH.REGISTER.DESCRIPTION} />
      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="Full name" required>
          <Input
            type="text"
            autoComplete="name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            required
          />
        </Field>

        <div className="space-y-2">
          <Field label="Username" hint="Letters, numbers and underscores. No spaces." required>
            <Input
              type="text"
              autoComplete="username"
              value={formData.username}
              onChange={(e) => setFormData({ ...formData, username: e.target.value.replace(/\s+/g, '') })}
              required
            />
          </Field>
          {usernameSuggestions && (
            <UsernameSuggestions
              suggestions={usernameSuggestions}
              onSelect={(u) => {
                setFormData((p) => ({ ...p, username: u }));
                setUsernameSuggestions(null);
              }}
            />
          )}
        </div>

        <Field label="Email" required>
          <Input
            type="email"
            autoComplete="email"
            value={formData.email}
            onChange={(e) => setFormData({ ...formData, email: e.target.value })}
            required
          />
        </Field>

        <Field label="Password" required>
          <div className="relative">
            <Input
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={formData.password}
              onChange={(e) => setFormData({ ...formData, password: e.target.value })}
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

        {error && <Notice tone="error">{error}</Notice>}

        <Button type="submit" block size="lg" loading={loading}>
          Create account
        </Button>
      </form>

      <p className="text-center text-sm text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-medium text-primary hover:underline">Sign in</Link>
      </p>
    </div>
  );
};
