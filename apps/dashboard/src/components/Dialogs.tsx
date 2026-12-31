'use client';

// In-app replacements for window.confirm() and window.alert(): a side panel and a toast.

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { AlertTriangle, AlertCircle, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export interface ConfirmOptions {
  message: string;
  title?: string;
  confirmLabel?: string;
  /** Red confirm button, for actions that remove data or access. */
  danger?: boolean;
}

interface DialogsApi {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  notifyError: (message: string) => void;
}

const DialogsContext = createContext<DialogsApi>({
  confirm: async () => false,
  notifyError: () => { },
});

export function useDialogs() {
  return useContext(DialogsContext);
}

export function DialogsProvider({ children }: { children: React.ReactNode }) {
  const { t } = useLanguage();
  const pathname = usePathname();
  const [pending, setPending] = useState<ConfirmOptions | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const resolver = useRef<((ok: boolean) => void) | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const settle = useCallback((ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setPending(null);
  }, []);

  const confirm = useCallback((options: ConfirmOptions) => {
    resolver.current?.(false);
    setPending(options);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const notifyError = useCallback((message: string) => setToast(message), []);

  // Leaving the page cancels an unanswered question.
  useEffect(() => {
    settle(false);
  }, [pathname, settle]);

  useEffect(() => {
    if (!pending) return;
    const previous = document.activeElement as HTMLElement | null;
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') settle(false);
      if (e.key !== 'Tab') return;
      // Keep keyboard focus inside the panel.
      const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>('button') ?? []);
      if (items.length === 0) return;
      const index = items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(index + (e.shiftKey ? -1 : 1) + items.length) % items.length].focus();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      previous?.focus();
    };
  }, [pending, settle]);

  return (
    <DialogsContext.Provider value={{ confirm, notifyError }}>
      {children}

      {pending && (
        <div className="ask-backdrop" onClick={() => settle(false)}>
          <div ref={panelRef} className="ask-panel" role="alertdialog" aria-modal="true" aria-labelledby="ask-title" aria-describedby="ask-message" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3 id="ask-title" className="ask-title">{pending.title ?? t('common.confirm')}</h3>
              <button type="button" className="ask-close" onClick={() => settle(false)} aria-label={t('common.close')}>
                <X size={18} />
              </button>
            </div>
            <div className="ask-body">
              <span className={`ask-icon${pending.danger ? ' is-danger' : ''}`} aria-hidden="true">
                <AlertTriangle size={22} />
              </span>
              <p id="ask-message">{pending.message}</p>
            </div>
            <div className="modal-footer">
              <button ref={cancelRef} type="button" className="btn-secondary" onClick={() => settle(false)}>
                {t('common.cancel')}
              </button>
              <button type="button" className={pending.danger ? 'btn-danger' : 'btn-primary'} onClick={() => settle(true)}>
                {pending.confirmLabel ?? t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div className="app-toast" role="alert">
          <AlertCircle size={18} />
          <span>{toast}</span>
          <button type="button" onClick={() => setToast(null)} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>
      )}
    </DialogsContext.Provider>
  );
}
