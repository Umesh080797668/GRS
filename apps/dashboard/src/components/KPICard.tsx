'use client';

import React from 'react';

interface KPICardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon?: React.ReactNode;
  progressPercent?: number;
  colorScheme?: 'blue' | 'emerald' | 'amber' | 'purple' | 'rose';
}

const COLORS = { blue: '#004d40', emerald: '#059669', amber: '#d97706', purple: '#7c3aed', rose: '#dc2626' };

export default function KPICard({ title, value, subtitle, icon, progressPercent, colorScheme = 'blue' }: KPICardProps) {
  return (
    <div className="kpi" style={{ '--kpi': COLORS[colorScheme] } as React.CSSProperties}>
      <div className="kpi-head">
        <span>{title}</span>
        {icon && <span className="kpi-icon">{icon}</span>}
      </div>
      <div className="kpi-value tabular-nums">{value}</div>
      {progressPercent !== undefined && (
        <div className="kpi-bar">
          <i style={{ width: `${Math.min(Math.max(progressPercent, 0), 100)}%` }} />
        </div>
      )}
      {subtitle && <span className="kpi-sub">{subtitle}</span>}
    </div>
  );
}
