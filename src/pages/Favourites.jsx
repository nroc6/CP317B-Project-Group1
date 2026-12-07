/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchMarkets, fetchVendors, fetchProductsByIds } from '../data.js';
import { isSupabaseConfigured } from '../lib/supabase.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useFavouriteToggle } from '../hooks/useFavouriteToggle.js';
import { distanceKm, formatKm, marketDays, useUserLocation } from '../lib/geo.js';
import { HeartIcon, Page, PageTitle, ProductThumb, priceText, ratingText } from '../components/ui.jsx';

const SECTIONS = ['Vendors', 'Markets', 'Items'];

// /favourites — saved vendors, markets and items, on one page.
export default function Favourites() {
  const { favourites, isAuthenticated, authLoading } = useAuth();
  const toggleFav = useFavouriteToggle();
  const { location } = useUserLocation();

  const [catalog, setCatalog] = useState({ markets: [], vendors: [], products: [] });
  const [loading, setLoading] = useState(true);

  // Favourites are stored as plain IDs, so look each one up as a market, vendor or product.
  const idsKey = favourites.join(',');
  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured || !isAuthenticated) {
      setLoading(false);
      return;
    }
    Promise.all([fetchMarkets(), fetchVendors(), fetchProductsByIds(favourites)])
      .then(([markets, vendors, products]) => active && setCatalog({ markets, vendors, products }))
      .catch(() => {})
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey, isAuthenticated]);

  const saved = useMemo(() => {
    const ids = new Set(favourites);
    const marketsById = Object.fromEntries(catalog.markets.map((m) => [m.id, m]));
    return {
      Vendors: catalog.vendors
        .filter((v) => ids.has(v.id))
        .map((v) => ({
          id: v.id, type: 'vendor', target: v, href: `/vendors/${v.id}`, name: v.name,
          line1: v.marketName, line2: `${ratingText(v)} · Pre-order`,
        })),
      Markets: catalog.markets
        .filter((m) => ids.has(m.id))
        .map((m) => {
          const d = location ? distanceKm(location, m) : null;
          return {
            id: m.id, type: 'market', target: m, href: `/markets/${m.id}`, name: m.name,
            line1: [d != null ? formatKm(d) : m.city, marketDays(m)].filter(Boolean).join(' · '),
            line2: m.season,
          };
        }),
      Items: catalog.products
        .filter((p) => ids.has(p.id) && marketsById)
        .map((p) => ({
          id: p.id, type: 'product', target: p, href: `/vendors/${p.vendorId}`, name: p.name,
          line1: p.vendorName, line2: priceText(p), product: true,
        })),
    };
  }, [catalog, favourites, location]);

  if (!authLoading && !isAuthenticated) {
    return (
      <Page className="gap-6">
        <PageTitle title="Favourites" subtitle="Sign in to save vendors, markets and items you like." />
        <Link to="/login" state={{ from: { pathname: '/favourites' } }} className="bk-btn-primary self-start no-underline">Sign in</Link>
      </Page>
    );
  }

  return (
    <Page className="gap-7">
      <PageTitle title="Favourites" subtitle="Everything you've hearted, in one place." />

      {SECTIONS.map((section) => (
        <section key={section} className="flex flex-col gap-3">
          <h2 className="h-section m-0">{section}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(340px,100%),1fr))] gap-3">
            {saved[section].map((v) => (
              <article key={v.id} className="flex gap-4 items-start p-5 bk-card">
                {v.product && <ProductThumb product={v.target} size={72} />}
                <span className="flex flex-col gap-0.5 min-w-0 flex-1">
                  <Link to={v.href} className="font-display text-[20px] leading-snug text-ink no-underline hover:underline">{v.name}</Link>
                  <span className="text-sm text-muted">{v.line1}</span>
                  <span className="text-sm">{v.line2}</span>
                </span>
                <button
                  type="button"
                  onClick={() => toggleFav(v.target, v.type)}
                  aria-label={`Remove ${v.name} from favourites`}
                  className="w-11 h-11 rounded-lg text-brand flex items-center justify-center cursor-pointer hover:bg-track"
                >
                  <HeartIcon filled size={20} />
                </button>
              </article>
            ))}
          </div>
          {!loading && saved[section].length === 0 && <p className="m-0 text-sm text-muted">No saved {section.toLowerCase()} yet.</p>}
        </section>
      ))}

      <p className="m-0 flex items-center gap-2 text-sm text-muted">
        <HeartIcon size={16} />
        Tap the heart on any vendor, market or product to save it here.
      </p>
    </Page>
  );
}
