/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

const navItem = 'flex items-center justify-between gap-2 h-11 px-3 rounded-[10px] no-underline text-left cursor-pointer w-full max-md:w-auto max-md:shrink-0 whitespace-nowrap transition-colors';

// Dark-sidebar layout shared by the vendor dashboard and the staff admin panel.
// `nav` items: { id, label, badge? }; `active` is the selected id; `onNav(id)` switches sections.
export default function WorkspaceShell({ tag, tagClass = 'text-side-muted', identity, nav, active, onNav, children }) {
  const { logout } = useAuth();
  const navigate = useNavigate();

  return (
    <div className="min-h-screen flex flex-wrap bg-paper text-ink">
      <aside className="bk-dark flex-[1_1_240px] max-w-[260px] max-md:max-w-none max-md:basis-full max-md:min-w-0 box-border px-4 py-6 max-md:py-4 bg-side text-[#F4F3EE] flex flex-col gap-7 max-md:gap-3">
        <div className="flex flex-col gap-3.5 px-2">
          <Link to="/" className="flex items-baseline gap-2 no-underline text-white">
            <span className="font-display font-extrabold text-[26px] tracking-[-0.04em] leading-none">basket</span>
            <span className={`text-xs font-semibold tracking-[0.06em] uppercase ${tagClass}`}>{tag}</span>
          </Link>
          {identity}
        </div>

        <nav aria-label={tag} className="flex flex-col max-md:flex-row max-md:overflow-x-auto gap-0.5 max-md:gap-1">
          {nav.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-current={active === item.id ? 'page' : undefined}
              onClick={() => onNav(item.id)}
              className={`${navItem} ${active === item.id ? 'bg-side-active text-white font-semibold' : 'text-side-text hover:bg-side-active/60'}`}
            >
              {item.label}
              {item.badge != null && item.badge !== 0 && (
                <span className="min-w-[22px] h-[22px] px-1.5 rounded-full bg-staff text-ink text-xs flex items-center justify-center">{item.badge}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="mt-auto flex flex-col max-md:flex-row gap-0.5 pt-4 max-md:pt-2 border-t border-side-active">
          <Link to="/" className={`${navItem} text-side-text hover:bg-side-active/60`}>Back to shopping</Link>
          <button
            type="button"
            onClick={async () => {
              navigate('/');
              await logout();
            }}
            className={`${navItem} text-side-text hover:bg-side-active/60`}
          >
            Sign out
          </button>
        </div>
      </aside>

      <main className="flex-[999_1_560px] min-w-0 box-border px-10 max-md:px-5 pt-9 max-md:pt-6 pb-14 flex flex-col gap-10 max-w-[1180px]">{children}</main>
    </div>
  );
}
