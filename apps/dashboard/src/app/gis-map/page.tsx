'use client';

import { CoverageMap } from '../../components/CoverageMap';
import PageHeader from '../../components/PageHeader';
import { Shell } from '../../components/Shell';
import { useLanguage } from '../../context/LanguageContext';

export default function GisMapPage() {
  const { t } = useLanguage();
  return (
    <Shell activePath="/gis-map">
      <div className="page dash">
        <PageHeader title={t('gis.title')} description={t('gis.intro')} />
        <CoverageMap />
      </div>
    </Shell>
  );
}
