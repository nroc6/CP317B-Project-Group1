/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

const ConfirmContext = createContext(null);

// One on-page "Are you sure?" dialog for the whole app, used instead of the browser's confirm() pop-up.
// Usage: const confirm = useConfirm(); if (!(await confirm({ title, body, confirmLabel, danger }))) return;
export function ConfirmProvider({ children }) {
  const [request, setRequest] = useState(null); // { title, body, confirmLabel, cancelLabel, danger, resolve }
  const confirmBtn = useRef(null);

  const opener = useRef(null);
  const confirm = useCallback(
    (options) =>
      new Promise((resolve) => {
        opener.current = document.activeElement; // focus goes back here when the dialog closes
        setRequest({ confirmLabel: 'Confirm', cancelLabel: 'Cancel', danger: false, ...options, resolve });
      }),
    []
  );

  const close = useCallback(
    (answer) => {
      request?.resolve(answer);
      setRequest(null);
      const el = opener.current;
      if (el && typeof el.focus === 'function' && document.contains(el)) setTimeout(() => el.focus(), 0);
    },
    [request]
  );

  useEffect(() => {
    if (!request) return;
    confirmBtn.current?.focus();
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close(false);
      }
      // Keep Tab inside the dialog (it only has two buttons).
      if (e.key === 'Tab') {
        const buttons = [...document.querySelectorAll('[role=alertdialog] .relative button')];
        if (buttons.length) {
          e.preventDefault();
          const i = buttons.indexOf(document.activeElement);
          buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [request, close]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {request && (
        <div className="fixed inset-0 z-[1500] flex items-center justify-center p-4" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
          <button type="button" aria-label="Cancel" onClick={() => close(false)} className="absolute inset-0 bg-ink/40 cursor-default" />
          <div className="relative w-full max-w-[420px] bg-white rounded-2xl border border-line shadow-[0_16px_48px_rgba(28,27,23,.22)] p-6 flex flex-col gap-3">
            <h2 id="confirm-title" className="m-0 font-display font-bold text-[22px] tracking-[-0.02em]">{request.title}</h2>
            {request.body && <p id="confirm-body" className="m-0 text-[15px] text-ink-2">{request.body}</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-3">
              <button type="button" onClick={() => close(false)} className="bk-btn-secondary">{request.cancelLabel}</button>
              <button
                ref={confirmBtn}
                type="button"
                onClick={() => close(true)}
                className={request.danger ? 'bk-btn text-white bg-danger border border-danger hover:opacity-90 px-[18px]' : 'bk-btn-primary'}
              >
                {request.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error('useConfirm must be used within a ConfirmProvider');
  return ctx;
}
