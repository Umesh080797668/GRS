'use client';
import React from 'react';
import { Lock, LogOut } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const TEXT = {
  en: {
    title: 'Access Suspended',
    message: 'The {area} has been temporarily locked by the system administrator. Please contact your supervisor for assistance.',
    signOut: 'Sign Out',
    footer: 'Only the System Administrator (L00) can unlock access.',
    gn: 'GN Division', ds: 'DS Division', district: 'District', platform: 'Platform',
  },
  si: {
    title: 'ප්‍රවේශය අත්හිටුවා ඇත',
    message: 'පද්ධති පරිපාලක විසින් {area} තාවකාලිකව අගුළු දමා ඇත. සහාය සඳහා ඔබේ අධීක්ෂකවරයා අමතන්න.',
    signOut: 'පිටවන්න',
    footer: 'ප්‍රවේශය නැවත විවෘත කළ හැක්කේ පද්ධති පරිපාලකට (L00) පමණි.',
    gn: 'ග්‍රාම නිලධාරී වසම', ds: 'ප්‍රාදේශීය ලේකම් කොට්ඨාසය', district: 'දිස්ත්‍රික්කය', platform: 'පද්ධතිය',
  },
  ta: {
    title: 'அணுகல் இடைநிறுத்தப்பட்டது',
    message: 'கணினி நிர்வாகியால் {area} தற்காலிகமாகப் பூட்டப்பட்டுள்ளது. உதவிக்கு உங்கள் மேற்பார்வையாளரைத் தொடர்புகொள்ளவும்.',
    signOut: 'வெளியேறு',
    footer: 'கணினி நிர்வாகி (L00) மட்டுமே அணுகலைத் திறக்க முடியும்.',
    gn: 'கிராம அலுவலர் பிரிவு', ds: 'பிரதேச செயலகப் பிரிவு', district: 'மாவட்டம்', platform: 'தளம்',
  },
};

interface Props {
  reason?: string;
  message?: string;
}

export default function PlatformLockedScreen({ reason, message }: Props) {
  const { logout } = useAuth();
  const { language } = useLanguage();
  const text = TEXT[language === 'si' || language === 'ta' ? language : 'en'];
  const area = text[reason === 'gn' || reason === 'ds' || reason === 'district' ? reason : 'platform'];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: '#0f172a',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#f8fafc',
        textAlign: 'center',
        padding: '2rem',
      }}
    >
      <div
        style={{
          width: 80,
          height: 80,
          borderRadius: 20,
          background: 'rgba(239,68,68,0.15)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          marginBottom: '1.5rem',
        }}
      >
        <Lock size={40} color="#ef4444" />
      </div>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 700, marginBottom: '0.75rem' }}>
        {text.title}
      </h1>
      <p style={{ fontSize: '1rem', color: '#94a3b8', maxWidth: 440, lineHeight: 1.6 }}>
        {message || text.message.replace('{area}', area)}
      </p>
      <div style={{ marginTop: '2rem' }}>
        <button
          type="button"
          onClick={() => logout()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            padding: '10px 20px',
            borderRadius: '8px',
            background: 'rgba(255, 255, 255, 0.1)',
            border: '1px solid rgba(255, 255, 255, 0.2)',
            color: '#f8fafc',
            cursor: 'pointer',
            fontSize: '14px',
            fontWeight: 500,
          }}
        >
          <LogOut size={16} />
          <span>{text.signOut}</span>
        </button>
      </div>
      <p style={{ fontSize: '0.8rem', color: '#475569', marginTop: '1.5rem' }}>
        {text.footer}
      </p>
    </div>
  );
}
