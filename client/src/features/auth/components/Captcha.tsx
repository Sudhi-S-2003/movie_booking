import { useState, useEffect, useImperativeHandle, memo } from 'react';
import { RefreshCw } from 'lucide-react';
import { Button, Field, Input } from '../../../components/ui/index.js';
import { authApi } from '../../../services/api/auth.api.js';

export interface CaptchaRef {
  refresh: () => void;
}

interface CaptchaProps {
  onTokenChange: (token: string) => void;
  value: string;
  onChange: (value: string) => void;
  ref?: React.Ref<CaptchaRef>;
}

export const Captcha = memo(({ onTokenChange, value, onChange, ref }: CaptchaProps) => {
  const [captchaImage, setCaptchaImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const fetchCaptcha = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const res = await authApi.getCaptcha();
      if (res.captchaImage) {
        setCaptchaImage(res.captchaImage);
        onTokenChange(res.captchaToken);
        onChange(''); // clear text on refresh
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCaptcha();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useImperativeHandle(ref, () => ({
    refresh: fetchCaptcha
  }));

  if (!captchaImage) {
    if (failed)
      return (
        <div className="flex items-center gap-3 text-sm text-rose-400" role="alert">
          Couldn't load the security check.
          <Button type="button" variant="ghost" size="sm" onClick={fetchCaptcha} loading={loading}>Retry</Button>
        </div>
      );
    return <div className="h-[50px] w-[150px] animate-pulse rounded-ui bg-surface-2" aria-busy="true" aria-label="Loading security check" />;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <img
          src={captchaImage}
          alt="Security check code"
          className="cursor-pointer select-none rounded-ui border border-line bg-[#0a0f1d]"
          title="Click to get a new code"
          onClick={fetchCaptcha}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          style={{ WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
          width="150"
          height="50"
        />
        <Button type="button" variant="ghost" size="sm" onClick={fetchCaptcha} loading={loading}>
          {!loading && <RefreshCw className="h-4 w-4" aria-hidden />} New code
        </Button>
      </div>
      <Field label="Security code" hint="Type the characters in the image. Can't read it? Get a new code." required>
        <Input
          type="text"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          required
        />
      </Field>
    </div>
  );
});

Captcha.displayName = 'Captcha';
