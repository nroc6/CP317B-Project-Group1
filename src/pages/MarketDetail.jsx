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

const PANEL_SPACE = 444; // info panel floating over the map: 24px gap + 420px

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
  const hours = (market.hoursTable || []).filter((r) => r.hours && !/closed/i.test(r.hours));
  const directionsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(market.address || market.name)}`;

  return (
    <>
      <section className="relative">
        <div className="relative h-56 lg:absolute lg:inset-0 lg:h-auto">
          <OntarioMap markets={mapMarkets} selectedMarketId={market.id} padLeft={window.innerWidth >= 1024 ? PANEL_SPACE : 0} />
        </div>
        <div className="px-4 pt-6 lg:p-6 lg:min-h-[420px] flex pointer-events-none">
          <div className="pointer-events-auto relative z-[600] w-full lg:w-[420px] box-border lg:p-6 rounded-[14px] bg-paper flex flex-col gap-4">
            <BackLink to="/">Back to map</BackLink>
            <div className="flex flex-col gap-1.5">
              <h1 className="m-0 font-display text-[34px] leading-[1.12]">{market.name}</h1>
              <p className="m-0 text-sm text-muted">{[dist != null ? `${formatKm(dist)} away` : null, market.address || market.city].filter(Boolean).join(' · ')}</p>
            </div>
            <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-5 gap-y-1 text-sm">
              {hours.map((r) => (
                <React.Fragment key={r.day}>
                  <dt className="text-muted">{r.day}</dt>
                  <dd className="m-0 font-semibold tabular">{shortHours(r.hours)}</dd>
                </React.Fragment>
              ))}
              <dt className="text-muted">Season</dt>
              <dd className="m-0 font-semibold">{market.season || '—'}</dd>
            </dl>
            <div className="flex flex-wrap items-center gap-2 mt-auto">
              <a href={directionsUrl} target="_blank" rel="noreferrer" className="bk-btn-primary flex-1 no-underline">Directions</a>
              <FavouriteButton active={isFavourite(market.id)} onClick={() => toggleFav(market, 'market')} />
            </div>
          </div>
        </div>
      </section>

      <Page className="gap-6">
      {market.description && <p className="m-0 max-w-[70ch] text-muted">{market.description}</p>}
      {market.announcement?.text && <p className="m-0 px-3 py-2.5 rounded-lg bg-soft text-sm">{market.announcement.text}</p>}

      <section className="flex flex-col gap-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="m-0 font-display font-bold text-[30px]">
            Vendors <span className="text-faint font-medium">{visibleVendors.length}</span>
          </h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 h-11 w-[280px] max-w-full px-3.5 box-border rounded-lg bg-soft focus-within:ring-2 focus-within:ring-brand">
              <SearchIcon color="var(--color-muted)" />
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

        <ul className="list-none m-0 p-0 grid grid-cols-[repeat(auto-fit,minmax(min(440px,100%),1fr))] gap-3">
          {visibleVendors.map((v) => {
            const matched = q ? (v.products || []).filter((p) => p.name.toLowerCase().includes(q)).map((p) => p.name) : [];
            const onSale = (v.products || []).filter((p) => p.isAvailable).map((p) => p.name);
            return (
              <li key={v.id} className="flex">
                <Link to={`/vendors/${v.id}`} className="bk-card w-full min-h-[168px] box-border p-6 flex flex-col gap-2 text-ink no-underline">
                  <span className="font-display text-[22px] leading-tight">{v.name}</span>
                  <span className="text-sm text-muted">{v.shortDescription || v.category}</span>
                  <span className="text-[15px]">
                    {matched.length ? `Sells ${matched.join(', ')}` : onSale.slice(0, 3).join(', ') || 'Nothing listed this week'}
                    {!matched.length && onSale.length > 3 && <span className="text-muted"> and {onSale.length - 3} more</span>}
                  </span>
                  <span className="mt-auto flex justify-between gap-3 text-sm">
                    <span className="tabular">{ratingText(v)}</span>
                    <span className="font-semibold">See stall</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {visibleVendors.length === 0 && (
          <p className="m-0 py-8 text-center text-muted rounded-xl bg-soft">
            {vendors.length === 0 ? 'No vendors at this market yet.' : 'No vendors match your search.'}
          </p>
        )}
      </section>
      </Page>
    </>
  );
}
