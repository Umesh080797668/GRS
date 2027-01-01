'use client';

import type { ReactNode } from 'react';

const TEXT = {
  title: ['Admin Data Entry', 'පරිපාලක දත්ත ඇතුළත් කිරීම', 'நிர்வாகி தரவு உள்ளீடு'],
  subtitle: ['Enter and manage household, personal and survey information.', 'ගෘහ, පුද්ගලික සහ සමීක්ෂණ තොරතුරු ඇතුළත් කර කළමනාකරණය කරන්න.', 'வீட்டு, தனிநபர் மற்றும் கணக்கெடுப்புத் தகவல்களை உள்ளிட்டு நிர்வகிக்கவும்.'],
  s1: ['Household Details', 'ගෘහ තොරතුරු', 'வீட்டு விவரங்கள்'],
  s2: ['Personal Details', 'පුද්ගලික තොරතුරු', 'தனிப்பட்ட விவரங்கள்'],
  s3: ['Education & Skills', 'අධ්‍යාපනය සහ කුසලතා', 'கல்வி மற்றும் திறன்கள்'],
  s4: ['Future Aspirations & Career Hopes', 'අනාගත අභිලාෂයන් සහ වෘත්තීය බලාපොරොත්තු', 'எதிர்கால இலக்குகள்'],
  step4: ['Survey Details', 'සමීක්ෂණ තොරතුරු', 'கணக்கெடுப்பு விவரங்கள்'],
  h1: ['Basic Information', 'මූලික තොරතුරු', 'அடிப்படைத் தகவல்'],
  h2: ['Individual Info', 'පුද්ගල තොරතුරු', 'தனிநபர் தகவல்'],
  h3: ['Qualifications', 'සුදුසුකම්', 'தகுதிகள்'],
  h4: ['Completion Info', 'සම්පූර්ණ කිරීම', 'நிறைவுத் தகவல்'],
  areaHint: ['Select the administrative area to proceed with data entry.', 'දත්ත ඇතුළත් කිරීමට පරිපාලන ප්‍රදේශය තෝරන්න.', 'தரவு உள்ளீட்டைத் தொடர நிர்வாகப் பகுதியைத் தேர்ந்தெடுக்கவும்.'],
  section: ['Section', 'කොටස', 'பிரிவு'],
  reset: ['Reset Form', 'පෝරමය යළි පිහිටුවන්න', 'படிவத்தை மீட்டமை'],
  consentOn: ['Consent Recorded', 'කැමැත්ත සටහන් විය', 'ஒப்புதல் பதிவானது'],
  consentOff: ['Tick to record consent', 'කැමැත්ත සටහන් කිරීමට සලකුණු කරන්න', 'ஒப்புதலைப் பதிவுசெய்ய குறியிடவும்'],
};

export function dx(key: keyof typeof TEXT, language: string): string {
  return TEXT[key][language === 'si' ? 1 : language === 'ta' ? 2 : 0];
}

export function Field({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="dx-field">
      <span className="dx-field-icon" aria-hidden="true">{icon}</span>
      {children}
    </div>
  );
}

export function SectionHead({ n, icon, title, language }: { n: number; icon: ReactNode; title: string; language: string }) {
  return (
    <div className="dx-head">
      <span className="dx-badge" aria-hidden="true">{icon}</span>
      <h2>{n}. {title}</h2>
      <span className="dx-pill">{language === 'si' || language === 'ta' ? `${dx('section', language)} ${n} / 4` : `Section ${n} of 4`}</span>
    </div>
  );
}

const ANCHORS = ['entry-household', 'entry-individual', 'entry-education', 'entry-aspirations'];

export function Stepper({ active, onSelect, language }: { active: number; onSelect: (n: number) => void; language: string }) {
  const titles = ['s1', 's2', 's3', 'step4'] as const;
  const hints = ['h1', 'h2', 'h3', 'h4'] as const;
  return (
    <nav className="dx-steps">
      {titles.map((key, i) => (
        <a key={key} href={`#${ANCHORS[i]}`} className={active === i + 1 ? 'is-active' : ''} onClick={() => onSelect(i + 1)}>
          <span className="dx-num">{i + 1}</span>
          <span>
            <strong>{dx(key, language)}</strong>
            <small>{dx(hints[i], language)}</small>
          </span>
        </a>
      ))}
    </nav>
  );
}
