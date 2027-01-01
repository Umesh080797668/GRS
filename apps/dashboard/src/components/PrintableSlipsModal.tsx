'use client';

import { useState } from 'react';
import {
  Printer,
  Download,
  X,
  ShieldAlert,
  Key,
  Copy,
  Check,
  Eye,
  EyeOff,
} from 'lucide-react';
import { buildCredentialsCsv, downloadFile, getColomboDateString } from '../lib/utils';
import { useLanguage } from '../context/LanguageContext';

export interface CredentialSlipItem {
  userCode: string;
  role: string;
  fullName?: string;
  initialPassword?: string;
}

interface PrintableSlipsModalProps {
  credentials: CredentialSlipItem[];
  onClose: () => void;
}

export default function PrintableSlipsModal({
  credentials,
  onClose,
}: PrintableSlipsModalProps) {
  const { t } = useLanguage();
  const [visiblePasswords, setVisiblePasswords] = useState<Record<number, boolean>>({});
  const [copiedField, setCopiedField] = useState<string | null>(null);

  const allRevealed =
    credentials.length > 0 &&
    credentials.every((_, i) => visiblePasswords[i]);

  const toggleAllPasswords = () => {
    if (allRevealed) {
      setVisiblePasswords({});
    } else {
      const next: Record<number, boolean> = {};
      credentials.forEach((_, i) => {
        next[i] = true;
      });
      setVisiblePasswords(next);
    }
  };

  const togglePasswordVisibility = (index: number) => {
    setVisiblePasswords((prev) => ({
      ...prev,
      [index]: !prev[index],
    }));
  };

  const handleCopy = (text: string, fieldId: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    // Do not leave a password on the clipboard. Reading it back needs permission in some
    // browsers; if that is refused, clear it anyway.
    window.setTimeout(async () => {
      try {
        const current = await navigator.clipboard.readText().catch(() => text);
        if (current === text) await navigator.clipboard.writeText('');
      } catch {
        // The page is no longer focused, so the browser blocks clipboard access.
      }
    }, 30000);
    setCopiedField(fieldId);
    setTimeout(() => {
      setCopiedField((prev) => (prev === fieldId ? null : prev));
    }, 2000);
  };

  const handleDownloadCsv = () => {
    const csvContent = buildCredentialsCsv(credentials);
    const dateStr = getColomboDateString();
    downloadFile(csvContent, `grs_credentials_${dateStr}.csv`);
  };

  // Names and codes are written into the print frame as HTML.
  const esc = (value: string) =>
    value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

  const handlePrint = () => {
    try {
      const printFrame = document.createElement('iframe');
      printFrame.setAttribute('aria-hidden', 'true');
      printFrame.style.position = 'fixed';
      printFrame.style.right = '0';
      printFrame.style.bottom = '0';
      printFrame.style.width = '0';
      printFrame.style.height = '0';
      printFrame.style.border = '0';
      printFrame.style.visibility = 'hidden';
      document.body.appendChild(printFrame);

      const doc = printFrame.contentWindow?.document;
      if (doc) {
        doc.open();
        doc.write(`
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8" />
              <title>${t('slips.title')}</title>
              <style>
                @page {
                  size: A4 portrait;
                  margin: 12mm 15mm;
                }
                * {
                  box-sizing: border-box;
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
                }
                body {
                  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
                  margin: 0;
                  padding: 0;
                  color: #0f172a;
                  background: #ffffff;
                }
                .slip {
                  border: 2px dashed #475569;
                  border-radius: 8px;
                  padding: 16px 20px;
                  margin-bottom: 20px;
                  page-break-inside: avoid;
                  break-inside: avoid;
                  background: #ffffff;
                }
                .slip-header {
                  border-bottom: 1px solid #cbd5e1;
                  padding-bottom: 8px;
                  margin-bottom: 12px;
                }
                .gov-title {
                  font-size: 13pt;
                  font-weight: 700;
                  color: #0f172a;
                }
                .gov-sub {
                  font-size: 9pt;
                  color: #64748b;
                  margin-top: 2px;
                }
                .slip-body {
                  display: flex;
                  justify-content: space-between;
                  align-items: flex-start;
                  gap: 16px;
                }
                .meta-col {
                  flex: 1;
                }
                .full-name {
                  font-size: 11pt;
                  color: #334155;
                  text-transform: uppercase;
                  font-weight: 700;
                }
                .code-row {
                  margin-top: 6px;
                  font-size: 12pt;
                  font-weight: 700;
                  color: #0f172a;
                }
                .code-val {
                  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                  color: #004d40;
                  font-size: 13.5pt;
                  letter-spacing: 0.05em;
                }
                .role-row {
                  margin-top: 4px;
                  font-size: 10pt;
                  color: #64748b;
                  text-transform: uppercase;
                }
                .pwd-box {
                  border: 1.5px solid #cbd5e1;
                  border-radius: 6px;
                  padding: 10px 16px;
                  text-align: right;
                  background: #f8fafc;
                  min-width: 190px;
                  flex-shrink: 0;
                }
                .pwd-title {
                  font-size: 8.5pt;
                  color: #64748b;
                  text-transform: uppercase;
                  font-weight: 700;
                  letter-spacing: 0.05em;
                }
                .pwd-val {
                  font-size: 14pt;
                  font-weight: 700;
                  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
                  color: #004d40;
                  margin-top: 4px;
                  letter-spacing: 0.05em;
                }
                .slip-footer {
                  border-top: 1px dashed #cbd5e1;
                  padding-top: 8px;
                  margin-top: 12px;
                  font-size: 8pt;
                  color: #64748b;
                  line-height: 1.35;
                }
              </style>
            </head>
            <body>
              ${credentials
            .map(
              (c) => `
                <div class="slip">
                  <div class="slip-header">
                    <div class="gov-title">${t('slips.gov_campaign')}</div>
                    <div class="gov-sub">${t('slips.official_slip')}</div>
                  </div>
                  <div class="slip-body">
                    <div class="meta-col">
                      <div class="full-name">${esc(c.fullName || t('slip.officer'))}</div>
                      <div class="code-row">${t('slips.user_code')} <span class="code-val">${esc(c.userCode || 'N/A')}</span></div>
                      <div class="role-row">${t('slips.role')} <strong>${t(`role.${c.role}`)}</strong></div>
                    </div>
                    <div class="pwd-box">
                      <div class="pwd-title">${t('slips.initial_password')}</div>
                      <div class="pwd-val">${esc(c.initialPassword || 'N/A')}</div>
                    </div>
                  </div>
                  <div class="slip-footer">
                    ${t('slips.security_notice')}
                  </div>
                </div>
              `,
            )
            .join('')}
            </body>
          </html>
        `);
        doc.close();
        setTimeout(() => {
          printFrame.contentWindow?.focus();
          printFrame.contentWindow?.print();
          setTimeout(() => {
            if (document.body.contains(printFrame)) {
              document.body.removeChild(printFrame);
            }
          }, 3000);
        }, 250);
      } else {
        window.print();
      }
    } catch {
      window.print();
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-content" style={{ maxWidth: '720px' }}>
        {/* Modal Header */}
        <div className="modal-header no-print">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div
              style={{
                width: '36px',
                height: '36px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--primary-subtle)',
                color: 'var(--primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Key size={18} />
            </div>
            <div>
              <h3 style={{ fontSize: '16px', fontWeight: 700, margin: 0, color: 'var(--slate-900)' }}>
                {t('users.print_credentials')}
              </h3>
              <p style={{ fontSize: '12px', color: 'var(--slate-500)', margin: '2px 0 0 0' }}>
                {credentials.length} {t('slip.generated')}
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {credentials.length > 0 && (
              <button
                type="button"
                onClick={toggleAllPasswords}
                className="btn-secondary"
                style={{ fontSize: '11px', padding: '5px 10px', height: 'auto', display: 'flex', alignItems: 'center', gap: '5px' }}
              >
                {allRevealed ? <EyeOff size={13} /> : <Eye size={13} />}
                <span>{allRevealed ? t('slip.hide_all') : t('slip.reveal_all')}</span>
              </button>
            )}

            <button
              onClick={onClose}
              aria-label={t('slip.close')}
              style={{
                background: 'transparent',
                border: 'none',
                cursor: 'pointer',
                color: 'var(--slate-400)',
                padding: '4px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 'var(--radius-xs)',
              }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Security Notice */}
        <div className="no-print" style={{ padding: '1rem 1.5rem 0.5rem 1.5rem' }}>
          <div
            style={{
              background: 'var(--warning-bg)',
              border: '1px solid var(--warning-border)',
              borderRadius: 'var(--radius-sm)',
              padding: '10px 14px',
              fontSize: '12.5px',
              color: 'var(--warning-text)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '8px',
              lineHeight: 1.45,
            }}
          >
            <ShieldAlert size={16} style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{t('users.credential_sheet_notice')}</span>
          </div>
        </div>

        {/* Slips List Container */}
        <div
          className="printable-slips-container"
          style={{ padding: '0.75rem 1.5rem 1.5rem 1.5rem', maxHeight: '52vh', overflowY: 'auto' }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {credentials.map((c, i) => (
              <div
                key={i}
                className="print-slip"
                style={{
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 'var(--radius-sm)',
                  padding: '14px 18px',
                  background: 'var(--slate-50)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '1rem',
                  pageBreakInside: 'avoid',
                }}
              >
                {/* Print-only official slip header */}
                <div
                  className="print-only-header"
                  style={{
                    display: 'none',
                    borderBottom: '1px solid #cbd5e1',
                    paddingBottom: '8px',
                    marginBottom: '10px',
                    width: '100%',
                  }}
                >
                  <div style={{ fontSize: '13pt', fontWeight: 'bold', color: '#0f172a' }}>
                    {t('slips.gov_campaign')}
                  </div>
                  <div style={{ fontSize: '9pt', color: '#64748b' }}>
                    {t('slips.official_slip')}
                  </div>
                </div>

                {/* Account Details */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: '11px', color: 'var(--slate-500)', textTransform: 'uppercase', fontWeight: 600 }}>
                    {c.fullName || t('slip.officer')}
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--slate-900)' }}>
                      {t('slips.user_code')}{' '}
                      <span style={{ fontFamily: 'monospace', color: 'var(--primary)', letterSpacing: '0.04em' }}>
                        {c.userCode || 'N/A'}
                      </span>
                    </div>

                    {c.userCode && (
                      <button
                        type="button"
                        onClick={() => handleCopy(c.userCode, `code-${i}`)}
                        title={t('slip.copy_code')}
                        className="no-print"
                        style={{
                          background: copiedField === `code-${i}` ? 'var(--success-bg)' : '#ffffff',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-xs)',
                          padding: '3px 8px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          fontSize: '11px',
                          color: copiedField === `code-${i}` ? 'var(--success)' : 'var(--slate-600)',
                          fontWeight: 600,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {copiedField === `code-${i}` ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedField === `code-${i}` ? t('slip.id_copied') : t('slip.copy_id')}</span>
                      </button>
                    )}
                  </div>

                  <div style={{ fontSize: '11.5px', color: 'var(--slate-500)', marginTop: '4px' }}>
                    {t('slips.role')}{' '}
                    <span style={{ textTransform: 'uppercase', fontWeight: 600, color: 'var(--slate-700)' }}>
                      {c.role}
                    </span>
                  </div>
                </div>

                {/* Password Box */}
                <div
                  style={{
                    background: '#ffffff',
                    border: '1px solid var(--border-subtle)',
                    padding: '8px 14px',
                    borderRadius: 'var(--radius-sm)',
                    textAlign: 'right',
                    flexShrink: 0,
                    minWidth: '185px',
                  }}
                >
                  <div style={{ fontSize: '10px', color: 'var(--slate-500)', textTransform: 'uppercase', fontWeight: 700 }}>
                    {t('slips.initial_password')}
                  </div>

                  <div style={{ marginTop: '2px' }}>
                    {/* Screen password display (masked or unmasked) */}
                    <span
                      className="screen-pwd"
                      style={{
                        fontSize: '14px',
                        fontWeight: 700,
                        color: c.initialPassword ? 'var(--primary)' : 'var(--slate-400)',
                        fontFamily: 'monospace',
                        letterSpacing: visiblePasswords[i] ? '0.04em' : '0.12em',
                      }}
                    >
                      {c.initialPassword
                        ? visiblePasswords[i]
                          ? c.initialPassword
                          : '••••••••'
                        : t('slip.not_set')}
                    </span>

                    {/* Print password display (always raw plaintext) */}
                    <span
                      className="print-pwd-raw"
                      style={{
                        display: 'none',
                        fontSize: '13pt',
                        fontWeight: 'bold',
                        color: '#004d40',
                        fontFamily: 'monospace',
                      }}
                    >
                      {c.initialPassword || 'N/A'}
                    </span>
                  </div>

                  {/* Password Action Buttons (Reveal / Hide & Copy Password) */}
                  <div
                    className="no-print"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'flex-end',
                      gap: '6px',
                      marginTop: '6px',
                    }}
                  >
                    {c.initialPassword && (
                      <button
                        type="button"
                        onClick={() => togglePasswordVisibility(i)}
                        title={visiblePasswords[i] ? t('slip.hide_password') : t('slip.show_password')}
                        style={{
                          background: '#ffffff',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-xs)',
                          padding: '3px 7px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          color: 'var(--slate-700)',
                          fontWeight: 500,
                        }}
                      >
                        {visiblePasswords[i] ? <EyeOff size={12} /> : <Eye size={12} />}
                        <span>{visiblePasswords[i] ? t('slip.hide') : t('slip.view')}</span>
                      </button>
                    )}

                    {c.initialPassword && (
                      <button
                        type="button"
                        onClick={() => handleCopy(c.initialPassword || '', `pwd-${i}`)}
                        title={t('slip.copy_password')}
                        style={{
                          background: copiedField === `pwd-${i}` ? 'var(--success-bg)' : '#ffffff',
                          border: '1px solid var(--border-subtle)',
                          borderRadius: 'var(--radius-xs)',
                          padding: '3px 7px',
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '4px',
                          fontSize: '11px',
                          color: copiedField === `pwd-${i}` ? 'var(--success)' : 'var(--slate-700)',
                          fontWeight: 600,
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {copiedField === `pwd-${i}` ? <Check size={12} /> : <Key size={12} />}
                        <span>{copiedField === `pwd-${i}` ? t('slip.copied') : t('slip.copy')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Print-only footer notice */}
                <div
                  className="print-only-footer"
                  style={{
                    display: 'none',
                    fontSize: '8pt',
                    color: '#64748b',
                    borderTop: '1px dashed #cbd5e1',
                    paddingTop: '6px',
                    marginTop: '10px',
                    width: '100%',
                  }}
                >
                  {t('slip.important')}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Modal Footer */}
        <div className="modal-footer no-print" style={{ justifyContent: 'space-between' }}>
          <button type="button" onClick={handleDownloadCsv} className="btn-secondary">
            <Download size={15} />
            <span>{t('slips.download_csv')}</span>
          </button>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button type="button" onClick={handlePrint} className="btn-primary">
              <Printer size={15} />
              <span>{t('slips.print_slips')}</span>
            </button>
            <button type="button" onClick={onClose} className="btn-secondary">
              {t('common.done')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
