/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useConfirm } from '../context/ConfirmContext.jsx';
import { apiRequest } from '../lib/supabase.js';
import { fetchReviewedOrders } from '../data.js';
import { upcomingPickupDays, shortMarketName } from '../lib/geo.js';
import { Page, PageTitle, ProductThumb, money } from '../components/ui.jsx';
import { SOLD_BY, isEstimate, lineCents, maxQty, qtyText, selling, stepQty } from '../lib/selling.js';

// How each order status reads in the table, with its dot colour.
const STATUS = {
  awaiting_pickup: { label: 'Pending', dot: 'bg-pending' },
  completed: { label: 'Picked up', dot: 'bg-brand' },
  cancelled: { label: 'Cancelled', dot: 'bg-line-3' },
  no_show: { label: 'Missed pickup', dot: 'bg-danger' },
};

// "3 jars", "1.5 lb", "2 pieces (≈ 1 lb)".
const qtyLabel = (item) => qtyText(item, item.quantity);

// − amount + for one cart line. Stays between one step and the most allowed (stock or 100).
function CartStepper({ item, onChange }) {
  const rules = selling(item);
  const max = Math.max(rules.step, maxQty(item));
  const atMin = item.quantity - rules.step < rules.step - 1e-9;
  const atMax = item.quantity + rules.step > max + 1e-9;
  const label = rules.soldBy === SOLD_BY.WEIGHT ? qtyText(item, item.quantity) : String(item.quantity);
  return (
    <span className="flex items-center h-10 border border-line-2 rounded-[10px] bg-white shrink-0" aria-label={`Amount of ${item.name}`}>
      <button type="button" aria-label={`Less ${item.name}`} disabled={atMin} onClick={() => onChange(stepQty(item, item.quantity, -1, max))} className="w-9 h-[38px] text-lg cursor-pointer disabled:text-faint disabled:cursor-default">−</button>
      <span className={`${rules.soldBy === SOLD_BY.WEIGHT ? 'min-w-14' : 'min-w-6'} text-center font-semibold tabular text-sm whitespace-nowrap`}>{label}</span>
      <button type="button" aria-label={`More ${item.name}`} disabled={atMax} onClick={() => onChange(stepQty(item, item.quantity, 1, max))} className="w-9 h-[38px] text-lg cursor-pointer disabled:text-faint disabled:cursor-default">+</button>
    </span>
  );
}

