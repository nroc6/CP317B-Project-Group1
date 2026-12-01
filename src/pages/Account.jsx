/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const sideLink = 'flex items-center h-11 px-3 rounded-[10px] text-ink-2 no-underline hover:bg-soft';
const workspaceLink =
  'flex items-center justify-between h-12 px-3.5 rounded-[10px] border border-line-2 bg-white text-ink font-semibold no-underline hover:border-ink';

// /account — "My details" form, links to orders/favourites, vendor/admin workspaces, logout and delete.
export default function Account() {
  const { user, isAuthenticated, authLoading, isVendor, isAdmin, logout, deleteAccount, updateProfile, changePassword } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) navigate('/login', { state: { from: { pathname: '/account' } } });
  }, [authLoading, isAuthenticated, navigate]);

  useEffect(() => {
    if (user) {
      setFirstName(user.firstName || '');
      setLastName(user.lastName || '');
    }
  }, [user]);

  if (!isAuthenticated || !user) return null;

  const dirty = firstName !== (user.firstName || '') || lastName !== (user.lastName || '');

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ firstName: firstName.trim(), lastName: lastName.trim() });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      addToast(err.message || 'Could not save your details.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePassword = async () => {
    if (newPassword.length < 8) return addToast('Use at least 8 characters for your password.', 'error');
    try {
      await changePassword(newPassword);
      setNewPassword('');
      setPwOpen(false);
      addToast('Password updated.');
    } catch (err) {
      addToast(err.message || 'Could not change your password.', 'error');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteAccount();
      addToast('Your account has been deleted.');
      navigate('/');
    } catch (err) {
      addToast(err.message || 'Could not delete your account.', 'error');
      setDeleting(false);
    }
  };

  // Leave the page first so the signed-out redirect above doesn't send us to /login.
  const handleLogout = async () => {
    navigate('/');
    await logout();
  };

  return (
    <main className="max-w-[1100px] mx-auto w-full box-border px-7 pt-10 pb-16 flex flex-wrap gap-14 items-start">
      <aside className="flex-[1_1_240px] max-w-[280px] flex flex-col gap-6">
        <div className="flex flex-col gap-0.5">
          <p className="m-0 font-display font-bold text-[26px] tracking-[-0.03em]">Hi, {user.firstName}</p>
          <p className="m-0 text-sm text-muted">{user.email}</p>
        </div>
        <nav aria-label="Account" className="flex flex-col gap-0.5">
          <Link to="/account" aria-current="page" className={`${sideLink} bg-soft text-ink font-semibold`}>My details</Link>
          <Link to="/cart" className={sideLink}>My orders</Link>
          <Link to="/favourites" className={sideLink}>Favourites</Link>
        </nav>
        {(isVendor || isAdmin) && (
          <div className="flex flex-col gap-2 pt-5 border-t border-line">
            <p className="m-0 mb-1 text-xs font-semibold tracking-[0.08em] uppercase text-muted">Workspaces</p>
            {isVendor && (
              <Link to="/dashboard" className={workspaceLink}><span>Vendor dashboard</span><span aria-hidden="true">→</span></Link>
            )}
            {isAdmin && (
              <Link to="/admin" className={workspaceLink}><span>Admin panel</span><span aria-hidden="true">→</span></Link>
            )}
          </div>
        )}
        <button type="button" onClick={handleLogout} className="self-start h-11 px-3 text-ink-2 underline cursor-pointer hover:text-ink">
          Sign out
        </button>
      </aside>

      <div className="flex-[999_1_480px] min-w-0 max-w-[560px] flex flex-col gap-12">
        <form onSubmit={handleSave} className="flex flex-col gap-5">
          <h1 className="m-0 mb-1 font-display font-extrabold text-[44px] tracking-[-0.04em] leading-[1.05]">My details</h1>
          <div className="grid grid-cols-2 gap-4">
            <label className="bk-label">
              First name
              <input type="text" value={firstName} onChange={(e) => setFirstName(e.target.value)} className="bk-input font-normal" required maxLength={60} />
            </label>
            <label className="bk-label">
              Last name
              <input type="text" value={lastName} onChange={(e) => setLastName(e.target.value)} className="bk-input font-normal" maxLength={60} />
            </label>
          </div>
          <label className="bk-label">
            <span>Email <span className="font-normal text-muted">(used to sign in)</span></span>
            <input type="email" value={user.email} readOnly className="bk-input font-normal bg-soft text-ink-3" />
          </label>

          <div className="flex flex-col gap-3 py-3.5 border-y border-line">
            <div className="flex items-center justify-between gap-4">
              <span className="flex flex-col">
                <span className="text-sm font-semibold">Password</span>
                <span className="text-sm text-muted">Change the password you sign in with</span>
              </span>
              <button type="button" onClick={() => setPwOpen((v) => !v)} className="bk-btn-secondary">{pwOpen ? 'Close' : 'Change'}</button>
            </div>
            {pwOpen && (
              <div className="flex gap-2">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (8+ characters)"
                  autoComplete="new-password"
                  className="bk-input"
                />
                <button type="button" onClick={handlePassword} className="bk-btn-primary h-12">Update</button>
              </div>
            )}
          </div>

          <button type="submit" disabled={saving || (!dirty && !saved)} className={`${saved ? 'bk-btn-done' : 'bk-btn-primary'} self-start h-12 px-[22px] text-[15px]`}>
            {saving ? 'Saving…' : saved ? 'Saved ✓' : 'Save changes'}
          </button>
        </form>

        <section className="flex flex-col gap-2.5 p-5 rounded-[14px] border border-danger-line bg-danger-soft">
          <h2 className="m-0 text-base font-semibold">Delete account</h2>
          <p className="m-0 text-sm text-ink-3">Permanently removes your account, orders and favourites. This can't be undone.</p>
          {confirmDelete ? (
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleDelete} disabled={deleting} className="bk-btn bg-danger text-white border border-danger">
                {deleting ? 'Deleting…' : 'Yes, delete my account'}
              </button>
              <button type="button" onClick={() => setConfirmDelete(false)} className="bk-btn-secondary">Keep my account</button>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirmDelete(true)} className="bk-btn-danger self-start">Delete my account</button>
          )}
        </section>
      </div>
    </main>
  );
}
