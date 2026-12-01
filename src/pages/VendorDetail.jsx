/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { fetchVendorDetail } from '../data.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { useFavouriteToggle } from '../hooks/useFavouriteToggle.js';
import { marketDays } from '../lib/geo.js';
import {
  BackLink,
  FavouriteButton,
  LetterTile,
  Page,
  PageLoading,
  PageMessage,
  Stars,
} from '../components/ui.jsx';
import ProductRow from '../components/ProductRow.jsx';
import { maxQty, qtyText, selling, stepQty } from '../lib/selling.js';

const REVIEWS_SHOWN = 3;

// /vendors/:id — stall header, this week's products with quantity + add to cart, and reviews.
export default function VendorDetail() {
  const { id } = useParams();
  const { isFavourite, addToCart, cart, user } = useAuth();
  const { addToast } = useToast();
  const toggleFav = useFavouriteToggle();

  const [vendor, setVendor] = useState(null);
  const [market, setMarket] = useState(null);
  const [products, setProducts] = useState([]);
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [qty, setQty] = useState({});
  const [showAllReviews, setShowAllReviews] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    fetchVendorDetail(id)
      .then((res) => {
        if (!active) return;
        if (!res) return setErrorMsg('Vendor not found.');
        setVendor(res.vendor);
        setMarket(res.market);
        setProducts(res.products);
        setReviews(res.reviews);
      })
      .catch((err) => active && setErrorMsg(err.message || 'Failed to load vendor.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  if (loading) return <PageLoading />;
  if (errorMsg || !vendor) return <PageMessage title={errorMsg || 'Vendor not found'} />;

  const inCartQty = (p) => cart.find((item) => item.productId === p.id)?.quantity || 0;
  const roomFor = (p) => maxQty(p, inCartQty(p));
  // Stepper value: whatever the shopper picked, kept within one step and what's still available.
  const qtyOf = (p) => {
    const step = selling(p).step;
    const wanted = qty[p.id] ?? step;
    return Math.max(step, Math.min(wanted, Math.max(step, roomFor(p))));
  };
  const stepQtyOf = (p, dir) => setQty((prev) => ({ ...prev, [p.id]: stepQty(p, qtyOf(p), dir, roomFor(p)) }));

  const handleAdd = (p) => {
    if (!market) {
      addToast('This vendor has no market set up for pickup yet.', 'error');
      return;
    }
    const wanted = qtyOf(p);
    const added = addToCart(p, vendor, market, wanted);
    if (!added) {
      addToast(`You already have all of the available ${p.name} in your cart.`, 'info');
    } else if (added < wanted) {
      addToast(`Added ${qtyText(p, added)} of ${p.name}. That's all that's left.`, 'info');
    } else {
      addToast(`Added ${qtyText(p, added)} ${selling(p).unit === 'each' ? '× ' : 'of '}${p.name} to your cart`);
    }
    // Back to one step, so the next tap on "Add" doesn't silently add the same amount again.
    setQty((prev) => ({ ...prev, [p.id]: undefined }));
  };

  // Vendors looking at their own stall see a note instead of buy buttons.
  const isOwnStall = Boolean(user?.vendorId && user.vendorId === vendor.id);

  const avg = reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : null;
  const shownReviews = showAllReviews ? reviews : reviews.slice(0, REVIEWS_SHOWN);
  const days = market ? marketDays(market) : '';

  return (
    <Page className="gap-8 pt-7">
      {market ? <BackLink to={`/markets/${market.id}`}>{market.name}</BackLink> : <BackLink to="/">Back to map</BackLink>}

      <section className="flex flex-wrap items-center gap-7 pb-8 border-b border-ink">
        <LetterTile name={vendor.name} colourKey={vendor.id} category={vendor.category} size={128} radius={20} fontSize={72} />
        <div className="flex-[1_1_360px] flex flex-col gap-2.5">
          <h1 className="m-0 font-display font-extrabold text-[52px] tracking-[-0.04em] leading-none">{vendor.name}</h1>
          <p className="m-0 text-base text-ink-3">
            {vendor.shortDescription || vendor.category}
            {avg != null && (
              <>
                {' · '}
                <span className="text-ink font-semibold">★ {avg.toFixed(1)}</span>{' '}
                <a href="#reviews" className="text-brand">{reviews.length} review{reviews.length === 1 ? '' : 's'}</a>
              </>
            )}
          </p>
          <p className="m-0 flex flex-wrap gap-2 text-sm">
            {market && <span className="px-2.5 py-1 rounded-md bg-soft">{[market.name, days].filter(Boolean).join(' · ')}</span>}
            {vendor.stallLocation && <span className="px-2.5 py-1 rounded-md bg-soft">{vendor.stallLocation}</span>}
            <span className="px-2.5 py-1 rounded-md bg-brand-soft text-brand font-semibold">Pickup at market</span>
          </p>
        </div>
        {!isOwnStall && <FavouriteButton active={isFavourite(vendor.id)} onClick={() => toggleFav(vendor, 'vendor')} />}
      </section>

      <div className="flex flex-wrap gap-12 items-start">
        <section className="flex-[999_1_560px] min-w-0 flex flex-col gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <h2 className="m-0 font-display font-bold text-[28px] tracking-[-0.03em]">This week</h2>
            <span className="text-sm text-muted">
              {vendor.pickupInstructions || (days ? `Pick up ${days} at the stall` : 'Pick up at the stall')}
            </span>
          </div>

          <ul className="list-none m-0 p-0 flex flex-col">
            {products.map((p) => (
              <ProductRow
                key={p.id}
                ownStall={isOwnStall}
                inCartText={inCartQty(p) > 0 ? `${qtyText(p, inCartQty(p))} in cart` : ''}
                product={p}
                qty={qtyOf(p)}
                room={roomFor(p)}
                onStep={(dir) => stepQtyOf(p, dir)}
                onAdd={() => handleAdd(p)}
                added={inCartQty(p) > 0}
                fav={isFavourite(p.id)}
                onFav={() => toggleFav(p, 'product')}
              />
            ))}
          </ul>
          {products.length === 0 && <p className="m-0 py-6 text-muted">No products listed this week.</p>}
        </section>

        <aside id="reviews" className="flex-[1_1_300px] flex flex-col gap-4">
          <h2 className="m-0 font-display font-bold text-[28px] tracking-[-0.03em]">Reviews</h2>
          {avg != null ? (
            <div className="flex items-baseline gap-2.5 pb-4 border-b border-line">
              <span className="font-display font-extrabold text-5xl tracking-[-0.04em] leading-none">{avg.toFixed(1)}</span>
              <span className="text-sm text-muted">from {reviews.length} pickup{reviews.length === 1 ? '' : 's'}</span>
            </div>
          ) : (
            <p className="m-0 pb-4 border-b border-line text-sm text-muted">No reviews yet. Reviews come from completed pickups.</p>
          )}
          {shownReviews.map((r) => (
            <article key={r.id} className="flex flex-col gap-1.5 pb-4 border-b border-line">
              <span className="flex justify-between text-sm">
                <span className="font-semibold">{r.customerName}</span>
                <Stars rating={r.rating} />
              </span>
              <p className="m-0 text-[15px] text-ink-2">{r.comment}</p>
            </article>
          ))}
          {reviews.length > REVIEWS_SHOWN && (
            <button type="button" onClick={() => setShowAllReviews((v) => !v)} className="self-start text-sm font-semibold text-brand cursor-pointer hover:underline">
              {showAllReviews ? 'Show fewer' : `All ${reviews.length} reviews`}
            </button>
          )}
        </aside>
      </div>
    </Page>
  );
}
