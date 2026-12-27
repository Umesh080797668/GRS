'use client';

import React, { useEffect, useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { api, ApiError, MfaChallenge, SessionTokens } from '../../lib/api';
import { useLanguage } from '../../context/LanguageContext';
import { useAuth } from '../../context/AuthContext';
import { T } from '../T';

interface Props {
  challenge: MfaChallenge;
  notice?: string | null;
  onBack: () => void;
}

/**
 * Second step of sign-in: enter an authenticator code, or (for roles that must
 * enrol) set up an authenticator and save recovery codes first.
 */
export default function MfaStep({ challenge, notice, onBack }: Props) {
  const { t } = useLanguage();
  const { completeSession } = useAuth();
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // enrolment state
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [pending, setPending] = useState<{ session: SessionTokens; codes: string[] } | null>(null);

  const needsSetup = 'mfaSetupRequired' in challenge;

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.messageKey) setError(t(err.messageKey));
    else setError((err as Error)?.message || t('auth.error.auth_failed'));
  };

  useEffect(() => {
    if (!needsSetup) return;
    let cancelled = false;
    api
      .mfaSetupStart(challenge.mfaToken)
      .then(async (s) => {
        if (cancelled) return;
        setSetup(s);
        try {
          const QRCode = (await import('qrcode')).default;
          const url = await QRCode.toDataURL(s.otpauthUri, { margin: 1, width: 192 });
          if (!cancelled) setQr(url);
        } catch {
          // The manual key below still works.
        }
      })
      .catch(fail);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [needsSetup, challenge.mfaToken]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setError(null);
    setLoading(true);
    try {
      if (needsSetup) {
        const res = await api.mfaSetupConfirm(challenge.mfaToken, code.trim());
        setPending({ session: res, codes: res.recoveryCodes });
      } else {
        const session = await api.mfaVerify(
          challenge.mfaToken,
          useRecovery ? { recoveryCode: code.trim() } : { code: code.trim() },
        );
        await completeSession(session);
      }
    } catch (err) {
      fail(err);
    } finally {
      setLoading(false);
    }
  };

  if (pending) {
    const text = pending.codes.join('\n');
    return (
      <div>
        <h2 style={{ fontSize: 18, marginBottom: 8 }}>{<T k="auth.mfa.recovery_title" />}</h2>
        <p style={{ fontSize: 13, color: 'var(--slate-500)' }}>{t('auth.mfa.recovery_intro')}</p>
        <pre
          style={{
            background: 'var(--slate-50)',
            border: '1px solid var(--slate-200)',
            borderRadius: 8,
            padding: 12,
            fontSize: 14,
            letterSpacing: 1,
            textAlign: 'center',
          }}
        >
          {text}
        </pre>
        <button
          type="button"
          className="btn-primary"
          style={{ width: '100%', marginTop: 8 }}
          onClick={() => void completeSession(pending.session)}
        >
          {<T k="auth.mfa.continue" />}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={submit}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <ShieldCheck size={20} />
        <h2 style={{ fontSize: 18, margin: 0 }}>
          {needsSetup ? <T k="auth.mfa.setup_title" /> : <T k="auth.mfa.title" />}
        </h2>
      </div>

      {notice && <p style={{ fontSize: 13, color: 'var(--green-700, #15803d)' }}>{notice}</p>}
      <p style={{ fontSize: 13, color: 'var(--slate-500)' }}>
        {needsSetup ? t('auth.mfa.setup_intro') : t('auth.mfa.enter_code')}
      </p>

      {needsSetup && setup && (
        <div style={{ textAlign: 'center', margin: '12px 0' }}>
          {qr && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={qr} alt="" width={192} height={192} style={{ imageRendering: 'pixelated' }} />
          )}
          <div style={{ fontSize: 12, color: 'var(--slate-500)', marginTop: 4 }}>{t('auth.mfa.secret')}</div>
          <code style={{ fontSize: 13, wordBreak: 'break-all' }}>{setup.secret}</code>
        </div>
      )}

      <label className="form-label" htmlFor="mfa-code">
        {useRecovery ? <T k="auth.mfa.recovery_label" /> : <T k="auth.mfa.code_label" />}
      </label>
      <input
        id="mfa-code"
        className="input-field"
        value={code}
        onChange={(e) => setCode(e.target.value)}
        inputMode={useRecovery ? 'text' : 'numeric'}
        autoComplete="one-time-code"
        maxLength={useRecovery ? 16 : 6}
        autoFocus
        required
      />

      {error && (
        <div role="alert" style={{ color: 'var(--red-600, #dc2626)', fontSize: 13, marginTop: 8 }}>
          {error}
        </div>
      )}

      <button
        type="submit"
        className="btn-primary"
        disabled={loading || (needsSetup && !setup)}
        style={{ width: '100%', marginTop: 12 }}
      >
        {loading ? <Loader2 size={16} className="animate-spin" /> : needsSetup ? <T k="auth.mfa.confirm" /> : <T k="auth.mfa.verify" />}
      </button>

      {!needsSetup && (
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v);
            setCode('');
            setError(null);
          }}
          style={{ background: 'none', border: 0, color: 'var(--blue-600, #2563eb)', cursor: 'pointer', marginTop: 12, fontSize: 13 }}
        >
          {useRecovery ? <T k="auth.mfa.use_app" /> : <T k="auth.mfa.use_recovery" />}
        </button>
      )}
      <div>
        <button
          type="button"
          onClick={onBack}
          style={{ background: 'none', border: 0, color: 'var(--slate-500)', cursor: 'pointer', marginTop: 8, fontSize: 13 }}
        >
          {<T k="auth.mfa.back" />}
        </button>
      </div>
    </form>
  );
}
