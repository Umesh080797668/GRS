'use client';

import React from 'react';
import SdaPage from '../../../components/sda/SdaPage';
import ProgrammeEntryManager from '../../../components/sda/ProgrammeEntryManager';
import { useLanguage } from '../../../context/LanguageContext';

export default function SdaUpcomingPage() {
  const { t } = useLanguage();
  return (
    <SdaPage activePath="/sda/upcoming" title={t('sda.up.title')} subtitle={t('sda.up.subtitle')}>
      {({ context, programmes, groups }) => (
        <ProgrammeEntryManager mode="upcoming" context={context} programmes={programmes} groups={groups} />
      )}
    </SdaPage>
  );
}
