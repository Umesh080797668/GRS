'use client';

import { useEffect, useState } from 'react';
import { Shell } from '../../components/Shell';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { api, type SkillsDemand } from '../../lib/api';
import { T } from '../../components/T';

export default function SkillsPage() {
  const { user } = useAuth();
  const { t, language } = useLanguage();
  const [level, setLevel] = useState<'ds' | 'district'>('ds');
  const [data, setData] = useState<SkillsDemand | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!user) return;
    let live = true;
    setData(null);
    setFailed(false);
    api.getSkillsDemand(level)
      .then((d) => live && setData(d))
      .catch(() => live && setFailed(true));
    return () => { live = false; };
  }, [user, level]);

  const lang = language as 'si' | 'ta' | 'en';

  return (
    <Shell activePath="/skills">
      <div className="page page-narrow">
        <header>
          <h1 className="page-title">{<T k="skills.title" />}</h1>
          <p className="page-intro">{t('skills.intro')}</p>
        </header>
        <select value={level} onChange={(e) => setLevel(e.target.value as 'ds' | 'district')} aria-label={t('skills.area')}>
          <option value="ds">{t('skills.ds')}</option>
          <option value="district">{t('skills.district')}</option>
        </select>
        {failed && <p role="alert" className="notice notice-error">{t('skills.error')}</p>}
        {data && (['streams', 'jobs'] as const).map((kind) => (
          <section key={kind}>
            <h2>{<T k={`skills.${kind}`} />}</h2>
            {data[kind].length === 0 ? <p>{t('skills.empty')}</p> : (
              <div className="table-container">
                <table className="data-table">
                  <thead>
                    <tr>
                      {['area', 'skill', 'interested', 'untrained', ...(kind === 'streams' ? ['courses', 'action'] : [])]
                        .map((h) => <th key={h}>{<T k={`skills.${h}`} />}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {data[kind].map((r) => (
                      <tr key={`${r.areaId}|${r.code}`}>
                        <td>{data.areas.find((a) => a.id === r.areaId)?.[lang]}</td>
                        <td>{data.labels.find((l) => l.code === r.code)?.[lang] ?? r.code}</td>
                        <td>{r.interested}</td>
                        <td>{r.untrained ?? t('skills.withheld')}</td>
                        {kind === 'streams' && <td>{r.courses}</td>}
                        {kind === 'streams' && <td>{t(`skills.${r.action}`)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}
      </div>
    </Shell>
  );
}
