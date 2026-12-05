/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link } from 'react-router-dom';
import { fetchMarketById } from '../data.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useFavouriteToggle } from '../hooks/useFavouriteToggle.js';
import { distanceKm, formatKm, useUserLocation } from '../lib/geo.js';
import OntarioMap from '../components/OntarioMap.jsx';
import { BackLink, FavouriteButton, Page, PageLoading, PageMessage, SearchIcon, ratingText } from '../components/ui.jsx';

// "7:00 AM – 3:30 PM" -> "7:00 – 3:30"
const shortHours = (h) => String(h || '').replace(/\s*(AM|PM)/gi, '').replace(/\s*[–-]\s*/, ' – ');

// /markets/:id — market header with hours and mini map, then the searchable vendor grid.
export default function MarketDetail() {
  const { id } = useParams();
  const { isFavourite } = useAuth();
  const toggleFav = useFavouriteToggle();
  const { location } = useUserLocation();

  const [market, setMarket] = useState(null);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    fetchMarketById(id)
      .then((res) => {
        if (!active) return;
        if (!res) setErrorMsg('Market not found.');
        else {
          setMarket(res.market);
          setVendors(res.vendors);
        }
      })
      .catch((err) => active && setErrorMsg(err.message || 'Failed to load market.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [id]);

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(vendors.map((v) => v.category).filter(Boolean)))],
    [vendors]
  );

  // Search matches the vendor and everything it sells ("honey" finds the apiary).
  const q = query.trim().toLowerCase();
  const visibleVendors = useMemo(
    () =>
      vendors.filter((v) => {
        if (category !== 'All' && v.category !== category) return false;
        if (!q) return true;
        return [v.name, v.category, v.shortDescription, ...(v.products || []).map((p) => p.name)].some((f) =>
          (f || '').toLowerCase().includes(q)
        );
      }),
    [vendors, q, category]
  );

  const mapMarkets = useMemo(() => (market ? [{ ...market, n: 1 }] : []), [market]);

  if (loading) return <PageLoading />;
  if (errorMsg || !market) return <PageMessage title={errorMsg || 'Market not found'} />;

  const dist = location ? distanceKm(location, market) : null;
  const eyebrow = [dist != null ? `${formatKm(dist)} away` : null, market.city].filter(Boolean).join(' · ');
  const hours = (market.hoursTable || []).filter((r) => r.hours && !/closed/i.test(r.hours));
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(market.address || market.name)}`;

  return (
    <Page className="gap-9 pt-7">
      <BackLink to="/">Back to map</BackLink>

      <section className="grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] gap-10 items-start">
        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-2">
            {eyebrow && <p className="m-0 bk-eyebrow">{eyebrow}</p>}
            <h1 className="m-0 font-display font-extrabold text-[52px] tracking-[-0.04em] leading-none">{market.name}</h1>
            {market.address && <p className="m-0 text-base text-ink-3">{market.address}</p>}
          </div>

          <dl className="m-0 grid border-t border-brand border-b border-b-line" style={{ gridTemplateColumns: `repeat(${hours.length + 1}, minmax(0, 1fr))` }}>
            {hours.map((r, i) => (
              <div key={r.day} className={`py-3.5 flex flex-col gap-0.5 ${i === 0 ? 'pr-4' : 'px-4 border-l border-line'}`}>
                <dt className="text-[13px] text-muted">{r.day}</dt>
                <dd className="m-0 font-semibold tabular">{shortHours(r.hours)}</dd>
              </div>
            ))}
            <div className={`py-3.5 flex flex-col gap-0.5 ${hours.length ? 'px-4 border-l border-line' : 'pr-4'}`}>
              <dt className="text-[13px] text-muted">Season</dt>
              <dd className="m-0 font-semibold">{market.season || '—'}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <FavouriteButton active={isFavourite(market.id)} onClick={() => toggleFav(market, 'market')} />
            <a href={directionsUrl} target="_blank" rel="noreferrer" className="bk-btn-secondary px-[18px] no-underline">Directions</a>
          </div>
          {market.description && <p className="m-0 text-[13px] text-muted">{market.description}</p>}
          {market.announcement?.text && (
            <p className="m-0 px-3 py-2.5 rounded-lg bg-soft text-sm">{market.announcement.text}</p>
          )}
        </div>

        <div className="relative h-[300px] rounded-2xl overflow-hidden">
          <OntarioMap markets={mapMarkets} selectedMarketId={market.id} />
        </div>
      </section>

      <section className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="m-0 font-display font-bold text-[30px] tracking-[-0.03em]">
            Vendors <span className="text-faint font-medium">{visibleVendors.length}</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 h-11 w-[280px] max-w-full px-3.5 box-border border border-line-2 rounded-[10px] bg-white">
              <SearchIcon color="#5E5D57" />
              <label htmlFor="market-search" className="sr-only">Search in this market</label>
              <input
                id="market-search"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search in this market"
                className="flex-1 min-w-0 border-0 outline-none bg-transparent text-sm placeholder:text-faint"
              />
            </div>
            <div role="group" aria-label="Category" className="flex flex-wrap gap-2">
              {categories.map((c) => (
                <button key={c} type="button" className="bk-chip h-11 px-4" data-on={String(category === c)} aria-pressed={category === c} onClick={() => setCategory(c)}>
                  {c}
                </button>
              ))}
            </div>
          </div>
        </div>

        <ul className="list-none m-0 p-0 border-t border-brand">
          {visibleVendors.map((v) => {
            const matched = q ? (v.products || []).filter((p) => p.name.toLowerCase().includes(q)).map((p) => p.name) : [];
            const onSale = (v.products || []).filter((p) => p.isAvailable).map((p) => p.name);
            return (
              <li key={v.id} className="border-b border-line">
                <Link to={`/vendors/${v.id}`} className="flex flex-wrap items-start gap-x-8 gap-y-2 py-5 text-ink no-underline transition-colors hover:bg-soft">
                  <span className="flex flex-col gap-1 flex-[1_1_260px] min-w-0">
                    <span className="font-display font-bold text-[22px] tracking-[-0.02em] leading-tight">{v.name}</span>
                    <span className="text-sm text-muted">{v.shortDescription || v.category}</span>
                  </span>
                  <span className="flex flex-col gap-1 flex-[1_1_320px] min-w-0">
                    <span className="text-[17px] leading-snug">
                      {matched.length ? `Sells ${matched.join(', ')}` : onSale.slice(0, 4).join(', ') || 'Nothing listed this week'}
                      {!matched.length && onSale.length > 4 && <span className="text-muted"> and {onSale.length - 4} more</span>}
                    </span>
                    <span className="text-sm text-muted tabular">{ratingText(v)}</span>
                  </span>
                  <span className="self-center text-sm font-semibold text-brand">See stall</span>
                </Link>
              </li>
            );
          })}
        </ul>
        {visibleVendors.length === 0 && (
          <p className="m-0 py-8 text-center text-muted border border-dashed border-line-2 rounded-[14px]">
            {vendors.length === 0 ? 'No vendors at this market yet.' : 'No vendors match your search.'}
          </p>
        )}
      </section>
    </Page>
  );
}
