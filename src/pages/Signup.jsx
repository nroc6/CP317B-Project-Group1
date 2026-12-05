/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const ROLES = [
  { id: 'customer', title: 'I’m shopping', body: 'Pre-order and pick up at the market.' },
  { id: 'vendor', title: 'I sell at a market', body: 'List products. Staff approve new stalls first.' },
];

// /signup — create a customer or vendor account.
export default function Signup() {
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [role, setRole] = useState('customer');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState('');

  const { signup } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const handleSignup = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    setErrorMsg('');

    if (!firstName.trim() || !lastName.trim() || !email.trim()) return setErrorMsg('Please fill in your name and email.');
    if (!/\S+@\S+\.\S+/.test(email)) return setErrorMsg('Please enter a valid email address.');
    if (password.length < 6) return setErrorMsg('Use at least 6 characters for your password.');
    if (password !== confirmPassword) return setErrorMsg('The two passwords don’t match.');

    setIsSubmitting(true);
    const res = await signup({ firstName, lastName, email, password, role, vendorName: role === 'vendor' ? vendorName : undefined });
    setIsSubmitting(false);

    if (!res.success) return setErrorMsg(res.error || 'Could not create your account.');
    if (res.requiresEmailConfirmation) {
      setConfirmationEmail(email.trim().toLowerCase());
      return;
    }
    if (role === 'vendor') {
      addToast('Stall submitted. Staff will approve it before shoppers can see it.', 'info', 5000);
      navigate('/dashboard');
    } else {
      addToast(`Welcome to Basket, ${firstName}!`);
      navigate('/');
    }
  };

  if (confirmationEmail) {
    return (
      <main className="min-h-[70vh] flex items-center justify-center px-7 py-14">
        <div className="w-full max-w-[420px] flex flex-col gap-4">
          <h1 className="h-page m-0 text-[40px]">Check your email</h1>
          <p className="m-0 text-ink-3">
            We sent a confirmation link to <strong className="text-ink">{confirmationEmail}</strong>. Open it to activate your account, then sign in.
          </p>
          <Link to="/login" className="bk-btn-primary self-start no-underline">Go to sign in</Link>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-[70vh] flex items-center justify-center px-7 py-14">
      <div className="w-full max-w-[480px] flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="h-page m-0 text-[44px]">Create an account</h1>
          <p className="m-0 text-muted">
            Already have one? <Link to="/login" className="text-brand font-semibold">Sign in</Link>
          </p>
        </div>

        <form onSubmit={handleSignup} className="flex flex-col gap-4 p-6 bk-card">
          <div role="radiogroup" aria-label="Account type" className="grid grid-cols-2 gap-2">
            {ROLES.map((r) => (
              <button
                key={r.id}
                type="button"
                role="radio"
                aria-checked={role === r.id}
                onClick={() => setRole(r.id)}
                className={`text-left p-3.5 rounded-[10px] border cursor-pointer ${
                  role === r.id ? 'border-brand bg-brand-soft shadow-[inset_0_0_0_1px_var(--color-brand)]' : 'border-line-2 bg-white hover:border-brand'
                }`}
              >
                <span className="block font-semibold text-sm">{r.title}</span>
                <span className="block text-[13px] text-muted mt-0.5">{r.body}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="bk-label">
              First name
              <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} autoComplete="given-name" className="bk-input font-normal" />
            </label>
            <label className="bk-label">
              Last name
              <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} autoComplete="family-name" className="bk-input font-normal" />
            </label>
          </div>
          {role === 'vendor' && (
            <label className="bk-label">
              Stall name
              <input type="text" value={vendorName} onChange={(e) => setVendorName(e.target.value)} placeholder="e.g. Hillside Apiary" className="bk-input font-normal" />
            </label>
          )}
          <label className="bk-label">
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="bk-input font-normal" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="bk-label">
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" className="bk-input font-normal" />
            </label>
            <label className="bk-label">
              Confirm password
              <input type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} autoComplete="new-password" className="bk-input font-normal" />
            </label>
          </div>
          {errorMsg && <p className="m-0 text-sm text-danger" role="alert">{errorMsg}</p>}
          <button type="submit" disabled={isSubmitting} className="bk-btn-primary h-12 text-[15px]">
            {isSubmitting ? 'Creating account…' : role === 'vendor' ? 'Submit my stall' : 'Create account'}
          </button>
        </form>
      </div>
    </main>
  );
}
