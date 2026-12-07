/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import AuthPage from '../components/AuthPage.jsx';
import { useToast } from '../context/ToastContext.jsx';

// /reset-password — asks for an email link; opened from that link (signed in), sets the new password.
export default function ResetPassword() {
  const { session, authLoading, requestPasswordReset, changePassword } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [linkFailed] = useState(() => window.location.hash.includes('error'));
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  if (authLoading) return null;
  const setting = Boolean(session);

  const submit = async (e) => {
    e.preventDefault();
    if (setting && value.length < 8) return setError('Use at least 8 characters for your password.');
    if (!setting && !/\S+@\S+\.\S+/.test(value)) return setError('Enter a valid email address.');
    setBusy(true);
    setError('');
    try {
      if (setting) {
        await changePassword(value);
        addToast('Password updated.');
        navigate('/');
      } else {
        await requestPasswordReset(value);
        setSentTo(value.trim());
      }
    } catch (err) {
      setError(err.message || 'That didn’t work. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthPage>
        <h1 className="h-page m-0 text-[40px]">{setting ? 'Set a new password' : 'Reset your password'}</h1>
        {linkFailed && !setting && <p role="alert" className="m-0 text-sm text-danger">That reset link has expired or was already used. Request a new one.</p>}
        {sentTo && !setting ? (
          <p role="status" className="m-0 text-ink-3">If there’s an account for <strong className="text-ink">{sentTo}</strong>, a reset link is on its way. Open it on this device.</p>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <label className="bk-label">
              {setting ? 'New password (8 characters or more)' : 'Email'}
              <input
                key={String(setting)}
                type={setting ? 'password' : 'email'}
                value={value}
                onChange={(e) => setValue(e.target.value)}
                autoComplete={setting ? 'new-password' : 'email'}
                className="bk-input font-normal"
              />
            </label>
            {error && <p role="alert" className="m-0 text-sm text-danger">{error}</p>}
            <button type="submit" disabled={busy} className="bk-btn-primary h-12 text-[15px]">
              {busy ? 'Working…' : setting ? 'Save password' : 'Email me a reset link'}
            </button>
          </form>
        )}
        {!setting && <Link to="/login" className="self-start text-sm text-brand font-semibold">Back to sign in</Link>}
      </AuthPage>
  );
}
