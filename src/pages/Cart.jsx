/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useConfirm } from '../context/ConfirmContext.jsx';
import { fetchReviewedOrders } from '../data.js';
import { pickupDays, shortMarketName } from '../lib/pickup.js';
import OrderCard from '../components/OrderCard.jsx';
import { Page, PageTitle, ProductThumb, money } from '../components/ui.jsx';
import { SOLD_BY, isEstimate, lineCents, maxQty, qtyText, selling, stepQty } from '../lib/selling.js';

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

// /cart — cart grouped by vendor with a pickup day each, summary, and the user's orders.
export default function Cart() {
  const { cart, cartTotal, cartIsEstimate, removeFromCart, updateCartQuantity, placePreOrder, orders, user, isAuthenticated, transitionOrderStatus } = useAuth();
  const { addToast } = useToast();
  const confirm = useConfirm();
  const navigate = useNavigate();

  const [pickupByVendor, setPickupByVendor] = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [placedIds, setPlacedIds] = useState([]);
  const [missingDay, setMissingDay] = useState('');
  const [reviewed, setReviewed] = useState({});

  // One group per vendor; the server creates one order per vendor too.
  const groups = useMemo(() => {
    const map = new Map();
    for (const item of cart) {
      const g = map.get(item.vendorId) || { vendorId: item.vendorId, vendorName: item.vendorName, marketName: item.marketName, marketHours: item.marketHours, marketAddress: item.marketAddress, stallLocation: item.stallLocation, pickupInstructions: item.pickupInstructions, items: [] };
      g.items.push(item);
      map.set(item.vendorId, g);
    }
    return [...map.values()].map((g) => ({
      ...g,
      total: g.items.reduce((s, i) => s + lineCents(i, i.quantity), 0) / 100,
      estimate: g.items.some((i) => isEstimate(i)),
      options: pickupDays(g.marketHours, g.marketName).slice(0, 3),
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

  // No day is preselected: the shopper has to pick the one they can make.
  const chosenDay = (g) => g.options.find((d) => d.label === pickupByVendor[g.vendorId]);

  const placed = cart.length === 0 ? orders.filter((o) => placedIds.includes(o.id)) : [];
  const history = myOrders.filter((o) => !placed.some((p) => p.id === o.id));
  const upcoming = history.filter((o) => o.status === 'awaiting_pickup');
  const past = history.filter((o) => o.status !== 'awaiting_pickup');
  const orderCard = (o) => (
    <OrderCard key={o.id} order={o} rating={reviewed[o.id]} onCancel={() => handleCancel(o)} onReviewed={(r) => setReviewed((prev) => ({ ...prev, [o.id]: r }))} />
  );

  const handlePlace = async () => {
    if (cart.length === 0 || submitting) return;
    if (!isAuthenticated) {
      addToast('Sign in to place your pre-order. Your cart is saved.', 'info');
      navigate('/login', { state: { from: { pathname: '/cart' } } });
      return;
    }
    const unchosen = groups.find((g) => !chosenDay(g));
    if (unchosen) {
      setMissingDay(unchosen.vendorId);
      document.getElementById(`pickup-${unchosen.vendorId}`)?.focus();
      return;
    }
    const pickupWindows = Object.fromEntries(groups.map((g) => [g.vendorId, chosenDay(g).label]));
    setSubmitting(true);
    try {
      const created = await placePreOrder({ pickupWindow: pickupWindows[groups[0].vendorId], pickupWindows });
      if (created?.length) {
        setPlacedIds(created.map((o) => o.id));
        window.scrollTo(0, 0);
      }
    } catch (err) {
      addToast(err.message || 'Could not place your pre-order.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (order) => {
    const ok = await confirm({
      title: `Cancel your ${order.pickupWindow?.split(' — ')[1] || ''} order from ${order.vendorName}?`,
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
      {placed.length > 0 ? (
        <section aria-live="polite" className="flex flex-col gap-5">
          <PageTitle
            title="Pre-order sent"
            subtitle={placed.every((o) => o.total != null) ? `Bring ${placed.some((o) => o.isEstimate) ? 'about ' : ''}${money(placed.reduce((s, o) => s + o.total, 0))} in total and pay each vendor at pickup.` : 'Pay each vendor at pickup.'}
          />
          {placed.map(orderCard)}
          <Link to="/" className="bk-btn-secondary self-start no-underline">Back to markets</Link>
        </section>
      ) : (
        <div className="flex flex-wrap gap-10 items-start">
          <section className="flex-[999_1_560px] min-w-0 flex flex-col gap-6">
            <PageTitle title="Your cart" subtitle="Each vendor packs your order separately. You collect it at their stall." />

            {groups.map((g) => (
              <article key={g.vendorId} className="border-t border-brand pt-[18px] flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="m-0 font-display font-bold text-[22px] tracking-[-0.02em]">
                    <Link to={`/vendors/${g.vendorId}`} className="text-ink no-underline hover:underline">{g.vendorName}</Link>
                  </h2>
                  {g.options.length > 0 && (
                    <label className="flex items-center gap-2.5 text-sm text-muted">
                      Pickup day
                      <select
                        id={`pickup-${g.vendorId}`}
                        value={chosenDay(g)?.label || ''}
                        onChange={(e) => {
                          setPickupByVendor((p) => ({ ...p, [g.vendorId]: e.target.value }));
                          setMissingDay('');
                        }}
                        aria-invalid={missingDay === g.vendorId}
                        className={`bk-select ${missingDay === g.vendorId ? 'border-danger' : ''}`}
                      >
                        <option value="" disabled>Choose a day</option>
                        {g.options.map((d) => <option key={d.label} value={d.label}>{d.label}</option>)}
                      </select>
                    </label>
                  )}
                </div>
                <div className="flex flex-col gap-1 text-sm">
                  {missingDay === g.vendorId && <p role="alert" className="m-0 text-danger font-semibold">Choose a pickup day for {g.vendorName}.</p>}
                  {g.options.length === 0 && <p className="m-0 text-danger">No market days listed in the next three weeks. Remove these items to order the rest.</p>}
                  {chosenDay(g) && <p className="m-0 font-semibold tabular">Open {chosenDay(g).hours}</p>}
                  <p className="m-0 text-muted">{[shortMarketName(g.marketName), g.marketAddress, g.stallLocation].filter(Boolean).join(' · ')}</p>
                  {g.pickupInstructions && <p className="m-0 text-muted">{g.pickupInstructions}</p>}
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
                Your cart is empty. <Link to="/" className="text-brand font-semibold">Browse markets</Link>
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
              className="bk-btn-primary h-[52px] rounded-xl text-base"
            >
              {submitting ? 'Sending…' : 'Place pre-order'}
            </button>
            {!isAuthenticated && <p className="m-0 text-[13px] text-muted">You'll be asked to sign in first.</p>}
          </aside>
        </div>
      )}

      {isAuthenticated && (
        <section className="flex flex-col gap-4">
          <h2 className="m-0 font-display font-bold text-[30px] tracking-[-0.03em]">Your orders</h2>
          {history.length === 0 && <p className="m-0 text-muted">{placed.length ? 'No other orders.' : 'No orders yet.'}</p>}
          {upcoming.map(orderCard)}
          {past.length > 0 && (
            <details>
              <summary className="py-3 font-semibold cursor-pointer">Past orders ({past.length})</summary>
              <div className="flex flex-col gap-4 pt-2">{past.map(orderCard)}</div>
            </details>
          )}
        </section>
      )}
    </Page>
  );
}
