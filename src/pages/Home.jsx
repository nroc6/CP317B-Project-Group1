/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { fetchMarkets } from '../data.js';
import { isSupabaseConfigured } from '../lib/supabase.js';
import { distanceKm, formatKm, isOpenSaturday, marketDays, marketHoursLine, useUserLocation } from '../lib/geo.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useFavouriteToggle } from '../hooks/useFavouriteToggle.js';
import OntarioMap from '../components/OntarioMap.jsx';
import { HeartIcon } from '../components/ui.jsx';

const RADIUS_KM = 25;
const PANEL_SPACE = 380; // floating list: 24px gap + 356px panel

// Home: full-width map with the market list floating over its left side (stacked above it on phones).
export default function Home() {
  const { location } = useUserLocation();
  const { isFavourite } = useAuth();
  const toggleFav = useFavouriteToggle();

  const [markets, setMarkets] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [nearbyOnly, setNearbyOnly] = useState(true);
  const [saturdayOnly, setSaturdayOnly] = useState(false);
  const [yearRoundOnly, setYearRoundOnly] = useState(false);
  // undefined = not chosen yet (auto-pick closest); null = user closed the popup.
  const [selectedId, setSelectedId] = useState(undefined);
  const [hoveredId, setHoveredId] = useState(null); // list row under the cursor, lights up its pin
  const navigate = useNavigate();

  // On phones the map sits below the list, so selecting a row would show its card off-screen.
  // When stacked, a tap opens the market page instead.
  const listRef = useRef(null);
  const mapSectionRef = useRef(null);
  const [stacked, setStacked] = useState(false);
  useEffect(() => {
    const check = () => {
      const list = listRef.current;
      const map = mapSectionRef.current;
      if (list && map) setStacked(map.getBoundingClientRect().top >= list.getBoundingClientRect().bottom - 1);
    };
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  useEffect(() => {
    let active = true;
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }
    fetchMarkets()
      .then((rows) => active && setMarkets(rows))
      .catch((err) => active && setLoadError(err.message || 'Unable to load markets.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  const hasLocation = Boolean(location);

  // Filter, sort (by distance when we know where you are) and number the markets.
  const visible = useMemo(() => {
    const rows = markets
      .map((m) => ({
        ...m,
        distance: hasLocation ? distanceKm(location, m) : null,
        days: marketDays(m),
        hoursLine: marketHoursLine(m),
      }))
      .filter((m) => !(hasLocation && nearbyOnly) || m.distance <= RADIUS_KM)
      .filter((m) => !saturdayOnly || isOpenSaturday(m))
      .filter((m) => !yearRoundOnly || /year/i.test(m.season || ''));
    rows.sort((a, b) => (hasLocation ? a.distance - b.distance : a.name.localeCompare(b.name)));
    return rows.map((m, i) => ({ ...m, n: i + 1 }));
  }, [markets, location, hasLocation, nearbyOnly, saturdayOnly, yearRoundOnly]);

  // Pre-select the closest market once the list is ready (only when we know where the shopper is;
  // otherwise "first" would just be alphabetical, which looks random).
  useEffect(() => {
    if (selectedId === null) return;
    if (!hasLocation) {
      if (selectedId !== undefined && !visible.some((m) => m.id === selectedId)) setSelectedId(undefined);
      return;
    }
    if (visible.length > 0 && !visible.some((m) => m.id === selectedId)) setSelectedId(visible[0].id);
  }, [visible, selectedId, hasLocation]);

  const subtitle = loading
    ? 'Loading markets…'
    : `${visible.length} ${hasLocation && nearbyOnly ? `within ${RADIUS_KM} km` : visible.length === 1 ? 'market' : 'markets'} · ${
        hasLocation ? 'sorted by distance' : 'sorted by name'
      }`;

  const chips = [
    ...(hasLocation ? [{ label: `Within ${RADIUS_KM} km`, on: nearbyOnly, toggle: () => setNearbyOnly((v) => !v) }] : []),
    { label: 'Open Saturday', on: saturdayOnly, toggle: () => setSaturdayOnly((v) => !v) },
    { label: 'Year-round', on: yearRoundOnly, toggle: () => setYearRoundOnly((v) => !v) },
  ];

  const renderPopup = useCallback(
    (m) => {
      const fav = isFavourite(m.id);
      return (
        <div role="dialog" aria-label={m.name} className="w-[272px] box-border p-[18px] bg-white border border-line rounded-[10px] flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="font-display font-bold text-xl leading-tight">{m.name}</span>
            <span className="text-sm text-muted">
              {[m.distance != null ? `${formatKm(m.distance)} away` : m.city, m.season].filter(Boolean).join(' · ')}
            </span>
          </div>
          <span className="text-sm tabular">{m.hoursLine}</span>
          <div className="flex gap-2">
            <Link to={`/markets/${m.id}`} className="bk-btn-primary flex-1 no-underline">See vendors</Link>
            <button
              type="button"
              aria-label={fav ? 'Remove market from favourites' : 'Save market'}
              aria-pressed={fav}
              onClick={() => toggleFav(m, 'market')}
              className={"w-11 h-11 rounded-lg bg-soft text-brand flex items-center justify-center cursor-pointer hover:bg-track"}
            >
              <HeartIcon filled={fav} size={18} />
            </button>
          </div>
        </div>
      );
    },
    [isFavourite, toggleFav]
  );

  return (
    <div className="relative flex flex-col lg:block lg:h-[calc(100vh-76px)] lg:min-h-[560px]">
      <aside ref={listRef} className="w-full lg:w-[356px] lg:absolute lg:left-6 lg:top-6 lg:z-[600] lg:max-h-[calc(100%-48px)] lg:rounded-[14px] box-border px-4 pt-6 pb-4 flex flex-col gap-4 bg-paper animate-enter">
        <div className="flex flex-col gap-1 px-2">
          <h1 className="m-0 font-display text-[28px] leading-[1.1]">
            {hasLocation ? 'Markets near you' : 'Ontario markets'}
          </h1>
          <p className="m-0 text-sm text-muted">{subtitle}</p>
        </div>

        <div role="group" aria-label="Filters" className="flex flex-wrap gap-2 px-2">
          {chips.map((c) => (
            <button key={c.label} type="button" className="bk-chip" data-on={String(c.on)} aria-pressed={c.on} onClick={c.toggle}>
              {c.label}
            </button>
          ))}
        </div>

        {loadError && <p className="m-0 text-sm text-danger">{loadError}</p>}
        {!isSupabaseConfigured && (
          <p className="m-0 text-sm text-danger">Supabase isn't configured. Add your keys to .env to load markets.</p>
        )}

        <ol className="list-none m-0 p-0 flex flex-col gap-0.5 lg:min-h-0 lg:overflow-y-auto">
          {visible.map((m) => {
            const on = m.id === selectedId;
            return (
              <li key={m.id}>
                <button
                  type="button"
                  onClick={() => (stacked ? navigate(`/markets/${m.id}`) : setSelectedId(m.id))}
                  onDoubleClick={() => navigate(`/markets/${m.id}`)}
                  onMouseEnter={() => setHoveredId(m.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(m.id)}
                  onBlur={() => setHoveredId(null)}
                  aria-current={on}
                  className={`w-full grid grid-cols-[minmax(0,1fr)_auto] gap-3 items-start px-2 py-[7px] text-left cursor-pointer rounded-lg transition-colors ${on ? 'bg-soft' : 'bg-transparent hover:bg-hover'}`}
                >
                  <span className="flex flex-col min-w-0">
                    <span className="font-semibold text-[15px]">{m.name}</span>
                    <span className="text-sm text-muted">{[m.city, m.distance != null && formatKm(m.distance)].filter(Boolean).join(' · ')}</span>
                  </span>
                  <span className="text-sm pt-px whitespace-nowrap">
                    {m.days}
                    {stacked && <span aria-hidden="true" className="ml-2 text-muted">›</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {!loading && visible.length === 0 && isSupabaseConfigured && !loadError && (
          <p className="m-0 text-sm text-muted">No markets match these filters.</p>
        )}
      </aside>

      <section ref={mapSectionRef} aria-label="Map" className="h-[560px] lg:h-full min-w-0 relative">
        <OntarioMap
          markets={visible}
          selectedMarketId={selectedId}
          hoveredMarketId={hoveredId}
          onSelectMarket={setSelectedId}
          userLocation={location}
          renderPopup={renderPopup}
          padLeft={stacked ? 0 : PANEL_SPACE}
        />
      </section>
    </div>
  );
}
