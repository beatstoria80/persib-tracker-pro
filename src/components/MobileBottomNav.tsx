'use client';

import React from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { useClubTracker, ActiveHub } from '@/context/ClubTrackerContext';
import { Trophy, Users, Building2, MessageSquare } from 'lucide-react';
import { markSplashSkippedForNavigation } from '@/components/VideoLoadingSplash';

export function MobileBottomNav() {
  const router = useRouter();
  const pathname = usePathname();
  const { mode, activeHub, setActiveHub, players, liga1Standings } = useClubTracker();
  const isPro = mode === 'pro';

  // REFACTOR: Hitung peringkat PERSIB dinamis & status cedera/sanksi skuad senior untuk badge navbar real-time
  const persibStanding = liga1Standings.find((row) => row.team.toLowerCase().includes('persib'));
  const matchesRankBadge = persibStanding ? `#${persibStanding.rank}` : '#4';

  const seniorAlerts = players.filter(
    (p) =>
      p.category === 'senior' &&
      (p.fitness.status !== 'fit' ||
        p.disciplinary?.status === 'red_card_suspended' ||
        p.disciplinary?.status === 'yellow_card_accumulation')
  );
  const hasCriticalAlert = seniorAlerts.some(
    (p) => p.fitness.status === 'cedera' || p.disciplinary?.status === 'red_card_suspended'
  );
  const rosterAlertBadge = seniorAlerts.length > 0 ? `${seniorAlerts.length}!` : undefined;

  // REFACTOR: 4 Hub Navigation Items with dedicated /chat route & dashboard tabs
  const navItems: {
    id: ActiveHub;
    label: string;
    icon: React.ReactNode;
    badge?: string;
    badgeTone?: 'critical' | 'warning' | 'default';
    route: string;
  }[] = [
    {
      id: 'match-center',
      label: 'Matches',
      icon: <Trophy className="w-4.5 h-4.5" />,
      badge: matchesRankBadge,
      route: '/',
    },
    {
      id: 'roster',
      label: 'Roster',
      icon: <Users className="w-4.5 h-4.5" />,
      badge: rosterAlertBadge,
      badgeTone: hasCriticalAlert ? 'critical' : seniorAlerts.length > 0 ? 'warning' : 'default',
      route: '/',
    },
    {
      id: 'transparency',
      label: 'Club FFP',
      icon: <Building2 className="w-4.5 h-4.5" />,
      badge: '94%',
      route: '/',
    },
    {
      id: 'ai-chat',
      label: 'Chat',
      icon: <MessageSquare className="w-4.5 h-4.5" />,
      badge: 'LIVE',
      route: '/chat',
    },
  ];

  return (
    <div
      className="fixed bottom-0 inset-x-0 z-50 pointer-events-none flex justify-center"
      style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 12px)' }}
    >
      <div className="w-full max-w-[430px] px-3 sm:px-4">
        <nav
          className={`pointer-events-auto rounded-full p-1.5 flex items-center justify-around shadow-2xl backdrop-blur-xl border transition-all ${
            isPro
              ? 'bg-[#0E121B]/95 border-slate-700/80 shadow-[0_10px_35px_rgba(0,0,0,0.65)]'
              : 'bg-white/95 border-slate-200/90 shadow-[0_10px_30px_rgba(0,0,0,0.12)]'
          }`}
        >
        {navItems.map((item) => {
          const isActive = pathname === '/chat' ? item.id === 'ai-chat' : (activeHub === item.id && pathname !== '/chat');
          return (
            <button
              type="button"
              key={item.id}
              onClick={() => {
                markSplashSkippedForNavigation();
                if (item.id === 'ai-chat') {
                  setActiveHub('ai-chat');
                  if (pathname !== '/chat') {
                    router.push('/chat');
                  }
                } else {
                  setActiveHub(item.id);
                  if (pathname !== '/') {
                    router.push('/');
                  }
                }
              }}
              className={`relative flex items-center gap-1.5 py-2 px-2.5 sm:px-3 rounded-full transition-all duration-200 active:scale-95 ${
                isActive
                  ? isPro
                    ? 'bg-blue-600 text-white shadow-md shadow-blue-600/30 font-black'
                    : 'bg-blue-700 text-white shadow-md shadow-blue-700/25 font-black'
                  : isPro
                  ? 'text-slate-400 hover:text-white'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              <span className="shrink-0">{item.icon}</span>
              {isActive && (
                <span className="text-[11px] tracking-tight uppercase font-extrabold pr-0.5">
                  {item.label}
                </span>
              )}
              {item.badge && (item.id === 'roster' || !isActive) && (
                <span
                  title={
                    item.id === 'roster'
                      ? `${seniorAlerts.length} pemain memiliki status cedera/latihan terpisah/sanksi aktif`
                      : undefined
                  }
                  className={`text-[8px] font-mono font-bold px-1.5 py-0.2 rounded-full ${
                    item.id === 'roster'
                      ? item.badgeTone === 'critical'
                        ? isActive
                          ? 'bg-rose-500 text-white border border-rose-300 shadow-sm'
                          : isPro
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-400/50 animate-pulse'
                          : 'bg-rose-100 text-rose-800 border border-rose-300 font-black'
                        : isActive
                        ? 'bg-amber-400 text-slate-950 border border-amber-200'
                        : isPro
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-400/50'
                        : 'bg-amber-100 text-amber-900 border border-amber-300 font-black'
                      : item.id === 'ai-chat'
                      ? isPro
                        ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/40'
                        : 'bg-blue-100 text-blue-900 border border-blue-300 font-black'
                      : isPro
                      ? 'bg-slate-800 text-slate-300'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>
      </div>
    </div>
  );
}
