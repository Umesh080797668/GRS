'use client';

import { useEffect, useState } from 'react';
import { api } from './api';

/** Which optional features are on. Shown until the server says otherwise; the API enforces the flags either way. */
export function useFeatures() {
  const [features, setFeatures] = useState({ export: true, import: true });
  useEffect(() => {
    api.getConfig().then(
      (c) => setFeatures({ export: c?.features?.export !== false, import: c?.features?.import !== false }),
      () => undefined,
    );
  }, []);
  return features;
}
