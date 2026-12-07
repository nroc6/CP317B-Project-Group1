/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import OntarioMap from './OntarioMap.jsx';

const NO_MARKETS = [];

// Sign in, sign up and password pages: a panel floating over a plain map.
export default function AuthPage({ children, width = 'max-w-[440px]' }) {
  return (
    <div className="relative min-h-[calc(100vh-76px)] flex items-center justify-center px-4 py-14">
      <div className="absolute inset-0" inert aria-hidden="true">
        <OntarioMap markets={NO_MARKETS} controls={false} />
      </div>
      <div className={`relative z-20 w-full ${width} box-border p-9 max-sm:p-6 rounded-[14px] bg-paper flex flex-col gap-6`}>{children}</div>
    </div>
  );
}
