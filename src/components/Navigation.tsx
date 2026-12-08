'use client';

import React from 'react';
import {
  Bot,
  CalendarCheck2,
  CheckSquare,
  Flame,
  FolderKanban,
  LogOut,
  Settings,
  ShieldCheck,
  Sparkles,
  Wallet,
} from 'lucide-react';
import { AI_ENABLED } from '../lib/variant';
import type { User } from '../types';

export type NavTab =
  | 'today'
  | 'todo'
  | 'habits'
  | 'projects'
  | 'cost-guard'
  | 'finance'
  | 'assistant'
  | 'settings';

const ALL_NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ size?: number; strokeWidth?: number; className?: string }>;
}> = [
  { id: 'today', label: 'يومي', shortLabel: 'يومي', icon: CalendarCheck2 },
  { id: 'todo', label: 'المهام', shortLabel: 'المهام', icon: CheckSquare },
  { id: 'habits', label: 'العادات والتركيز', shortLabel: 'العادات', icon: Flame },
  { id: 'projects', label: 'المشاريع', shortLabel: 'المشاريع', icon: FolderKanban },
  { id: 'cost-guard', label: 'Cost Guard', shortLabel: 'التكاليف', icon: ShieldCheck },
  { id: 'finance', label: 'التوازن المالي', shortLabel: 'المالية', icon: Wallet },
  { id: 'assistant', label: 'المساعد الذكي', shortLabel: 'المساعد', icon: Bot },
  { id: 'settings', label: 'الإعدادات', shortLabel: 'الإعدادات', icon: Settings },
];

export function getNavItems(aiEnabled: boolean) {
  return aiEnabled ? ALL_NAV_ITEMS : ALL_NAV_ITEMS.filter((item) => item.id !== 'assistant');
}

export const NAV_ITEMS = getNavItems(AI_ENABLED);

interface DesktopSidebarProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  user: User;
  onLogout: () => void;
  aiEnabled?: boolean;
}

export function DesktopSidebar({
  activeTab,
  onSelectTab,
  user,
  onLogout,
  aiEnabled = AI_ENABLED,
}: DesktopSidebarProps) {
  const navItems = getNavItems(aiEnabled);
  return (
    <aside className="hidden md:flex md:flex-col md:w-[260px] md:shrink-0 md:sticky md:top-0 md:h-screen bg-[var(--bg-sidebar)] border-e border-[var(--hairline)] p-4">
      <div className="flex items-center gap-3 px-2 py-2 mb-6">
        <div className="w-9 h-9 rounded-lg bg-[var(--accent)] text-[var(--accent-contrast)] flex items-center justify-center shrink-0">
          <Sparkles size={18} strokeWidth={1.5} />
        </div>
        <div className="min-w-0">
          <div className="text-base font-semibold text-[var(--text-primary)] leading-tight truncate">
            <bdi dir="ltr">LifeRegonize</bdi>
          </div>
          <div className="text-xs text-[var(--text-muted)] truncate">
            نظام ترتيب الحياة والمهام
          </div>
        </div>
      </div>

      <div className="text-xs text-[var(--text-muted)] px-2 mb-2">القائمة</div>
      <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="التنقل الرئيسي">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-sm transition-colors ${
                active
                  ? 'bg-[var(--bg-card)] text-[var(--text-primary)] font-medium border border-[var(--hairline)]'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon
                size={18}
                strokeWidth={1.5}
                className={active ? 'text-[var(--accent)] shrink-0' : 'text-[var(--text-muted)] shrink-0'}
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="pt-4 mt-4 border-t border-[var(--hairline)] space-y-2">
        <div className="px-2 py-1">
          <div className="flex items-center gap-2">
            <div className="text-sm font-medium text-[var(--text-primary)] truncate">
              <bdi>{user.name}</bdi>
            </div>
            {(user.isGuest || user.email === 'guest@local' || user.email.endsWith('@guest.local')) && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--bg-raised)] border border-[var(--hairline)] text-[var(--text-muted)] shrink-0">
                حساب ضيف
              </span>
            )}
          </div>
          <div className="text-xs text-[var(--text-muted)] truncate">
            <bdi dir="ltr">{user.email}</bdi>
          </div>
        </div>
        <button
          type="button"
          onClick={onLogout}
          className="w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-sm text-[var(--text-secondary)] hover:bg-[var(--bg-raised)] hover:text-[var(--negative)] transition-colors"
        >
          <LogOut size={18} strokeWidth={1.5} className="rtl:scale-x-[-1] shrink-0" />
          <span>تسجيل الخروج</span>
        </button>
      </div>
    </aside>
  );
}

interface MobileBottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  aiEnabled?: boolean;
}

export function MobileBottomNav({
  activeTab,
  onSelectTab,
  aiEnabled = AI_ENABLED,
}: MobileBottomNavProps) {
  const navItems = getNavItems(aiEnabled);
  return (
    <nav
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[var(--bg-card)]/95 backdrop-blur-sm border-t border-[var(--hairline)] px-1 pt-1 pb-1 safe-bottom flex items-center justify-between overflow-x-auto"
      aria-label="شريط التنقل السفلي"
    >
      {navItems.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectTab(item.id)}
            className={`flex-1 min-w-[52px] min-h-[48px] flex flex-col items-center justify-center gap-1 px-1 py-1.5 rounded-lg transition-colors ${
              active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
            }`}
          >
            <Icon size={18} strokeWidth={1.5} />
            <span className="text-[11px] leading-none font-medium truncate max-w-full">
              {item.shortLabel}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