// Inline 1–5 star picker + comment for a completed order.
function ReviewForm({ order, onDone, onCancel }) {
  const { accessToken } = useAuth();
  const { addToast } = useToast();
  const confirm = useConfirm();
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
    <form onSubmit={submit} className="flex flex-col gap-3 p-4 my-2 rounded-[14px] bg-white border border-line">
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

// /cart — cart grouped by vendor with a pickup day each, summary, and the user's orders.
export default function Cart() {
  const { cart, cartTotal, cartIsEstimate, removeFromCart, updateCartQuantity, placePreOrder, orders, user, isAuthenticated, transitionOrderStatus } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [pickupByVendor, setPickupByVendor] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [justPlaced, setJustPlaced] = useState(false);
  const [reviewed, setReviewed] = useState({});
  const [reviewingId, setReviewingId] = useState(null);

  // One group per vendor; the server creates one order per vendor too.
  const groups = useMemo(() => {
    const map = new Map();
    for (const item of cart) {
      const g = map.get(item.vendorId) || { vendorId: item.vendorId, vendorName: item.vendorName, marketName: item.marketName, marketHours: item.marketHours, items: [] };
      g.items.push(item);
      map.set(item.vendorId, g);
    }
    return [...map.values()].map((g) => ({
      ...g,
      total: g.items.reduce((s, i) => s + lineCents(i, i.quantity), 0) / 100,
      estimate: g.items.some((i) => isEstimate(i)),
      options: upcomingPickupDays(g.marketHours, g.marketName),
    }));
  }, [cart]);

  // Customers see orders they placed (vendors also receive orders, which live on the dashboard).
  const myOrders = useMemo(() => orders.filter((o) => !user || o.customerId === user.id), [orders, user]);

  // Which completed orders already have a review.
  useEffect(() => {
    const ids = myOrders.filter((o) => o.status === 'completed').map((o) => o.id);
    if (ids.length === 0) return;
    fetchReviewedOrders(ids)
      .then(setReviewed)
      .catch(() => {});
  }, [myOrders]);

  const handlePlace = async () => {
    if (cart.length === 0 || submitting) return;
    if (!isAuthenticated) {
      addToast('Sign in to place your pre-order. Your cart is saved.', 'info');
      navigate('/login', { state: { from: { pathname: '/cart' } } });
      return;
    }
    const pickupWindows = Object.fromEntries(groups.map((g) => [g.vendorId, pickupByVendor[g.vendorId] || g.options[0]]));
    setSubmitting(true);
    try {
      const created = await placePreOrder({ pickupWindow: groups[0]?.options[0], pickupWindows });
      if (created?.length) {
        setJustPlaced(true);
        addToast(`Pre-order sent to ${created.length} vendor${created.length === 1 ? '' : 's'}. Pay each one at pickup.`);
      }
    } catch (err) {
      addToast(err.message || 'Could not place your pre-order.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (order) => {
    const ok = await confirm({
      title: `Cancel order ${order.id}?`,
      body: `${order.vendorName || 'The vendor'} won't pack it. This can't be undone, but you can order again.`,
      confirmLabel: 'Cancel order',
      cancelLabel: 'Keep order',
      danger: true,
    });
    if (!ok) return;
    try {
      await transitionOrderStatus(order.id, 'cancelled');
      addToast(`Order ${order.id} cancelled.`);
    } catch (err) {
      addToast(err.message || 'Could not cancel this order.', 'error');
    }
  };

  return (
    <Page className="gap-14">
      <div className="flex flex-wrap gap-10 items-start">
        <section className="flex-[999_1_560px] min-w-0 flex flex-col gap-6">
          <PageTitle title="Your cart" subtitle="Each vendor packs your order separately. You collect it at their stall." />

          {groups.map((g) => (
            <article key={g.vendorId} className="border-t border-ink pt-[18px] flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="m-0 font-display font-bold text-[22px] tracking-[-0.02em]">
                  <Link to={`/vendors/${g.vendorId}`} className="text-ink no-underline hover:underline">{g.vendorName}</Link>
                </h2>
                <label className="flex items-center gap-2.5 text-sm text-muted">
                  Pick up at
                  <select
                    value={pickupByVendor[g.vendorId] || g.options[0]}
                    onChange={(e) => setPickupByVendor((p) => ({ ...p, [g.vendorId]: e.target.value }))}
                    className="bk-select"
                  >
                    {g.options.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
              </div>
              <ul className="list-none m-0 p-0">
                {g.items.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 border-b border-line">
                    <span className="flex items-center gap-4 flex-[1_1_200px] min-w-0">
                      <ProductThumb product={i} size={48} radius={10} />
                      <span className="flex flex-col min-w-0">
                        <span className="font-semibold truncate">{i.name}</span>
                        <span className="text-sm text-muted">{qtyLabel(i)}</span>
                      </span>
                    </span>
                    <CartStepper item={i} onChange={(q) => updateCartQuantity(i.id, q)} />
                    <span className="font-semibold tabular min-w-[84px] text-right">{isEstimate(i) && '≈ '}{money(lineCents(i, i.quantity) / 100)}</span>
                    <button type="button" onClick={() => removeFromCart(i.id)} className="h-11 px-2 text-sm text-muted underline cursor-pointer hover:text-ink">
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          ))}

          {groups.length === 0 && (
            <p className="m-0 py-10 text-center text-muted border border-dashed border-line-2 rounded-[14px]">
              {justPlaced ? 'Your pre-order is in. It appears in your orders below.' : 'Your cart is empty. '}
              {!justPlaced && <Link to="/" className="text-brand font-semibold">Browse markets</Link>}
            </p>
          )}
        </section>

        <aside className="flex-[1_1_320px] box-border p-6 rounded-2xl bg-white border border-line flex flex-col gap-4">
          <h2 className="m-0 font-display font-bold text-[22px] tracking-[-0.02em]">Summary</h2>
          <dl className="m-0 flex flex-col gap-2 text-[15px]">
            {groups.map((g) => (
              <div key={g.vendorId} className="flex justify-between gap-4">
                <dt className="text-muted">{g.vendorName}</dt>
                <dd className="m-0 tabular">{g.estimate && '≈ '}{money(g.total)}</dd>
              </div>
            ))}
            <div className="flex justify-between items-baseline pt-3.5 mt-1.5 border-t border-line">
              <dt className="font-semibold">Total</dt>
              <dd className="m-0 font-display font-extrabold text-[32px] tracking-[-0.03em] tabular">{cartIsEstimate && '≈ '}{money(cartTotal)}</dd>
            </div>
          </dl>
          {cartIsEstimate && (
            <p className="m-0 text-[13px] text-muted">Weighed items are priced at the stall, so the final total may change a little.</p>
          )}
          <p className="m-0 px-3 py-2.5 rounded-lg bg-soft text-sm">Pay each vendor at pickup. No card needed now.</p>
          <button
            type="button"
            onClick={handlePlace}
            disabled={cart.length === 0 || submitting}
            className={`${justPlaced && cart.length === 0 ? 'bk-btn-done' : 'bk-btn-primary'} h-[52px] rounded-xl text-base`}
          >
            {submitting ? 'Sending…' : justPlaced && cart.length === 0 ? 'Pre-order sent ✓' : 'Place pre-order'}
          </button>
          {!isAuthenticated && <p className="m-0 text-[13px] text-muted">You'll be asked to sign in first.</p>}
        </aside>
      </div>

      {isAuthenticated && (
        <section className="flex flex-col gap-4">
          <h2 className="m-0 font-display font-bold text-[30px] tracking-[-0.03em]">Past and upcoming orders</h2>
          {myOrders.length === 0 ? (
            <p className="m-0 text-muted">No orders yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-[15px]">
                <thead>
                  <tr className="text-left text-[13px] text-muted border-b border-ink">
                    <th className="font-medium py-2.5 pr-3">Order</th>
                    <th className="font-medium py-2.5 px-3">Vendor</th>
                    <th className="font-medium py-2.5 px-3">Pickup</th>
                    <th className="font-medium py-2.5 px-3">Status</th>
                    <th className="py-2.5"><span className="sr-only">Actions</span></th>
                  </tr>
                </thead>
                <tbody>
                  {myOrders.map((o) => {
                    const st = STATUS[o.status] || STATUS.awaiting_pickup;
                    const rating = reviewed[o.id];
                    const pickup = o.pickupWindow?.includes(' — ') ? o.pickupWindow.replace(' — ', ' · ') : `${shortMarketName(o.marketName)} · ${o.pickupWindow}`;
                    return (
                      <React.Fragment key={o.id}>
                        <tr className="border-b border-line">
                          <td className="py-3.5 pr-3 tabular text-muted">{o.id}</td>
                          <td className="py-3.5 px-3 font-semibold">{o.vendorName}</td>
                          <td className="py-3.5 px-3">{pickup}</td>
                          <td className="py-3.5 px-3">
                            <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                              <span aria-hidden="true" className={`w-2 h-2 rounded-full ${st.dot}`} />
                              {st.label}
                            </span>
                          </td>
                          <td className="py-2 text-right whitespace-nowrap">
                            {o.status === 'completed' && rating == null && reviewingId !== o.id && (
                              <button type="button" onClick={() => setReviewingId(o.id)} className="bk-btn h-10 px-3.5 bg-white text-brand border border-brand hover:bg-brand-soft">
                                Leave a review
                              </button>
                            )}
                            {o.status === 'completed' && rating != null && <span className="text-sm text-muted">You rated ★ {rating}</span>}
                            {o.status === 'awaiting_pickup' && (
                              <button type="button" onClick={() => handleCancel(o)} className="h-10 px-2 text-sm text-muted underline cursor-pointer hover:text-ink">
                                Cancel
                              </button>
                            )}
                          </td>
                        </tr>
                        {reviewingId === o.id && (
                          <tr>
                            <td colSpan={5}>
                              <ReviewForm
                                order={o}
                                onCancel={() => setReviewingId(null)}
                                onDone={(r) => {
                                  setReviewed((prev) => ({ ...prev, [o.id]: r }));
                                  setReviewingId(null);
                                }}
                              />
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}
