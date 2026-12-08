'use client';

import React from 'react';
import SdaPage from '../../../components/sda/SdaPage';
import ProgrammeEntryManager from '../../../components/sda/ProgrammeEntryManager';
import { useLanguage } from '../../../context/LanguageContext';

export default function SdaActivitiesPage() {
  const { t } = useLanguage();
  return (
    <SdaPage activePath="/sda/activities" title={t('sda.act.title')} subtitle={t('sda.act.subtitle')}>
      {({ context, programmes, groups }) => (
        <ProgrammeEntryManager mode="activities" context={context} programmes={programmes} groups={groups} />
      )}
    </SdaPage>
  );
}
