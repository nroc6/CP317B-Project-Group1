/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { ConfirmProvider } from './context/ConfirmContext.jsx';
import ErrorBoundary from './components/ErrorBoundary.jsx';
import Header from './components/Header.jsx';
import Footer from './components/Footer.jsx';

// Pages
import Home from './pages/Home.jsx';
import MarketDetail from './pages/MarketDetail.jsx';
import VendorDetail from './pages/VendorDetail.jsx';
import VendorDashboard from './pages/VendorDashboard.jsx';
import Login from './pages/Login.jsx';
import Signup from './pages/Signup.jsx';
import Account from './pages/Account.jsx';
import Cart from './pages/Cart.jsx';
import SearchResults from './pages/SearchResults.jsx';
import Favourites from './pages/Favourites.jsx';
import AdminPanel from './pages/AdminPanel.jsx';
import ResetPassword from './pages/ResetPassword.jsx';

// Pages that bring their own full-screen layout (vendor dashboard and admin use a dark sidebar instead of the header).
const STANDALONE_PATHS = ['/dashboard', '/admin'];

function Layout() {
  const { pathname } = useLocation();
  const standalone = STANDALONE_PATHS.includes(pathname);

  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      {!standalone && <Header />}

      <main className="flex-1">
        <ErrorBoundary resetKey={pathname}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/markets/:id" element={<MarketDetail />} />
          <Route path="/vendors/:id" element={<VendorDetail />} />
          <Route path="/dashboard" element={<VendorDashboard />} />
          <Route path="/admin" element={<AdminPanel />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/account" element={<Account />} />
          <Route path="/cart" element={<Cart />} />
          <Route path="/search" element={<SearchResults />} />
          <Route path="/favourites" element={<Favourites />} />
          {/* Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </ErrorBoundary>
      </main>

      {!standalone && <Footer />}
    </div>
  );
}

// Root component: global providers and client-side routes.
export default function App() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AuthProvider>
          <Router>
            <Layout />
          </Router>
        </AuthProvider>
      </ConfirmProvider>
    </ToastProvider>
  );
}
