import React from 'react';
import {
  Activity, BarChart3, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, Compass, CopyCheck,
  Database, FilePenLine, FileSpreadsheet, Home, Lock, Map, MapPin, MapPinCheck, Megaphone, Package,
  Radio, ScrollText, ShieldAlert, ShieldCheck, Sparkles, TextCursorInput, Users, FileBarChart,
} from 'lucide-react';

export interface NavItem {
  key: string;
  href: string;
  icon: React.ReactNode;
  roles?: string[];
}

export interface NavGroup {
  key: string;
  items: NavItem[];
}

const ALL = ['super_admin', 'admin', 'cg', 'dc', 'sda', 'cdc_secretary'];
const icon = (Icon: React.ComponentType<{ size?: number }>) => <Icon size={17} />;

export const NAV_GROUPS: NavGroup[] = [
  {
    key: 'nav.group.overview',
    items: [
      { key: 'nav.progress', href: '/progress', icon: icon(BarChart3), roles: ALL },
      { key: 'nav.reports', href: '/reports', icon: icon(FileBarChart), roles: ALL },
      { key: 'nav.skills', href: '/skills', icon: icon(Compass), roles: ['super_admin', 'admin', 'cg', 'dc', 'sda'] },
      { key: 'nav.sync_health', href: '/progress#sync-health', icon: icon(Activity), roles: ALL },
    ],
  },
  {
    key: 'nav.group.field',
    items: [
      { key: 'nav.houses', href: '/houses', icon: icon(Home), roles: ['super_admin', 'admin', 'dc', 'sda', 'cdc_secretary'] },
      // CG uses standalone /records. Other roles are routed to /houses#records on the unified single page.
      { key: 'nav.records', href: '/records', icon: icon(ClipboardCheck), roles: ALL },
      // Decision C19: Super admin disabled by default, available to Level 4/3/Admin
      { key: 'nav.data_entry', href: '/data-entry', icon: icon(FilePenLine), roles: ['admin', 'sda', 'cdc_secretary'] },
      { key: 'nav.assignments', href: '/assignments', icon: icon(MapPin), roles: ['super_admin', 'admin', 'cg', 'dc', 'sda'] },
      { key: 'nav.areas', href: '/areas', icon: icon(Map), roles: ['super_admin', 'admin', 'dc', 'sda'] },
      { key: 'nav.import', href: '/import', icon: icon(FileSpreadsheet), roles: ['super_admin', 'admin', 'cdc_secretary'] },
    ],
  },
  {
    key: 'nav.group.quality',
    items: [
      { key: 'nav.duplicates', href: '/duplicates', icon: icon(CopyCheck), roles: ALL },
      { key: 'nav.back_checks', href: '/back-checks', icon: icon(MapPinCheck), roles: ['super_admin', 'sda', 'cdc_secretary'] },
      { key: 'nav.coverage', href: '/coverage', icon: icon(Map), roles: ['super_admin', 'sda', 'cdc_secretary'] },
    ],
  },
  {
    key: 'nav.group.programme',
    items: [
      { key: 'nav.sda_pethikada', href: '/sda/pethikada', icon: icon(Package), roles: ['sda', 'dc'] },
      { key: 'nav.sda_plan', href: '/sda/plan', icon: icon(CalendarDays), roles: ['sda', 'dc'] },
      { key: 'nav.sda_activities', href: '/sda/activities', icon: icon(ClipboardList), roles: ['sda', 'dc'] },
      { key: 'nav.sda_upcoming', href: '/sda/upcoming', icon: icon(CalendarClock), roles: ['sda', 'dc'] },
      { key: 'nav.sda_records', href: '/sda-records', icon: icon(Database), roles: ['super_admin'] },
    ],
  },
  {
    key: 'nav.group.outreach',
    items: [
      { key: 'nav.announcements', href: '/announcements', icon: icon(Megaphone), roles: ['super_admin', 'sda', 'cdc_secretary'] },
      { key: 'nav.pilot_forms', href: '/pilot-forms', icon: icon(TextCursorInput), roles: ['super_admin', 'admin'] },
    ],
  },
  {
    key: 'nav.group.admin',
    items: [
      { key: 'nav.users', href: '/users', icon: icon(Users), roles: ALL },
      { key: 'nav.activity', href: '/activity', icon: icon(Radio), roles: ['super_admin'] },
      { key: 'nav.audit', href: '/audit', icon: icon(ScrollText), roles: ['super_admin'] },
      { key: 'nav.platform_lock', href: '/platform-lock', icon: icon(Lock), roles: ['super_admin'] },
    ],
  },
  {
    key: 'nav.group.security',
    items: [
      { key: 'nav.security', href: '/security', icon: icon(ShieldCheck), roles: ALL },
      { key: 'nav.device_security', href: '/device-security', icon: icon(ShieldAlert), roles: ['super_admin', 'admin'] },
      ...(process.env.NODE_ENV !== 'production'
        ? [{ key: 'nav.showcase', href: '/showcase', icon: icon(Sparkles) }]
        : []),
    ],
  },
];

export const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items);

export function canSee(item: NavItem, role?: string): boolean {
  if (!item.roles) return true;
  if (!role) return false;
  // Super admin can access data-entry for the C19 override
  if (role === 'super_admin' && item.href === '/data-entry') return true;
  return item.roles.includes(role);
}

/** Which menu entry is the current one, given the path and URL hash. */
export function activeHref(path: string, hash: string, role?: string): string {
  if (path === '/progress' && hash === '#sync-health') return '/progress#sync-health';
  if (path === '/houses' && hash === '#records' && role !== 'cg') return '/records';
  return path;
}
