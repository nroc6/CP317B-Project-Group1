/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { fetchSearchSuggestions, searchCatalog } from '../data.js';
import { isSupabaseConfigured } from '../lib/supabase.js';
import { distanceKm, formatKm, marketDays, useUserLocation } from '../lib/geo.js';
import { LetterAvatar, MarketBadge, Page, ProductThumb, ratingText } from '../components/ui.jsx';
import { isInStock, selling } from '../lib/selling.js';

const TABS = ['All', 'Products', 'Vendors', 'Markets'];

const priceAmount = (p) => {
  const n = Number(p.price);
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
};

// /search?q=... — products, vendors and markets matching the query, across every market.
export default function SearchResults() {
  const [params] = useSearchParams();
  const query = (params.get('q') || '').trim();
  const { location } = useUserLocation();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('All');
  const [sort, setSort] = useState('distance');
  const [suggestions, setSuggestions] = useState([]);

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured || !query) {
      setLoading(false);
      setData(null);
      return;
    }
    setLoading(true);
    setError('');
    setData(null); // don't show the previous search's results while this one loads
    setSuggestions([]);
    searchCatalog(query)
      .then((res) => active && setData(res))
      .catch((err) => active && setError(err.message || 'Search failed.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [query]);

  // Joins products to their vendor + market, then derives the vendor and market lists from them.
  // Real products to suggest when a search finds nothing.
  const noResults =
    Boolean(query) && !loading && !error && data && data.products.length === 0 && data.markets.length === 0 && Object.keys(data.vendorsById).length === 0;
  useEffect(() => {
    if (!noResults) return;
    let active = true;
    fetchSearchSuggestions(query).then((w) => active && setSuggestions(w)).catch(() => {});
    return () => {
      active = false;
    };
  }, [noResults, query]);

  const results = useMemo(() => {
    if (!data) return { products: [], vendors: [], markets: [] };
    const q = (data.term || query).toLowerCase(); // stem, so "tomatoes" also matches "Tomato"
    const has = (...fields) => fields.some((f) => (f || '').toLowerCase().includes(q));
    const dist = (market) => (location && market ? distanceKm(location, market) : null);

    const products = data.products
      .map((p) => {
        const vendor = data.vendorsById[p.vendorId];
        const market = vendor ? data.marketsById[vendor.marketId] : null;
        return vendor ? { ...p, vendor, market, distance: dist(market) } : null;
      })
      .filter(Boolean);

    const vendorIdsWithProduct = new Set(products.map((p) => p.vendorId));
    const vendors = Object.values(data.vendorsById)
      .filter((v) => vendorIdsWithProduct.has(v.id) || v.matched || has(v.name, v.category, v.shortDescription))
      .map((v) => ({ ...v, market: data.marketsById[v.marketId], distance: dist(data.marketsById[v.marketId]) }));

    const sellersByMarket = new Map();
    for (const v of vendors.filter((v) => vendorIdsWithProduct.has(v.id))) {
      sellersByMarket.set(v.marketId, (sellersByMarket.get(v.marketId) || 0) + 1);
    }
    const marketIds = new Set([...data.markets.map((m) => m.id), ...sellersByMarket.keys()]);
    const markets = [...marketIds]
      .map((id) => data.marketsById[id])
      .filter(Boolean)
      .map((m) => ({ ...m, sellers: sellersByMarket.get(m.id) || 0, distance: dist(m) }));

    const byDistance = (a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9) || a.name.localeCompare(b.name);
    const sorters = {
      distance: byDistance,
      price: (a, b) => (a.price ?? 0) - (b.price ?? 0),
      rating: (a, b) => (b.vendor?.rating ?? b.rating ?? 0) - (a.vendor?.rating ?? a.rating ?? 0),
    };
    products.sort(sorters[sort]);
    vendors.sort(sort === 'rating' ? sorters.rating : byDistance);
    markets.sort(byDistance);
    return { products, vendors, markets: markets.map((m, i) => ({ ...m, n: i + 1 })) };
  }, [data, query, location, sort]);

  const counts = {
    Products: results.products.length,
    Vendors: results.vendors.length,
    Markets: results.markets.length,
  };
  counts.All = counts.Products + counts.Vendors + counts.Markets;
  const show = (section) => tab === 'All' || tab === section;

  const subtitle = !query
    ? 'Type something in the search bar to look across every market.'
    : loading
      ? 'Searching…'
      : `${counts.All} result${counts.All === 1 ? '' : 's'} across every market${location && counts.All > 0 ? ' · nearest first' : ''}`;

  return (
    <Page className="gap-8">
      <div className="flex flex-col gap-1.5">
        <h1 className="h-page m-0 [overflow-wrap:anywhere] line-clamp-3">{query ? `“${query}”` : 'Search'}</h1>
        <p className="m-0 text-muted">{subtitle}</p>
        {error && <p className="m-0 text-danger">{error}</p>}
      </div>

      {query && (
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line">
          <div role="tablist" aria-label="Result type" className="flex gap-7">
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className="bk-tab">
                {t}
                <span className="text-[13px] text-muted font-medium">{counts[t]}</span>
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm text-muted pb-2">
            Sort
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="bk-select h-10">
              <option value="distance">Distance</option>
              <option value="price">Price: low to high</option>
              <option value="rating">Rating</option>
            </select>
          </label>
        </div>
      )}

      {show('Products') && results.products.length > 0 && (
        <section className="flex flex-col gap-1">
          <h2 className="h-section m-0 mb-2">Products</h2>
          <ul className="list-none m-0 p-0 border-t border-ink">
            {results.products.map((p) => (
              <li key={p.id} className="grid grid-cols-[56px_minmax(0,1fr)_auto_auto] gap-[18px] items-center py-4 border-b border-line">
                <ProductThumb product={p} size={56} radius={10} />
                <span className="flex flex-col gap-0.5 min-w-0">
                  <Link to={`/vendors/${p.vendorId}`} className="font-semibold text-base text-ink no-underline hover:underline">{p.name}</Link>
                  <span className="text-sm text-muted">
                    {[p.vendor.name, p.market?.name, p.distance != null ? formatKm(p.distance) : null].filter(Boolean).join(' · ')}
                  </span>
                  {!isInStock(p) && <span className="self-start mt-0.5 px-2 py-0.5 rounded-md bg-soft text-xs font-semibold text-muted">Sold out this week</span>}
                </span>
                <span className={`font-semibold text-[17px] tabular text-right ${isInStock(p) ? '' : 'text-muted'}`}>
                  {priceAmount(p)}
                  <span className="block text-xs font-normal text-muted">{selling(p).unit}</span>
                </span>
                <Link to={`/vendors/${p.vendorId}`} className="bk-btn-secondary no-underline">View</Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {show('Vendors') && results.vendors.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="h-section m-0">Vendors</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
            {results.vendors.map((v) => (
              <Link key={v.id} to={`/vendors/${v.id}`} className="flex items-center gap-4 p-4 bk-card text-ink no-underline hover:border-ink-3">
                <LetterAvatar name={v.name} colourKey={v.id} category={v.category} />
                <span className="flex flex-col gap-0.5 min-w-0">
                  <span className="font-semibold text-base">{v.name}</span>
                  <span className="text-sm text-muted">{[ratingText(v), v.market?.name].filter(Boolean).join(' · ')}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {show('Markets') && results.markets.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="h-section m-0">Markets</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
            {results.markets.map((m) => (
              <Link key={m.id} to={`/markets/${m.id}`} className="grid grid-cols-[32px_minmax(0,1fr)] gap-3.5 p-4 bk-card text-ink no-underline hover:border-ink-3">
                <MarketBadge n={m.n} />
                <span className="flex flex-col gap-0.5">
                  <span className="font-semibold text-base">{m.name}</span>
                  <span className="text-sm text-muted">{[m.distance != null ? formatKm(m.distance) : m.city, marketDays(m)].filter(Boolean).join(' · ')}</span>
                  {m.sellers > 0 && (
                    <span className="text-sm text-brand font-semibold">
                      {m.sellers} vendor{m.sellers === 1 ? '' : 's'} here match{m.sellers === 1 ? 'es' : ''} your search
                    </span>
                  )}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {query && !loading && counts.All === 0 && !error && (
        <div className="m-0 py-10 px-4 flex flex-col items-center gap-3 text-center text-muted border border-dashed border-line-2 rounded-[14px]">
          <p className="m-0 [overflow-wrap:anywhere]">Nothing matches “{query}” yet. Check the spelling, or try one word.</p>
          {data?.didYouMean && (
            <p className="m-0 text-ink">
              Did you mean{' '}
              <Link to={`/search?q=${encodeURIComponent(data.didYouMean)}`} className="font-semibold text-brand">{data.didYouMean}</Link>?
            </p>
          )}
          {suggestions.length > 0 && (
            <p className="m-0 flex flex-wrap justify-center items-center gap-2 text-sm">
              Popular right now:
              {suggestions.map((w) => (
                <Link key={w} to={`/search?q=${encodeURIComponent(w)}`} className="bk-chip no-underline">{w}</Link>
              ))}
            </p>
          )}
        </div>
      )}
    </Page>
  );
}
