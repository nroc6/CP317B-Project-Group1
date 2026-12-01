/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';

// Catches a crash inside one page and shows a friendly screen instead of turning the whole site white.
// The header and footer stay usable; changing page (resetKey) clears the error.
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('Page crashed:', error, info?.componentStack);
  }

  componentDidUpdate(prevProps) {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="max-w-[560px] mx-auto px-7 pt-24 pb-16 flex flex-col items-center gap-3 text-center">
        <h1 className="m-0 font-display font-bold text-3xl">Something went wrong</h1>
        <p className="m-0 text-muted">This page hit a problem. Reloading usually fixes it. Your cart is saved.</p>
        <div className="flex flex-wrap justify-center gap-2 pt-3">
          <button type="button" onClick={() => window.location.reload()} className="bk-btn-primary">Reload page</button>
          <a href="/" className="bk-btn-secondary no-underline">Back to markets</a>
        </div>
      </div>
    );
  }
}
