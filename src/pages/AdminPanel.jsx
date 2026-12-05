/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiRequest } from '../lib/supabase.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useConfirm } from '../context/ConfirmContext.jsx';
import WorkspaceShell from '../components/WorkspaceShell.jsx';

const fmtDate = (d) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-CA', { month: 'short', day: 'numeric' }) : '—');

// /admin — staff-only vendor approval queue.
export default function AdminPanel() {
  const { authLoading, isAuthenticated, isAdmin, accessToken } = useAuth();
  const { addToast } = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [decisions, setDecisions] = useState({}); // id -> 'approved' | 'rejected'
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) navigate('/login', { state: { from: { pathname: '/admin' } } });
    else if (!isAdmin) {
      addToast('The admin panel is only for staff accounts.', 'info');
      navigate('/');
    }
  }, [authLoading, isAuthenticated, isAdmin, navigate, addToast]);

  useEffect(() => {
    if (!isAdmin || !accessToken) return;
    apiRequest('/api/admin/vendors/pending', {}, accessToken)
      .then((res) => setRows(res.vendors || []))
      .catch((err) => addToast(err.message || 'Could not load the approval queue.', 'error'))
      .finally(() => setLoading(false));
  }, [isAdmin, accessToken, addToast]);

  if (authLoading || !isAuthenticated || !isAdmin) return null;

  const act = async (row, action) => {
    setBusyId(row.id);
    try {
      if (action === 'approve') {
        await apiRequest(`/api/admin/vendors/${encodeURIComponent(row.id)}/approve`, { method: 'POST' }, accessToken);
        setDecisions((d) => ({ ...d, [row.id]: 'approved' }));
      } else if (action === 'undo') {
        await apiRequest(`/api/admin/vendors/${encodeURIComponent(row.id)}/unapprove`, { method: 'POST' }, accessToken);
        setDecisions(({ [row.id]: _, ...rest }) => rest);
      } else if (action === 'reject') {
        const ok = await confirm({
          title: `Reject ${row.name}?`,
          body: 'Their stall application will be removed. This can’t be undone.',
          confirmLabel: 'Reject stall',
          danger: true,
        });
        if (!ok) return;
        await apiRequest(`/api/admin/vendors/${encodeURIComponent(row.id)}/reject`, { method: 'POST' }, accessToken);
        setDecisions((d) => ({ ...d, [row.id]: 'rejected' }));
      }
    } catch (err) {
      addToast(err.message || 'Could not update this vendor.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = rows.filter((r) => !decisions[r.id]).length;

  return (
    <WorkspaceShell
      tag="staff"
      tagClass="text-staff"
      nav={[{ id: 'approvals', label: 'Vendor approvals', badge: pendingCount }]}
      active="approvals"
      onNav={() => {}}
    >
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 font-display font-extrabold text-[44px] tracking-[-0.04em] leading-[1.05]">Vendor approvals</h1>
        <p className="m-0 text-muted">New vendors stay hidden from shoppers until a staff member approves them.</p>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-[15px]">
          <thead>
            <tr className="text-left text-[13px] text-muted border-b border-brand">
              <th className="font-medium py-2.5 pr-3">Vendor</th>
              <th className="font-medium py-2.5 px-3">Market</th>
              <th className="font-medium py-2.5 px-3">Submitted</th>
              <th className="font-medium py-2.5 text-right">Decision</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const d = decisions[r.id];
              return (
                <tr key={r.id} className="border-b border-line">
                  <td className="py-4 pr-3">
                    <span className="flex flex-col">
                      <span className="font-semibold">{r.name}</span>
                      <span className="text-sm text-muted">{r.shortDescription || r.category}</span>
                    </span>
                  </td>
                  <td className="py-4 px-3">{r.marketName}</td>
                  <td className="py-4 px-3 tabular text-ink-2">{fmtDate(r.submittedAt)}</td>
                  <td className="py-2.5 text-right">
                    {!d && (
                      <span className="inline-flex gap-2">
                        <button type="button" disabled={busyId === r.id} onClick={() => act(r, 'reject')} className="bk-btn-secondary h-10 px-3.5">Reject</button>
                        <button type="button" disabled={busyId === r.id} onClick={() => act(r, 'approve')} className="bk-btn-primary h-10 px-3.5">Approve</button>
                      </span>
                    )}
                    {d === 'approved' && (
                      <span className="inline-flex items-center gap-2.5 text-sm font-semibold text-brand">
                        Approved
                        <button type="button" disabled={busyId === r.id} onClick={() => act(r, 'undo')} className="h-10 px-1.5 font-normal text-muted underline cursor-pointer">Undo</button>
                      </span>
                    )}
                    {d === 'rejected' && <span className="text-sm font-semibold text-danger">Rejected</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!loading && rows.length === 0 && <p className="m-0 py-8 text-muted">No vendors are waiting for approval.</p>}
      </div>
    </WorkspaceShell>
  );
}
