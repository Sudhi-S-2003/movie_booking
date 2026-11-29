import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, Shield, Check, Copy, Download } from 'lucide-react';
import { Button, IconButton, Notice, Panel, Skeleton } from '../../../components/ui/index.js';
import { authApi } from '../../../services/api/auth.api.js';
import { useAuthStore } from '../../../store/authStore.js';
import { TwoFactorInput } from '../components/TwoFactorInput.js';
import { SEO } from '../../../components/common/SEO.js';

export const TwoFactorSetup: React.FC = () => {
  const navigate = useNavigate();
  const { user, setAuth } = useAuthStore();
  const isEnabled = user?.twoFactorEnabled || false;

  const [step, setStep] = useState<'intro' | 'setup' | 'backup'>('intro');
  
  // Setup data
  const [qrCode, setQrCode] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  
  // Verification / Disable state
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  
  // Backup codes state
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copiedCodes, setCopiedCodes] = useState(false);

  useEffect(() => {
    if (!isEnabled && step === 'intro') {
      // Pre-fetch QR Code details
      loadSetupDetails();
    }
  }, [isEnabled]);

  const loadSetupDetails = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await authApi.setup2FA();
      setQrCode(res.qrCodeDataUrl);
      setSecret(res.secret);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Failed to load 2FA configuration details.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopySecret = () => {
    if (secret) {
      navigator.clipboard.writeText(secret);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const handleVerify = async () => {
    if (code.length < 6) return;
    try {
      setLoading(true);
      setError(null);
      
      const res = await authApi.verify2FA({ code });
      setBackupCodes(res.backupCodes);
      
      // Update state
      if (user) {
        setAuth({ ...user, twoFactorEnabled: true }, useAuthStore.getState().token || '', useAuthStore.getState().refreshToken || '');
      }
      
      setStep('backup');
    } catch (err: any) {
      setError(err.response?.data?.message || 'Invalid verification code. Please try again.');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleDisable = async () => {
    if (code.length < 6) return;
    try {
      setLoading(true);
      setError(null);
      await authApi.disable2FA({ code });
      
      // Update state
      if (user) {
        setAuth({ ...user, twoFactorEnabled: false }, useAuthStore.getState().token || '', useAuthStore.getState().refreshToken || '');
      }
      
      navigate(-1);
    } catch (err: any) {
      setError(err.response?.data?.message || 'Invalid verification or backup code.');
      setCode('');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyBackupCodes = () => {
    if (backupCodes.length) {
      navigator.clipboard.writeText(backupCodes.join('\n'));
      setCopiedCodes(true);
      setTimeout(() => setCopiedCodes(false), 2000);
    }
  };

  const handleDownloadBackupCodes = () => {
    if (!backupCodes.length) return;
    const text = `CINEMA CONNECT BACKUP CODES\n============================\nStore these codes safely. They are single-use only.\n\n${backupCodes.join('\n')}\n\nGenerated on: ${new Date().toLocaleString()}`;
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cinema-connect-backup-codes.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="mx-auto min-h-[80vh] max-w-xl px-4 pb-32 pt-8">
      <SEO title="Two-Factor Authentication Setup" description="Secure your account using TOTP Google Authenticator" />

      <Button variant="ghost" size="sm" className="mb-6" onClick={() => navigate(-1)}>
        <ArrowLeft className="h-4 w-4" aria-hidden /> Back to profile settings
      </Button>

      <Panel
        title={<span className="flex items-center gap-2"><Shield className="h-4 w-4 text-primary" aria-hidden /> Two-step verification</span>}
        description="Ask for a code from your phone as well as your password when you sign in."
      >
        <div className="space-y-6">
          {error && <Notice tone="error">{error}</Notice>}

          {isEnabled ? (
            /* DISABLE FLOW */
            <>
              <Notice tone="warning">
                Turning off two-step verification makes your account easier to break into. Anyone with your password could sign in.
              </Notice>
              <div className="space-y-3">
                <p className="text-center text-sm font-medium text-ink">Enter a 6-digit code from your authenticator app, or a backup code, to turn this off</p>
                <TwoFactorInput
                  value={code}
                  onChange={setCode}
                  disabled={loading}
                  isBackupMode={code.includes('-') || (code.length > 0 && isNaN(Number(code[0])))}
                />
              </div>
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={() => navigate(-1)}>Cancel</Button>
                <Button variant="danger" className="flex-1" loading={loading} disabled={code.length < 6} onClick={handleDisable}>Verify and turn off</Button>
              </div>
            </>
          ) : (
            /* ENABLE FLOW */
            <>
              {step === 'intro' && (
                <>
                  <p className="text-sm text-muted">
                    As well as your password, you'll enter a 6-digit code from an app on your phone (like Google Authenticator, Authy or 1Password) to sign in.
                  </p>
                  <ol className="space-y-2">
                    {[
                      'Scan the QR code with your authenticator app.',
                      'Enter the 6-digit code from the app to confirm.',
                      'Save your backup codes in case you lose access to your phone.',
                    ].map((text, i) => (
                      <li key={text} className="flex items-start gap-3 rounded-ui border border-line bg-surface-2/60 p-3">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary">{i + 1}</span>
                        <p className="text-sm text-muted">{text}</p>
                      </li>
                    ))}
                  </ol>
                  <Button block loading={loading} disabled={!qrCode} onClick={() => setStep('setup')}>Get started</Button>
                </>
              )}

              {step === 'setup' && (
                <>
                  <div className="flex flex-col items-center rounded-card border border-line bg-surface-2/60 p-6">
                    {qrCode ? (
                      <img src={qrCode} alt="QR code for your authenticator app" className="h-48 w-48 rounded-ui border-4 border-white" />
                    ) : (
                      <Skeleton className="h-48 w-48" />
                    )}
                    <p className="mt-4 text-sm text-muted">Scan this QR code</p>
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-ui border border-line p-3">
                    <div className="min-w-0">
                      <p className="text-xs text-muted">Setup key (if you can't scan)</p>
                      <p className="mt-1 select-all break-all font-mono text-xs text-ink">{secret || 'Loading…'}</p>
                    </div>
                    <IconButton variant="secondary" label={copied ? 'Key copied' : 'Copy key'} onClick={handleCopySecret}>
                      {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                    </IconButton>
                  </div>

                  <div className="space-y-3">
                    <p className="text-center text-sm font-medium text-ink">Enter the verification code</p>
                    <TwoFactorInput value={code} onChange={setCode} disabled={loading} />
                  </div>

                  <div className="flex gap-3">
                    <Button variant="secondary" className="flex-1" onClick={() => setStep('intro')}>Back</Button>
                    <Button className="flex-1" loading={loading} disabled={code.length < 6} onClick={handleVerify}>Verify and turn on</Button>
                  </div>
                </>
              )}

              {step === 'backup' && (
                <>
                  <Notice tone="success">Two-step verification is on.</Notice>
                  <Notice tone="warning">
                    Backup codes let you sign in if you lose access to your phone. Each code works once. Keep them somewhere safe.
                  </Notice>

                  <div className="grid grid-cols-2 gap-2 rounded-card border border-line p-3 text-center font-mono text-xs text-ink">
                    {backupCodes.map((c, idx) => (
                      <div key={idx} className="rounded-ui border border-line bg-surface-2 py-2">{c}</div>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <Button variant="secondary" className="flex-1" onClick={handleCopyBackupCodes}>
                      {copiedCodes ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
                      {copiedCodes ? 'Copied' : 'Copy codes'}
                    </Button>
                    <Button variant="secondary" className="flex-1" onClick={handleDownloadBackupCodes}>
                      <Download className="h-4 w-4" aria-hidden /> Download
                    </Button>
                  </div>

                  <Button block onClick={() => navigate(-1)}>Done</Button>
                </>
              )}
            </>
          )}
        </div>
      </Panel>
    </div>
  );
};
