/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { SearchIcon } from './ui.jsx';
import { Heart, MapPin, ShoppingBag } from 'lucide-react';

// Global header: "basket" wordmark, product search, Markets / Favourites / Cart nav and account button.
export default function Header() {
  const { isAuthenticated, cartItemCount, user, isVendor, isAdmin, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchTerm, setSearchTerm] = useState('');
  // Shorter hint on phones so it isn't cut off mid-word.
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 640px)');
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep the box showing the current query on /search.
  useEffect(() => {
    if (location.pathname === '/search') {
      setSearchTerm(new URLSearchParams(location.search).get('q') || '');
    }
  }, [location.pathname, location.search]);

  const handleSearch = (e) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const navClass = ({ isActive }) =>
    `flex items-center gap-1.5 py-1 border-b-2 no-underline transition-colors ${
      isActive ? 'text-white font-semibold border-leaf' : 'text-side-text border-transparent hover:text-white hover:border-white/40'
    }`;

  const marketsActive = location.pathname === '/' || location.pathname.startsWith('/markets') || location.pathname.startsWith('/vendors');

  const searchForm = (
    <form
      onSubmit={handleSearch}
      role="search"
      className={`${narrow ? 'w-full h-11' : 'flex-[1_1_420px] max-w-[720px] h-12'} flex items-center gap-2.5 pl-4 pr-1.5 border-[1.5px] border-transparent rounded-xl bg-white text-ink box-border shadow-soft transition-shadow focus-within:border-leaf focus-within:ring-4 focus-within:ring-leaf/30`}
    >
      <SearchIcon size={18} color="var(--color-brand)" />
      <label htmlFor="global-search" className="sr-only">Search products, vendors or markets</label>
      <input
        id="global-search"
        type="search"
        value={searchTerm}
        onChange={(e) => setSearchTerm(e.target.value)}
        placeholder={narrow ? 'Tomatoes, honey, St. Jacobs…' : 'Search tomatoes, honey, St. Jacobs…'}
        className="flex-1 min-w-0 border-0 outline-none bg-transparent text-[15px] placeholder:text-faint"
      />
      <button type="submit" className={`${narrow ? 'h-8' : 'h-9'} px-3 rounded-lg bg-brand text-white text-sm font-medium cursor-pointer transition-colors hover:bg-brand-dark`}>
        Search
      </button>
    </form>
  );

  const account = isAuthenticated ? (
    <AccountMenu user={user} isVendor={isVendor} isAdmin={isAdmin} logout={logout} />
  ) : (
    <Link
      to="/login"
      aria-label="Sign in"
      className="w-11 h-11 rounded-full border border-line-2 bg-white text-brand-dark flex items-center justify-center transition-colors hover:bg-brand-soft"
    >
      <PersonIcon />
    </Link>
  );

  const cartBadge = cartItemCount > 0 && (
    <span key={cartItemCount} className="min-w-5 h-5 px-1.5 rounded-full bg-leaf text-brand-dark text-xs font-bold flex items-center justify-center animate-bump">
      {cartItemCount}
    </span>
  );

  // Phones: logo + icon buttons on one row, search underneath (about 110px instead of 150px).
  if (narrow) {
    const iconClass = ({ isActive }) =>
      `relative w-11 h-11 rounded-full flex items-center justify-center no-underline ${isActive ? 'bg-white/15 text-white' : 'text-side-text hover:text-white'}`;
    return (
      <header className="bk-dark sticky top-0 z-[1100] bg-brand-dark border-b border-brand-dark shadow-lift">
        <div className="flex flex-col gap-2 px-4 pt-2 pb-3">
          <div className="flex items-center gap-1">
            <Link to="/" className="font-display font-extrabold text-[26px] tracking-[-0.04em] leading-none text-white no-underline mr-auto" aria-label="Basket home">
              basket
            </Link>
            <nav aria-label="Main" className="flex items-center gap-0.5">
              <NavLink to="/" aria-label="Markets" className={() => iconClass({ isActive: marketsActive })}>
                <MapPin size={20} strokeWidth={1.8} aria-hidden="true" />
              </NavLink>
              <NavLink to="/favourites" aria-label="Favourites" className={iconClass}>
                <Heart size={20} strokeWidth={1.8} aria-hidden="true" />
              </NavLink>
              <NavLink to="/cart" aria-label={`Cart and orders${cartItemCount ? `, ${cartItemCount} in cart` : ''}`} className={iconClass}>
                <ShoppingBag size={20} strokeWidth={1.8} aria-hidden="true" />
                {cartItemCount > 0 && <span className="absolute -top-0.5 -right-0.5">{cartBadge}</span>}
              </NavLink>
            </nav>
            <span className="ml-1">{account}</span>
          </div>
          {searchForm}
        </div>
      </header>
    );
  }

  return (
    <header className="bk-dark sticky top-0 z-[1100] bg-brand-dark border-b border-brand-dark shadow-lift">
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-7 py-3.5">
        <Link to="/" className="font-display font-extrabold text-[28px] tracking-[-0.04em] leading-none text-white no-underline" aria-label="Basket home">
          basket
        </Link>

        {searchForm}

        <nav aria-label="Main" className="flex items-center gap-6 ml-auto">
          <NavLink to="/" className={() => navClass({ isActive: marketsActive })}>Markets</NavLink>
          <NavLink to="/favourites" className={navClass}>Favourites</NavLink>
          <NavLink to="/cart" className={navClass}>
            Cart &amp; orders
            {cartBadge}
          </NavLink>
          {account}
        </nav>
      </div>
    </header>
  );
}

function PersonIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <circle cx="12" cy="8.5" r="3.8" />
      <path d="M4.5 20c1.4-3.6 4.2-5.2 7.5-5.2s6.1 1.6 7.5 5.2" />
    </svg>
  );
}

// Account button dropdown: who's signed in, quick links, and Sign out.
// Closes on outside click, Escape, or picking an item.
function AccountMenu({ user, isVendor, isAdmin, logout }) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef(null);
  const buttonRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    // Capture phase + stopPropagation: Escape closes only this menu, not the map popup behind it too.
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  // Leave protected pages first so the signed-out redirect doesn't bounce to /login.
  const handleSignOut = async () => {
    setOpen(false);
    navigate('/');
    await logout();
  };

  const item = 'block w-full text-left px-4 py-2.5 text-[15px] text-ink no-underline hover:bg-soft cursor-pointer bg-transparent border-0';

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        ref={buttonRef}
        onClick={() => setOpen((o) => !o)}
        aria-label="Account menu"
        aria-haspopup="menu"
        aria-expanded={open}
        className={`w-11 h-11 rounded-full border bg-white text-brand-dark flex items-center justify-center cursor-pointer transition-colors hover:bg-brand-soft ${open ? 'border-leaf' : 'border-line-2'}`}
      >
        <PersonIcon />
      </button>
      {open && (
        <div role="menu" onClick={(e) => e.target.closest('a') && setOpen(false)} className="absolute right-0 top-[calc(100%+8px)] w-64 bg-white text-ink border border-line rounded-xl shadow-lift py-2 z-50 origin-top-right animate-pop">
          <div className="px-4 pt-1.5 pb-3 border-b border-line mb-1">
            <p className="m-0 font-semibold text-[15px] truncate">{[user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Your account'}</p>
            {user?.email && <p className="m-0 text-sm text-muted truncate">{user.email}</p>}
          </div>
          <Link role="menuitem" to="/account" className={item}>My account</Link>
          <Link role="menuitem" to="/cart" className={item}>My orders</Link>
          <Link role="menuitem" to="/favourites" className={item}>Favourites</Link>
          {isVendor && <Link role="menuitem" to="/dashboard" className={item}>Vendor dashboard</Link>}
          {isAdmin && <Link role="menuitem" to="/admin" className={item}>Admin panel</Link>}
          <div className="border-t border-line mt-1 pt-1">
            <button role="menuitem" type="button" onClick={handleSignOut} className={item}>Sign out</button>
          </div>
        </div>
      )}
    </div>
  );
}
