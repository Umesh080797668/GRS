'use client';

// Export approval: the side panel that asks for a reason or a rejection note, and the approver's inbox.

import React, { useEffect, useRef, useState } from 'react';
import { Check, X } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';

export function ExportTextPanel({
  title,
  label,
  hint,
  submitLabel,
  minLength,
  busy,
  danger,
  onSubmit,
  onClose,
}: {
  title: string;
  label: string;
  hint: string;
  submitLabel: string;
  minLength: number;
  busy: boolean;
  danger?: boolean;
  onSubmit: (text: string) => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    field.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ready = text.trim().length >= minLength && !busy;

  return (
    <div className="ask-backdrop no-print" onClick={onClose}>
      <form
        className="ask-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-panel-title"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) onSubmit(text.trim());
        }}
      >
        <div className="modal-header">
          <h3 id="export-panel-title" className="ask-title">{title}</h3>
          <button type="button" className="ask-close" onClick={onClose} aria-label={t('common.close')}>
            <X size={18} />
          </button>
        </div>
        <div className="ask-body" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <label htmlFor="export-panel-text">{label}</label>
          <textarea
            id="export-panel-text"
            ref={field}
            className="input-field"
            rows={5}
            maxLength={500}
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
          <p className="text-muted" style={{ fontSize: '12px' }}>{hint}</p>
        </div>
        <div className="modal-footer">
          <button type="button" className="btn-secondary" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className={danger ? 'btn-danger' : 'btn-primary'} disabled={!ready}>
            {submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}

export function ExportApprovals({
  items,
  busyId,
  formatTime,
  onApprove,
  onReject,
}: {
  items: any[];
  busyId: string | null;
  formatTime: (iso?: string | null) => string;
  onApprove: (item: any) => void;
  onReject: (item: any) => void;
}) {
  const { t } = useLanguage();

  if (items.length === 0) {
    return <p className="text-muted" style={{ fontSize: '13px' }}>{t('reports.approvals_empty')}</p>;
  }

  /** Every filter that changes what the file holds, so the approver sees all of it. */
  const scope = (item: any) => {
    const f = item.filters || {};
    return [
      item.areaLabel,
      f.gender,
      f.status,
      f.classification,
      f.dateFrom || f.dateTo ? `${f.dateFrom ?? '…'} – ${f.dateTo ?? '…'}` : null,
      f.includeDuplicates ? t('reports.include_duplicates') : null,
    ].filter(Boolean).join(' · ');
  };

  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead>
          <tr>
            <th align="left">{t('reports.col_requester')}</th>
            <th align="left">{t('reports.col_kind')}</th>
            <th align="left">{t('reports.col_scope')}</th>
            <th align="left">{t('reports.col_reason')}</th>
            <th align="left">{t('reports.col_created')}</th>
            <th align="right">{t('reports.col_decision')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr key={item.id}>
              <td>
                <strong>{item.requesterName}</strong>
                <div className="text-muted" style={{ fontSize: '12px' }}>{item.requesterCode}</div>
              </td>
              <td>
                {t(`reports.kind_${item.kind}`)}
                <div className="text-muted" style={{ fontSize: '12px' }}>
                  {String(item.format).toUpperCase()} · {String(item.lang).toUpperCase()}
                </div>
              </td>
              <td>{scope(item)}</td>
              <td style={{ maxWidth: '280px', whiteSpace: 'pre-wrap' }}>{item.reason || '—'}</td>
              <td style={{ fontSize: '12px' }}>{formatTime(item.createdAt)}</td>
              <td align="right">
                <div style={{ display: 'inline-flex', gap: '8px' }}>
                  <button type="button" className="btn-primary" disabled={busyId !== null} onClick={() => onApprove(item)}>
                    <Check size={14} />
                    {t('reports.approve')}
                  </button>
                  <button type="button" className="btn-danger" disabled={busyId !== null} onClick={() => onReject(item)}>
                    <X size={14} />
                    {t('reports.reject')}
                  </button>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
