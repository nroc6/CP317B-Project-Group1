/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';

// Slim footer with the vendor and staff entry points from the site flow.
export default function Footer() {
  const { isSupabaseConfigured } = useAuth();

  return (
    <footer className="bk-dark bg-brand-dark">
      <div className="max-w-[1200px] mx-auto px-7 py-6 flex flex-col sm:flex-row gap-3 sm:items-center justify-between text-sm text-side-text">
        <p className="m-0">
          <span className="font-display font-extrabold text-lg tracking-[-0.04em] text-white mr-2">basket</span>
          Pre-order from Ontario farmers' markets. Pay at pickup.
        </p>
        <div className="flex items-center gap-6">
          <Link to="/dashboard" className="hover:text-white">Vendor dashboard</Link>
          <Link to="/login" className="hover:text-white">Staff sign in</Link>
          {!isSupabaseConfigured && <span className="text-staff">Supabase not configured</span>}
        </div>
      </div>
    </footer>
  );
}
