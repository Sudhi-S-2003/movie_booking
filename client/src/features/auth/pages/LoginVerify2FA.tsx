import React, { useState, useEffect } from 'react';
import { currentPortal, portalPath } from '../../tenancy/tenant.js';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import { useAuthStore } from '../../../store/authStore.js';
import { SEO } from '../../../components/common/SEO.js';
import { authApi } from '../../../services/api/auth.api.js';
import { TwoFactorInput } from '../components/TwoFactorInput.js';
import { safeSession } from '../../../utils/storage.js';
import { Button, Notice } from '../../../components/ui/index.js';

export const LoginVerify2FA: React.FC = () => {
  const navigate = useNavigate();
  const { setAuth } = useAuthStore();

  const [otpCode, setOtpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // Extract tempToken and redirect target safely from storage
  const tempToken = safeSession.getItem('temp_2fa_token');
  const from = safeSession.getItem('redirect_from') || '/';

  useEffect(() => {
    if (!tempToken) {
      setError('Your sign-in session has expired. Please sign in again.');
    }
  }, [tempToken]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tempToken || otpCode.length < 6) return;

    setLoading(true);
    setError('');

    try {
      const res = await authApi.completeTwoFactorLogin({ code: otpCode }, tempToken);

      // Save authenticated user and token
      setAuth(res.user, res.token, res.refreshToken || '');

      // Clean up temp session keys safely
      safeSession.removeItem('temp_2fa_token');
      safeSession.removeItem('redirect_from');
      safeSession.removeItem('redirectPath');

      // Redirect home or to previous screen
      window.location.href = portalPath(currentPortal.code, typeof from === 'string' ? from : '/dashboard');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Invalid or expired authentication code.');
      setOtpCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleBackToLogin = () => {
    safeSession.removeItem('temp_2fa_token');
    safeSession.removeItem('redirect_from');
    navigate('/login');
  };

  return (
    <div className="space-y-6">
      <SEO title="Verify it's you - Login" description="Verify your identity with Two-Factor Authentication." />

      <div className="flex flex-col items-center text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-card bg-primary/10 text-primary">
          <ShieldCheck className="h-7 w-7" aria-hidden />
        </div>
        <h2 className="text-2xl font-semibold text-ink">Verify it's you</h2>
        <p className="mt-2 max-w-sm text-sm text-muted">
          Your account uses two-step verification. Enter the 6-digit code from your authenticator app, or one of your backup codes.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <p className="mb-2 text-center text-sm font-medium text-ink/90">Verification code</p>
          <TwoFactorInput
            value={otpCode}
            onChange={setOtpCode}
            disabled={loading || !tempToken}
            isBackupMode={otpCode.includes('-') || (otpCode.length > 0 && isNaN(Number(otpCode[0])))}
          />
        </div>

        {error && <Notice tone="error">{error}</Notice>}

        <div className="flex flex-col-reverse gap-3 sm:flex-row">
          <Button type="button" variant="secondary" size="lg" className="flex-1" onClick={handleBackToLogin}>
            <ArrowLeft className="h-4 w-4" aria-hidden /> Back to sign in
          </Button>
          <Button type="submit" size="lg" className="flex-1" loading={loading} disabled={otpCode.length < 6 || !tempToken}>
            Verify and sign in
          </Button>
        </div>
      </form>
    </div>
  );
};
