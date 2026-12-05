/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const DEMO_PASSWORD = 'demo1234';
const DEMO_ACCOUNTS = [
  { label: 'Customer demo', email: 'customer@basket.ca' },
  { label: 'Vendor demo', email: 'vendor@basket.ca' },
];

// /login — email + password sign in, plus one-click demo accounts when they're switched on.
export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  // Demo buttons show only when the server says demo accounts are switched on
  // (ENABLE_DEMO_ACCOUNTS). Hidden by default, e.g. if the server can't be reached.
  const [demosOn, setDemosOn] = useState(false);
  useEffect(() => {
    let active = true;
    fetch('/api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((h) => active && setDemosOn(Boolean(h?.demoAccounts)))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  const { login, isSupabaseConfigured } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const location = useLocation();

  const from = location.state?.from?.pathname || '/';

  // Signs in, then sends vendors to their dashboard, staff to the admin panel, and others back where they were.
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isLoading) return;
    setError('');
    if (!email || !password) return setError('Enter your email and password.');

    setIsLoading(true);
    const result = await login(email, password);
    setIsLoading(false);

    if (!result.success) return setError(result.error || 'That email and password don’t match.');
    addToast(`Welcome back, ${result.user?.firstName || 'friend'}!`);
    const role = result.user?.role;
    if (from !== '/' && from !== '/login') navigate(from);
    else if (role === 'vendor') navigate('/dashboard');
    else if (role === 'admin') navigate('/admin');
    else navigate('/');
  };

  return (
    <main className="min-h-[70vh] flex items-center justify-center px-7 py-14">
      <div className="w-full max-w-[420px] flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="h-page m-0 text-[44px]">Sign in</h1>
          <p className="m-0 text-muted">Pre-order from your market, or manage your stall.</p>
        </div>

        {!isSupabaseConfigured && (
          <p className="m-0 px-3 py-2.5 rounded-lg bg-danger-soft border border-danger-line text-sm text-danger">
            Supabase isn't configured yet. Add your keys to .env to sign in.
          </p>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4 p-6 bk-card">
          <label className="bk-label">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="bk-input font-normal" required />
          </label>
          <label className="bk-label">
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" className="bk-input font-normal" required />
          </label>
          <Link to="/reset-password" className="self-start -mt-2 py-1 text-sm text-brand font-semibold">Forgot your password?</Link>
          {error && <p className="m-0 text-sm text-danger" role="alert">{error}</p>}
          <button type="submit" disabled={isLoading} className="bk-btn-primary h-12 text-[15px]">
            {isLoading ? 'Signing in…' : 'Sign in'}
          </button>
          <p className="m-0 text-sm text-muted text-center">
            New to Basket? <Link to="/signup" className="text-brand font-semibold">Create an account</Link>
          </p>
        </form>

        {demosOn && (
          <div className="flex flex-col gap-2">
            <p className="m-0 bk-eyebrow text-xs">Try a demo account</p>
            <div className="flex gap-2">
              {DEMO_ACCOUNTS.map((d) => (
                <button
                  key={d.email}
                  type="button"
                  onClick={() => {
                    setEmail(d.email);
                    setPassword(DEMO_PASSWORD);
                  }}
                  className="bk-btn-secondary flex-1"
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
