'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Shell } from '../../components/Shell';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { NAV_GROUPS, NAV_ITEMS, canSee } from '../../lib/navigation';
import { api } from '../../lib/api';

const START: Record<string, string[]> = {
  super_admin: ['/reports', '/users', '/audit'],
  admin: ['/data-entry', '/assignments', '/import'],
  cg: ['/progress', '/records', '/reports'],
  dc: ['/progress', '/reports', '/sda/plan'],
  sda: ['/sda/plan', '/houses', '/assignments'],
  cdc_secretary: ['/data-entry', '/houses', '/records'],
};

const descKey = (navKey: string) => navKey.replace('nav.', 'home.desc.');

interface Waiting {
  href: string;
  label: string;
  count: number;
}

export default function HomePage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [waiting, setWaiting] = useState<Waiting[]>([]);
  const role = user?.role;

  useEffect(() => {
    if (!role) return;
    let cancelled = false;
    const allowed = (href: string) => NAV_ITEMS.some((i) => i.href === href && canSee(i, role));
    const load = async (href: string, label: string, count: () => Promise<number>): Promise<Waiting | null> => {
      if (!allowed(href)) return null;
      // A failed count is left out; the page itself is still listed below.
      try {
        return { href, label, count: await count() };
      } catch {
        return null;
      }
    };
    Promise.all([
      load('/duplicates', 'home.open_duplicates', async () => (await api.getDuplicates({ status: 'open', limit: 1 })).openCount ?? 0),
      load('/back-checks', 'home.open_back_checks', async () => (await api.getBackChecks('open')).items.length),
      load('/announcements', 'home.unread_announcements', async () => (await api.getAnnouncements()).filter((a) => !a.read).length),
    ]).then((rows) => {
      if (!cancelled) setWaiting(rows.filter((r): r is Waiting => r !== null && r.count > 0));
    });
    return () => {
      cancelled = true;
    };
  }, [role]);

  const groups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((i) => i.href !== '/showcase' && canSee(i, role)),
  })).filter((g) => g.items.length > 0);

  const start = (START[role ?? ''] ?? [])
    .map((href) => NAV_ITEMS.find((i) => i.href === href && canSee(i, role)))
    .filter((i) => i !== undefined);

  return (
    <Shell activePath="/home">
      <div className="page home">
        <PageHeader
          title={user?.fullName ? `${t('home.greeting')}, ${user.fullName}` : t('home.greeting')}
          description={t('home.intro')}
        />

        {start.length > 0 && (
          <section>
            <h2 className="section-title">{t('home.start')}</h2>
            <div className="home-start">
              {start.map((item) => (
                <Link key={item.href} href={item.href} className="home-start-item">
                  {item.icon}
                  <strong>{t(item.key)}</strong>
                  <span>{t(descKey(item.key))}</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {waiting.length > 0 && (
          <section>
            <h2 className="section-title">{t('home.waiting')}</h2>
            <ul className="home-waiting">
              {waiting.map((w) => (
                <li key={w.href}>
                  <Link href={w.href}>
                    <strong className="tabular-nums">{w.count}</strong> {t(w.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="section-title">{t('home.all_tools')}</h2>
          {groups.map((group) => (
            <div key={group.key} className="home-group">
              <h3>{t(group.key)}</h3>
              <ul>
                {group.items.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href}>
                      {item.icon}
                      <span>
                        <strong>{t(item.key)}</strong>
                        <span>{t(descKey(item.key))}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      </div>
    </Shell>
  );
}
