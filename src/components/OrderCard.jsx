/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { apiRequest } from '../lib/supabase.js';
import { pickupDays } from '../lib/pickup.js';
import { qtyText } from '../lib/selling.js';
import { money } from './ui.jsx';

// How each order status reads, with its dot colour.
const STATUS = {
  awaiting_pickup: { label: 'Pending', dot: 'bg-pending' },
  completed: { label: 'Picked up', dot: 'bg-brand' },
  cancelled: { label: 'Cancelled', dot: 'bg-line-3' },
  no_show: { label: 'Missed pickup', dot: 'bg-danger' },
};

// Inline 1–5 star picker + comment for a completed order.
function ReviewForm({ order, onDone, onCancel }) {
  const { accessToken } = useAuth();
  const { addToast } = useToast();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!comment.trim()) return addToast('Add a short comment with your rating.', 'error');
    setBusy(true);
    try {
      await apiRequest(
        '/api/reviews',
        { method: 'POST', body: JSON.stringify({ vendorId: order.vendorId, orderId: order.id, rating, comment: comment.trim() }) },
        accessToken
      );
      addToast(`Thanks! Your review of ${order.vendorName} is up.`);
      onDone(rating);
    } catch (err) {
      addToast(err.message || 'Could not post your review.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 pt-4 border-t border-line">
      <div className="flex items-center gap-1" role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={rating === n}
            aria-label={`${n} star${n > 1 ? 's' : ''}`}
            onClick={() => setRating(n)}
            className={`text-2xl leading-none cursor-pointer ${n <= rating ? 'text-ink' : 'text-line-3'}`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        rows={2}
        value={comment}
        onChange={(e) => setComment(e.target.value)}
        maxLength={1000}
        aria-label="Review comment"
        placeholder={`How was your pickup from ${order.vendorName}?`}
        className="bk-input h-auto py-2.5 resize-y"
      />
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="bk-btn-primary">{busy ? 'Posting…' : 'Post review'}</button>
        <button type="button" onClick={onCancel} className="bk-btn-secondary">Cancel</button>
      </div>
    </form>
  );
}

// Everything a shopper needs at the stall: when, where, which order, what, and how much to bring.
export default function OrderCard({ order: o, rating, onCancel, onReviewed }) {
  const [reviewing, setReviewing] = useState(false);
  const st = STATUS[o.status] || STATUS.awaiting_pickup;
  const pending = st === STATUS.awaiting_pickup;
  // Counted from the day the order was placed, so older orders still find their date.
  const hours = o.createdAt ? pickupDays(o.marketHours, o.marketName, new Date(o.createdAt)).find((d) => d.label === o.pickupWindow)?.hours : '';
  const where = [o.marketAddress, o.stallLocation].filter(Boolean).join(' · ');

  return (
    <article className="bk-card p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
        <div className="flex flex-col gap-0.5 min-w-0">
          <h3 className="m-0 font-display font-bold text-[20px] tracking-[-0.02em]">{o.pickupWindow?.replace(' — ', ' · ') || 'Order received'}</h3>
          {o.vendorName && <p className="m-0 text-sm font-semibold">{o.vendorName}</p>}
          {hours && <p className="m-0 text-sm tabular">Open {hours}</p>}
          {where && <p className="m-0 text-sm text-muted">{where}</p>}
        </div>
        <p className="m-0 flex flex-col sm:items-end gap-0.5 text-sm">
          <span className="inline-flex items-center gap-1.5 font-medium">
            <span aria-hidden="true" className={`w-2 h-2 rounded-full ${st.dot}`} />
            {st.label}
          </span>
          <span className="text-muted tabular">{o.id}</span>
        </p>
      </div>

      {o.items?.length > 0 && (
        <ul className="list-none m-0 p-0 border-t border-line text-[15px]">
          {o.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-4 py-2 border-b border-line">
              <span className="min-w-0 break-words">{i.name} <span className="text-muted">· {qtyText(i, i.quantity)}</span></span>
              <span className="tabular whitespace-nowrap">{money(i.lineTotal)}</span>
            </li>
          ))}
        </ul>
      )}

      {o.total != null && (
        <p className="m-0 flex justify-between gap-4 font-semibold">
          <span>{pending ? 'Bring to pay at the stall' : 'Total'}</span>
          <span className="tabular whitespace-nowrap">{o.isEstimate && '≈ '}{money(o.total)}</span>
        </p>
      )}
      {pending && o.pickupInstructions && <p className="m-0 px-3 py-2.5 rounded-lg bg-soft text-sm">{o.pickupInstructions}</p>}

      {pending && (
        <button type="button" onClick={onCancel} className="self-start h-11 text-sm text-muted underline cursor-pointer hover:text-ink">Cancel order</button>
      )}
      {o.status === 'completed' && rating == null && !reviewing && (
        <button type="button" onClick={() => setReviewing(true)} className="self-start bk-btn-secondary text-brand">Leave a review</button>
      )}
      {o.status === 'completed' && rating != null && <p className="m-0 text-sm text-muted">You rated ★ {rating}</p>}
      {reviewing && rating == null && (
        <ReviewForm order={o} onCancel={() => setReviewing(false)} onDone={(r) => { setReviewing(false); onReviewed(r); }} />
      )}
    </article>
  );
}
