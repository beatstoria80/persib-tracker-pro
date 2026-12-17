'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { useClubTracker } from '@/context/ClubTrackerContext';
import {
  MapPin,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Minimize2,
  Maximize2,
  Trophy,
  Calendar,
  BarChart2,
  Users,
  Activity,
  Swords,
  TrendingUp,
  Target,
  Flame,
  Sparkles,
  Crown,
  Globe,
  Shield,
  Play,
  Film,
} from 'lucide-react';
import {
  ClubPlayerProfile,
  MatchFixture,
  Player,
  LeagueStandingRow,
  GroupTeam,
  TacticalPlayerPos,
  TacticalDuelMatchup,
  TopScorerEntry,
} from '@/types/club';
import {
  getClubLogo,
  getPlayerAvatar,
  getClubProfile,
  getOpponentSquad,
  convertOpponentPlayerToPlayer,
  TOP_SCORERS_2026_2027,
  OFFICIAL_SQUAD_2026_2027,
} from '@/data/persib-data';
import { PlayerAvatar } from '@/components/PlayerAvatar';
import { ClubIntelligenceView } from './ClubIntelligenceView';
import {
  isFixtureTodayWib,
  isFixtureInFuture,
  parseIndonesianFixtureDate,
  getPlayerFixtureAvailability,
  PlayerFixtureAvailability,
} from '@/lib/groq';

const DEFAULT_PERSIB_PITCH_LINEUP: TacticalPlayerPos[] = [
  { id: 'p-gk', name: 'Teja Paku Alam', number: 14, x: 8, y: 50 },
  { id: 'p-rb', name: 'Sandy Walsh', number: 6, x: 20, y: 82 },
  { id: 'p-cb1', name: 'Patricio Matricardi', number: 48, x: 16, y: 62 },
  { id: 'p-cb2', name: 'Gabriel Mutombo', number: 3, x: 16, y: 38 },
  { id: 'p-lb', name: 'Eliano Reijnders', number: 2, x: 20, y: 18 },
  { id: 'p-dm1', name: 'Thom Haye', number: 33, x: 30, y: 60 },
  { id: 'p-dm2', name: 'Marc Klok', number: 23, x: 30, y: 40 },
  { id: 'p-rw', name: 'Mariano Peralta', number: 10, x: 42, y: 82 },
  { id: 'p-am', name: 'Luciano Guaycochea', number: 8, x: 40, y: 50 },
  { id: 'p-lw', name: 'Luka Menalo', number: 9, x: 42, y: 18 },
  { id: 'p-cf', name: 'Balša Sekulić', number: 99, x: 47, y: 50 },
];

interface PlayerLiveEventBadge {
  goals: number;
  yellowCard: boolean;
  redCard: boolean;
  subOutMinute?: string;
  subInMinute?: string;
}

// // REFACTOR: Helper pencocokan nama pemain tahan diakritik & inisial untuk sinkronisasi pergantian formasi 2D
function pitchPlayerNameMatches(candidate?: string, target?: string): boolean {
  if (!candidate || !target) return false;
  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const cClean = norm(candidate);
  const tClean = norm(target);
  if (!cClean || !tClean) return false;
  if (cClean === tClean || cClean.includes(tClean) || tClean.includes(cClean)) return true;

  const cTokens = cClean.split(' ').filter(Boolean);
  const tTokens = tClean.split(' ').filter(Boolean);
  const cLast = cTokens[cTokens.length - 1] || '';
  const tLast = tTokens[tTokens.length - 1] || '';
  const commonTokens = new Set([
    'putra',
    'pratama',
    'maulana',
    'silva',
    'junior',
    'aziz',
    'saputra',
    'muhammad',
    'mohammad',
    'ahmad',
    'abdul',
    'da',
    'de',
  ]);

  if (cLast.length >= 4 && tLast.length >= 4 && cLast === tLast && !commonTokens.has(cLast)) {
    return true;
  }

  // // REFACTOR: Tangani nama resmi yang terpotong 2 kata pada koordinat 2D (mis. "Muhammad Rezaldi" vs "Rezaldi Hehanussa")
  const hasDistinctSharedToken = cTokens.some(
    (tok) => tok.length >= 5 && !commonTokens.has(tok) && tTokens.includes(tok)
  );
  if (hasDistinctSharedToken) {
    return true;
  }
  return false;
}

function parsePitchEventMinute(minuteStr: string): number {
  const m = minuteStr.match(/(\d{1,3})(?:\+(\d{1,2}))?/);
  return m ? parseInt(m[1], 10) * 100 + (m[2] ? parseInt(m[2], 10) : 0) : 99999;
}

function getLiveEventBadgeForPlayer(
  playerName: string,
  events: MatchFixture['detailedEvents']
): PlayerLiveEventBadge {
  const badge: PlayerLiveEventBadge = { goals: 0, yellowCard: false, redCard: false };
  if (!playerName || !events || events.length === 0) return badge;

  for (const ev of events) {
    if (ev.type === 'goal' && pitchPlayerNameMatches(playerName, ev.player)) {
      badge.goals += 1;
    } else if (ev.type === 'yellow_card' && pitchPlayerNameMatches(playerName, ev.player)) {
      badge.yellowCard = true;
    } else if (ev.type === 'red_card' && pitchPlayerNameMatches(playerName, ev.player)) {
      badge.redCard = true;
    } else if (ev.type === 'sub') {
      if (pitchPlayerNameMatches(playerName, ev.player)) badge.subInMinute = ev.minute;
      if (pitchPlayerNameMatches(playerName, ev.subOut)) badge.subOutMinute = ev.minute;
    }
  }
  return badge;
}

function resolvePitchPositionsForFixture(
  rawPositions: TacticalPlayerPos[] | undefined,
  replacementsByNumber: Map<number, Player>
): TacticalPlayerPos[] {
  const base =
    rawPositions && rawPositions.length > 0 ? rawPositions : DEFAULT_PERSIB_PITCH_LINEUP;
  if (replacementsByNumber.size === 0) return base;
  return base.map((pos) => {
    const replacement = replacementsByNumber.get(pos.number);
    if (!replacement) return pos;
    return {
      ...pos,
      id: `${pos.id}-sub-${replacement.number}`,
      name: replacement.name,
      number: replacement.number,
    };
  });
}

function playerMatchesScorer(playerName: string, scorers: Set<string>): boolean {
  if (!playerName || scorers.size === 0) return false;
  const clean = playerName.toLowerCase().trim();
  if (scorers.has(clean)) return true;
  for (const s of scorers) {
    if (clean.includes(s) || s.includes(clean)) return true;
  }
  return false;
}

// Helper to parse round and extra tag (e.g. "Pekan 10 (Laga Kandang - Super Big Match)" -> main: "Pekan 10 (Laga Kandang)", subBadge: "Super Big Match")
function parseRoundAndExtra(raw: string): { mainText: string; subBadge: string | null } {
  if (!raw) return { mainText: '', subBadge: null };

  if (/super big match/i.test(raw)) {
    const cleaned = raw
      .replace(/\s*-\s*super big match[a-z0-9\s]*/i, '')
      .replace(/super big match[a-z0-9\s]*/i, '')
      .replace(/\(\s*\)/g, '')
      .trim();
    const match = raw.match(/super big match[a-z0-9\s]*/i);
    const badge = match ? match[0].trim() : 'Super Big Match';
    return {
      mainText: cleaned.replace(/\s+-\s*$/, '').trim(),
      subBadge: badge,
    };
  }

  if (/big match/i.test(raw)) {
    const cleaned = raw
      .replace(/\s*-\s*big match[a-z0-9\s]*/i, '')
      .replace(/big match[a-z0-9\s]*/i, '')
      .replace(/\(\s*\)/g, '')
      .trim();
    const match = raw.match(/big match[a-z0-9\s]*/i);
    const badge = match ? match[0].trim() : 'Big Match';
    return {
      mainText: cleaned.replace(/\s+-\s*$/, '').trim(),
      subBadge: badge,
    };
  }

  const parenMatch = raw.match(/^([^(]+)\(([^)]+)\)$/);
  if (parenMatch) {
    const roundPrefix = parenMatch[1].trim();
    const inside = parenMatch[2].trim();
    if (inside.includes(' - ')) {
      const parts = inside.split(' - ');
      return {
        mainText: `${roundPrefix} (${parts[0].trim()})`,
        subBadge: parts.slice(1).join(' - ').trim(),
      };
    }
  }

  return { mainText: raw, subBadge: null };
}

// Compact, elegant date format for mobile cards to prevent text wrapping or truncation
function formatCardDate(dateStr: string, timeStr: string): string {
  if (!dateStr) return timeStr || '';
  const shortDate = dateStr
    .replace('Januari', 'Jan')
    .replace('Februari', 'Feb')
    .replace('Maret', 'Mar')
    .replace('April', 'Apr')
    .replace('Mei', 'Mei')
    .replace('Juni', 'Jun')
    .replace('Juli', 'Jul')
    .replace('Agustus', 'Ags')
    .replace('September', 'Sep')
    .replace('Oktober', 'Okt')
    .replace('November', 'Nov')
    .replace('Desember', 'Des');

  const withoutYear = shortDate.replace(/\s+202[0-9]/, '').trim();
  return timeStr ? `${withoutYear} • ${timeStr}` : withoutYear;
}

// Simplifies long Indonesian stadium names to concise names that never truncate on mobile
function simplifyVenueName(venue: string): string {
  if (!venue) return '';
  if (venue.includes('Gelora Bandung Lautan Api') || venue.includes('GBLA')) {
    return 'Stadion GBLA, Bandung';
  }
  if (venue.includes('Si Jalak Harupat')) {
    return 'Stadion Si Jalak Harupat';
  }
  if (venue.includes('Indomilk Arena')) {
    return 'Indomilk Arena, Tangerang';
  }
  if (venue.includes('Gelora Bung Tomo') || venue.includes('GBT')) {
    return 'Gelora Bung Tomo, Surabaya';
  }
  if (venue.includes('Kapten I Wayan Dipta')) {
    return 'Stadion Dipta, Gianyar';
  }
  if (venue.includes('Jalan Besar')) {
    return 'Jalan Besar Stadium, Singapura';
  }
  if (venue.includes('Sultan Ibrahim')) {
    return 'Sultan Ibrahim Stadium, JDT';
  }
  return venue;
}

// Helper component for Match Hero Card Official Emblem
function ClubBadge({
  name,
  logoUrl,
  isPersib,
  isPro,
}: {
  name: string;
  logoUrl?: string;
  isPersib?: boolean;
  isPro?: boolean;
}) {
  const [imgError, setImgError] = useState(false);
  const src = logoUrl || getClubLogo(name);

  return (
    <div
      className={`w-14 h-14 rounded-2xl flex items-center justify-center font-black text-sm tracking-wider shadow-md transition-transform hover:scale-105 p-2 shrink-0 ${
        isPersib
          ? 'bg-gradient-to-b from-blue-700 to-blue-900 text-white ring-2 ring-blue-500/40 shadow-blue-700/30'
          : isPro
          ? 'bg-slate-800 text-cyan-300 border border-slate-700'
          : 'bg-white text-slate-800 border border-slate-200'
      }`}
    >
      {!imgError && src ? (
        <img
          src={src}
          alt={name}
          className="w-10 h-10 object-contain drop-shadow select-none"
          onError={() => setImgError(true)}
          loading="lazy"
        />
      ) : (
        <span>{name.substring(0, 3).toUpperCase()}</span>
      )}
    </div>
  );
}

// Helper thumbnail for tables, pills, and schedule lists
function ClubThumb({ name, logoUrl }: { name: string; logoUrl?: string }) {
  const [imgError, setImgError] = useState(false);
  const src = logoUrl || getClubLogo(name);

  if (imgError || !src) {
    return (
      <span className="w-5 h-5 rounded-md bg-slate-200 dark:bg-slate-800 text-[9px] font-mono font-bold flex items-center justify-center shrink-0">
        {name.substring(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      className="w-5 h-5 object-contain inline-block shrink-0 select-none"
      onError={() => setImgError(true)}
      loading="lazy"
    />
  );
}

// Helper component for Tactical Pitch Player Node with live event badges (goal, card, sub, rating)
function TacticalPlayerNode({
  pos,
  fullPlayer,
  onSelectPlayer,
  hasScored,
  liveBadge,
  liveRating,
  isVerifiedLineup,
}: {
  pos: TacticalPlayerPos;
  fullPlayer?: Player;
  onSelectPlayer: (player: Player) => void;
  hasScored?: boolean;
  liveBadge?: PlayerLiveEventBadge;
  liveRating?: number;
  isVerifiedLineup?: boolean;
}) {
  const [hasError, setHasError] = useState(false);
  const goalCount = liveBadge?.goals ?? (hasScored ? 1 : 0);

  return (
    <div
      onClick={() => {
        if (fullPlayer) onSelectPlayer(fullPlayer);
      }}
      className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer transition-all duration-700 ease-out group z-10 hover:z-30 active:scale-95"
      style={{
        bottom: `${pos.x}%`,
        left: `${pos.y}%`,
      }}
    >
      <div className="relative">
        {/* Goal Indicator Pill if Scored in Live Match */}
        {goalCount > 0 && (
          <span className="absolute -top-2 -left-1.5 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-black shadow-md z-20 flex items-center gap-0.5">
            ⚽{goalCount > 1 ? `×${goalCount}` : ''}
          </span>
        )}

        {/* Yellow / Red Card Badge */}
        {(liveBadge?.yellowCard || liveBadge?.redCard) && (
          <span
            className={`absolute -top-2 -right-1.5 w-3 h-3.5 rounded-[2px] border border-white shadow-md z-20 ${
              liveBadge.redCard ? 'bg-red-600' : 'bg-amber-400'
            }`}
          />
        )}

        {/* Subbed-off or Subbed-in arrow badge */}
        {liveBadge?.subOutMinute && (
          <span className="absolute -bottom-1 -left-1.5 px-1 rounded-full bg-rose-600/95 text-white font-mono text-[7px] font-black shadow-sm z-20">
            🔻{liveBadge.subOutMinute}
          </span>
        )}
        {!liveBadge?.subOutMinute && liveBadge?.subInMinute && (
          <span
            title={`Masuk menggantikan pemain pada menit ${liveBadge.subInMinute}`}
            className="absolute -bottom-1 -left-1.5 px-1 rounded-full bg-emerald-500 text-slate-950 font-mono text-[7px] font-black shadow-sm z-20 border border-white/80"
          >
            🔼{liveBadge.subInMinute}
          </span>
        )}

        {/* Live Rating Pill */}
        {isVerifiedLineup && typeof liveRating === 'number' && liveRating > 0 && (
          <span
            className={`absolute -top-2.5 left-1/2 -translate-x-1/2 px-1 rounded text-[7.5px] font-mono font-black shadow-sm z-20 ${
              liveRating >= 8.0
                ? 'bg-emerald-500 text-slate-950'
                : liveRating >= 7.0
                ? 'bg-cyan-400 text-slate-950'
                : 'bg-amber-400 text-slate-950'
            }`}
          >
            {liveRating.toFixed(1)}
          </span>
        )}

        {/* Round Player Avatar Node - Clean Photo WITHOUT any text covering the face */}
        <div
          className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full ring-2 shadow-xl overflow-hidden bg-slate-900 group-hover:scale-110 group-hover:ring-cyan-300 transition-all flex items-center justify-center p-0.5 ${
            !liveBadge?.subOutMinute && liveBadge?.subInMinute
              ? 'ring-emerald-400'
              : 'ring-white/95 dark:ring-cyan-400/80'
          }`}
        >
          {!hasError ? (
            <img
              src={fullPlayer?.avatarUrl || getPlayerAvatar(fullPlayer?.name || pos.name)}
              alt={pos.name}
              className="w-full h-full object-contain select-none scale-[0.88] origin-bottom"
              onError={() => setHasError(true)}
              loading="lazy"
            />
          ) : (
            <span className="font-mono font-black text-[10px] text-white">
              #{pos.number}
            </span>
          )}
        </div>

        {/* Number Badge - Positioned outside on the bottom-right corner */}
        <span className="absolute -bottom-1 -right-1 bg-blue-700 text-white font-mono text-[8.5px] font-black px-1.5 py-0.2 rounded-full border border-white dark:border-slate-800 shadow-sm leading-tight">
          {pos.number}
        </span>
      </div>

      {/* Player Name Pill */}
      <span className="mt-1 px-1.5 py-0.5 rounded-md bg-black/80 backdrop-blur-xs text-[8.5px] sm:text-[9px] font-bold text-white shadow-md whitespace-nowrap tracking-tight group-hover:bg-blue-700 transition-colors max-w-[74px] truncate">
        {pos.name}
      </span>
    </div>
  );
}

// // REFACTOR: Komponen bersama 2D Formasi Real-Live setara FotMob/Sofascore (dipakai di Tab Laga & Tab Taktik agar zero duplikasi)
function LiveDualFormationPitch({
  currentFixture,
  opponentTeamName,
  opponentSquadData,
  opponentFormation,
  persibFormation,
  persibPositions,
  persibBench,
  opponentBench,
  taktikClashMode,
  players,
  matchScorers,
  onSelectPlayer,
  ballPos,
  isPro,
}: {
  currentFixture: MatchFixture;
  opponentTeamName: string;
  opponentSquadData: { startingXI: ClubPlayerProfile[]; substitutes: ClubPlayerProfile[] };
  opponentFormation: string;
  persibFormation: string;
  persibPositions: TacticalPlayerPos[];
  persibBench: Player[];
  opponentBench: ClubPlayerProfile[];
  taktikClashMode: 'dual' | 'persib' | 'opponent';
  players: Player[];
  matchScorers: Set<string>;
  onSelectPlayer: (player: Player) => void;
  ballPos?: { x: number; y: number };
  isPro: boolean;
}) {
  const [pitchViewMode, setPitchViewMode] = useState<'live' | 'starting'>('live');
  const isVerified = Boolean(currentFixture.lineupVerified);
  const statusLabel =
    currentFixture.lineupStatusLabel ||
    (isVerified
      ? 'Line-up Resmi Live (Sumber Kompetisi)'
      : currentFixture.status === 'LIVE'
      ? 'Sinkronisasi Starting XI Live...'
      : 'Proyeksi Taktikal Pra-Laga (Resmi ±60m Kick-off)');

  const findPersibPlayer = (name: string, num: number): Player | undefined =>
    players.find(
      (p) =>
        (num > 0 && p.number === num) ||
        pitchPlayerNameMatches(p.name, name)
    );

  // // REFACTOR: Sinkronisasi real-time pergantian pemain langsung ke node Formasi 2D kedua klub (Live XI <-> Starting XI)
  const persibSide: 'home' | 'away' = currentFixture.homeTeam.toUpperCase().includes('PERSIB')
    ? 'home'
    : 'away';
  const oppSide: 'home' | 'away' = persibSide === 'home' ? 'away' : 'home';

  const allSubEvents = useMemo(
    () =>
      (currentFixture.detailedEvents || [])
        .filter((e) => e.type === 'sub')
        .slice()
        .sort((a, b) => parsePitchEventMinute(a.minute) - parsePitchEventMinute(b.minute)),
    [currentFixture.detailedEvents]
  );

  const {
    renderedPersibPositions,
    renderedOpponentXI,
    renderedPersibBench,
    renderedOpponentBench,
    subbedOutPersibRows,
    subbedOutOppRows,
  } = useMemo(() => {
    const basePersibPos = persibPositions.map((p) => ({ ...p }));
    const baseOppXI = opponentSquadData.startingXI.map((o) => ({ ...o }));
    const basePersibBench = [...persibBench];
    const baseOppBench = [...opponentBench];

    if (pitchViewMode !== 'live' || allSubEvents.length === 0) {
      return {
        renderedPersibPositions: basePersibPos,
        renderedOpponentXI: baseOppXI,
        renderedPersibBench: basePersibBench,
        renderedOpponentBench: baseOppBench,
        subbedOutPersibRows: [] as Array<{ player: Player; minute: string; replacedBy: string }>,
        subbedOutOppRows: [] as Array<{ player: ClubPlayerProfile; minute: string; replacedBy: string }>,
      };
    }

    const subbedOutPersib: Array<{ player: Player; minute: string; replacedBy: string }> = [];
    const subbedOutOpp: Array<{ player: ClubPlayerProfile; minute: string; replacedBy: string }> = [];
    let activePersibBench = [...basePersibBench];
    let activeOppBench = [...baseOppBench];

    for (const ev of allSubEvents) {
      if (ev.team === persibSide) {
        const outIdx = basePersibPos.findIndex((slot) => {
          if (!ev.subOut) return false;
          if (pitchPlayerNameMatches(slot.name, ev.subOut)) return true;
          const byNum =
            slot.number > 0 ? players.find((p) => p.number === slot.number) : undefined;
          return byNum ? pitchPlayerNameMatches(byNum.name, ev.subOut) : false;
        });
        if (outIdx >= 0) {
          const outSlot = basePersibPos[outIdx];
          const outgoingFull =
            players.find(
              (p) =>
                (outSlot.number > 0 && p.number === outSlot.number) ||
                pitchPlayerNameMatches(p.name, outSlot.name)
            ) ||
            convertOpponentPlayerToPlayer(
              {
                id: outSlot.id,
                name: outSlot.name,
                number: outSlot.number,
                position: 'MF',
                nationality: 'Indonesia',
                marketValue: '-',
                fitnessPercentage: 90,
                keyStat: 'Pemain Laga',
                avatarUrl: getPlayerAvatar(outSlot.name),
                isStarting: true,
              },
              'PERSIB Bandung'
            );

          const benchMatch =
            activePersibBench.find((b) => pitchPlayerNameMatches(b.name, ev.player)) ||
            players.find((p) => pitchPlayerNameMatches(p.name, ev.player));
          const lineupSubMatch = currentFixture.persibLineup?.substitutes?.find((lp) =>
            pitchPlayerNameMatches(lp.name, ev.player)
          );

          const inNumber = benchMatch?.number ?? lineupSubMatch?.number ?? outSlot.number;
          const inFullName = benchMatch?.name || lineupSubMatch?.name || ev.player;
          const inShortName = inFullName.split(' ').slice(0, 2).join(' ');

          subbedOutPersib.push({
            player: outgoingFull,
            minute: ev.minute,
            replacedBy: inShortName,
          });

          basePersibPos[outIdx] = {
            ...outSlot,
            id: `subin-${outSlot.id}-${inNumber || ev.minute}`,
            name: inShortName,
            number: inNumber,
          };

          activePersibBench = activePersibBench.filter(
            (b) => !pitchPlayerNameMatches(b.name, ev.player)
          );
        }
      } else if (ev.team === oppSide) {
        const outIdx = baseOppXI.findIndex(
          (slot) => ev.subOut && pitchPlayerNameMatches(slot.name, ev.subOut)
        );
        if (outIdx >= 0) {
          const outOpp = baseOppXI[outIdx];
          const benchOpp =
            activeOppBench.find((b) => pitchPlayerNameMatches(b.name, ev.player)) ||
            opponentBench.find((b) => pitchPlayerNameMatches(b.name, ev.player));

          const inProfile: ClubPlayerProfile = benchOpp
            ? {
                ...benchOpp,
                pitchX: outOpp.pitchX,
                pitchY: outOpp.pitchY,
                isStarting: true,
              }
            : {
                id: `subin-opp-${outOpp.id}-${ev.minute}`,
                name: ev.player,
                number: outOpp.number,
                position: outOpp.position,
                nationality: outOpp.nationality || 'International',
                marketValue: '-',
                fitnessPercentage: 90,
                keyStat: 'Pemain Pengganti',
                avatarUrl: `https://ui-avatars.com/api/?name=${encodeURIComponent(
                  ev.player
                )}&background=dc2626&color=ffffff&bold=true`,
                pitchX: outOpp.pitchX,
                pitchY: outOpp.pitchY,
                isStarting: true,
              };

          subbedOutOpp.push({
            player: outOpp,
            minute: ev.minute,
            replacedBy: inProfile.name.split(' ').slice(0, 2).join(' '),
          });

          baseOppXI[outIdx] = inProfile;
          activeOppBench = activeOppBench.filter(
            (b) => !pitchPlayerNameMatches(b.name, ev.player)
          );
        }
      }
    }

    return {
      renderedPersibPositions: basePersibPos,
      renderedOpponentXI: baseOppXI,
      renderedPersibBench: activePersibBench,
      renderedOpponentBench: activeOppBench,
      subbedOutPersibRows: subbedOutPersib,
      subbedOutOppRows: subbedOutOpp,
    };
  }, [
    pitchViewMode,
    allSubEvents,
    persibPositions,
    opponentSquadData.startingXI,
    persibBench,
    opponentBench,
    persibSide,
    oppSide,
    players,
    currentFixture.persibLineup?.substitutes,
  ]);

  return (
    <div className="space-y-2.5">
      {/* Live Official Formation & Verification Banner */}
      <div
        className={`px-3 py-2 rounded-2xl border flex items-center justify-between gap-2 text-[10px] ${
          isPro ? 'bg-slate-900/80 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-800'
        }`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isVerified ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'
            }`}
          />
          <span className="font-extrabold truncate">{statusLabel}</span>
        </div>
        <div className="flex items-center gap-1.5 font-mono font-black shrink-0 text-[9.5px]">
          <span className="px-1.5 py-0.5 rounded bg-blue-600/15 text-blue-600 dark:text-cyan-300 border border-blue-500/25">
            PERSIB {persibFormation}
          </span>
          <span className="text-slate-400">vs</span>
          <span className="px-1.5 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-400 border border-red-500/25">
            {opponentFormation}
          </span>
        </div>
      </div>

      {/* Live On-Pitch vs Starting XI Switcher whenever match has substitutions */}
      {allSubEvents.length > 0 && (
        <div
          className={`px-2.5 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-[9.5px] ${
            isPro
              ? 'bg-emerald-950/25 border-emerald-500/30 text-emerald-200'
              : 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
          }`}
        >
          <span className="font-mono font-bold">
            🔄 {allSubEvents.length} Pergantian Pemain Tersinkron di Formasi 2D
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setPitchViewMode('live')}
              className={`px-2 py-0.5 rounded-full font-mono font-black transition-all ${
                pitchViewMode === 'live'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : isPro
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              Lapangan Live
            </button>
            <button
              type="button"
              onClick={() => setPitchViewMode('starting')}
              className={`px-2 py-0.5 rounded-full font-mono font-black transition-all ${
                pitchViewMode === 'starting'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : isPro
                  ? 'bg-slate-800 text-slate-300'
                  : 'bg-white text-slate-600 border border-slate-200'
              }`}
            >
              Starting XI Awal
            </button>
          </div>
        </div>
      )}

      {/* 2D Green Football Pitch Canvas */}
      <div className="relative w-full h-[520px] rounded-2xl bg-gradient-to-b from-emerald-950 via-emerald-800 to-emerald-950 border-2 border-emerald-500/50 overflow-hidden shadow-inner select-none">
        {/* Pitch Grass Stripes */}
        <div className="absolute inset-0 flex flex-col pointer-events-none opacity-20">
          <div className="flex-1 bg-white/5" />
          <div className="flex-1 bg-transparent" />
          <div className="flex-1 bg-white/5" />
          <div className="flex-1 bg-transparent" />
          <div className="flex-1 bg-white/5" />
          <div className="flex-1 bg-transparent" />
        </div>

        {/* Pitch White Markings */}
        <div className="absolute inset-2 border border-white/30 rounded-xl pointer-events-none" />
        <div className="absolute top-1/2 left-2 right-2 h-[1px] bg-white/30 pointer-events-none" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-20 h-20 rounded-full border border-white/30 pointer-events-none flex items-center justify-center">
          <div className="w-1.5 h-1.5 rounded-full bg-white/50" />
        </div>

        {/* Top Penalty Area (Opponent Box) */}
        <div className="absolute top-2 left-1/2 -translate-x-1/2 w-44 h-20 border-b border-x border-white/30 pointer-events-none">
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-20 h-8 border-b border-x border-white/30" />
        </div>

        {/* Bottom Penalty Area (Persib Box) */}
        <div className="absolute bottom-2 left-1/2 -translate-x-1/2 w-44 h-20 border-t border-x border-white/30 pointer-events-none">
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-20 h-8 border-t border-x border-white/30" />
        </div>

        {/* Team Formation Watermarks */}
        <div className="absolute top-3 left-3 px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-xs border border-white/10 text-[9px] font-mono font-bold text-white/80 tracking-wider uppercase max-w-[165px] truncate pointer-events-none z-0">
          {opponentTeamName} ({opponentFormation})
        </div>
        <div className="absolute bottom-3 right-3 px-2 py-0.5 rounded-md bg-black/55 backdrop-blur-xs border border-cyan-400/25 text-[9px] font-mono font-bold text-cyan-300/85 tracking-wider uppercase max-w-[165px] truncate pointer-events-none z-0">
          PERSIB BANDUNG ({persibFormation})
        </div>

        {/* Center / Animated Ball */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 transition-all duration-700 ease-out z-20 pointer-events-none"
          style={{
            bottom: taktikClashMode === 'persib' && ballPos ? `${ballPos.x}%` : '50%',
            left: taktikClashMode === 'persib' && ballPos ? `${ballPos.y}%` : '50%',
          }}
        >
          <span className="inline-block text-base filter drop-shadow-md animate-bounce">
            ⚽
          </span>
        </div>

        {/* Opponent Starting XI Nodes (Otomatis diperbarui pergantian pemain saat Live XI aktif) */}
        {(taktikClashMode === 'dual' || taktikClashMode === 'opponent') &&
          renderedOpponentXI.map((opp) => {
            const oppAsPlayer = convertOpponentPlayerToPlayer(opp, opponentTeamName);
            const rawX = opp.pitchX !== undefined ? opp.pitchX : 75;
            const posY = opp.pitchY !== undefined ? opp.pitchY : 50;
            const posX =
              taktikClashMode === 'dual'
                ? Math.round(45 + ((rawX - 35) / 55) * 35)
                : Math.round(20 + ((rawX - 35) / 55) * 60);

            const oppHasScored = playerMatchesScorer(opp.name, matchScorers);
            const oppBadge = getLiveEventBadgeForPlayer(opp.name, currentFixture.detailedEvents);
            const oppGoals = oppBadge.goals > 0 ? oppBadge.goals : oppHasScored ? 1 : 0;
            const isSubbedInNow = Boolean(oppBadge.subInMinute && !oppBadge.subOutMinute);

            return (
              <div
                key={opp.id}
                onClick={() => onSelectPlayer(oppAsPlayer)}
                style={{ bottom: `${posX}%`, left: `${posY}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center cursor-pointer group z-10 hover:z-30 transition-all duration-700 active:scale-90"
              >
                <div className="relative">
                  {oppGoals > 0 && (
                    <span className="absolute -top-2 -left-1.5 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-black shadow-md z-20">
                      ⚽{oppGoals > 1 ? `×${oppGoals}` : ''}
                    </span>
                  )}
                  {(oppBadge.yellowCard || oppBadge.redCard) && (
                    <span
                      className={`absolute -top-2 -right-1.5 w-3 h-3.5 rounded-[2px] border border-white shadow-md z-20 ${
                        oppBadge.redCard ? 'bg-red-600' : 'bg-amber-400'
                      }`}
                    />
                  )}
                  {oppBadge.subOutMinute && (
                    <span className="absolute -bottom-1 -left-1.5 px-1 rounded-full bg-rose-600/95 text-white font-mono text-[7px] font-black shadow-sm z-20">
                      🔻{oppBadge.subOutMinute}
                    </span>
                  )}
                  {isSubbedInNow && (
                    <span className="absolute -bottom-1 -left-1.5 px-1 rounded-full bg-emerald-500 text-slate-950 font-mono text-[7px] font-black shadow-sm z-20 border border-white/80">
                      🔼{oppBadge.subInMinute}
                    </span>
                  )}
                  {isVerified && typeof opp.rating === 'number' && opp.rating > 0 && (
                    <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-1 rounded text-[7.5px] font-mono font-black bg-amber-400 text-slate-950 shadow-sm z-20">
                      {opp.rating.toFixed(1)}
                    </span>
                  )}
                  <div
                    className={`w-8 h-8 rounded-full border-2 overflow-hidden shadow-lg bg-slate-900 group-hover:scale-110 transition-transform ${
                      isSubbedInNow ? 'border-emerald-400' : 'border-red-500'
                    }`}
                  >
                    <img
                      src={opp.avatarUrl}
                      alt={opp.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(
                          opp.name
                        )}&background=dc2626&color=ffffff&bold=true`;
                      }}
                    />
                  </div>
                  <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white font-mono font-black text-[8px] flex items-center justify-center border border-white">
                    {opp.number}
                  </span>
                </div>
                <span className="mt-0.5 px-1.5 py-0.2 rounded bg-black/80 backdrop-blur-xs text-[8px] font-bold text-white whitespace-nowrap shadow-xs max-w-[72px] truncate">
                  {opp.name.split(' ').slice(0, 2).join(' ')}
                </span>
              </div>
            );
          })}

        {/* PERSIB Starting XI Nodes (Otomatis diperbarui pergantian pemain saat Live XI aktif) */}
        {(taktikClashMode === 'dual' || taktikClashMode === 'persib') &&
          renderedPersibPositions.map((pos) => {
            const fullPlayer = findPersibPlayer(pos.name, pos.number);
            // // REFACTOR: Gunakan nama penuh pemain untuk mencocokkan event gol, kartu, & badge pergantian
            const eventMatchName = fullPlayer?.name || pos.name;
            const hasScored = playerMatchesScorer(eventMatchName, matchScorers);
            const liveBadge = getLiveEventBadgeForPlayer(
              eventMatchName,
              currentFixture.detailedEvents
            );
            const matchedPersibProfile =
              currentFixture.persibLineup?.startingXI?.find(
                (lp) =>
                  (pos.number > 0 && lp.number === pos.number) ||
                  pitchPlayerNameMatches(lp.name, pos.name)
              ) ||
              currentFixture.persibLineup?.substitutes?.find(
                (lp) =>
                  (pos.number > 0 && lp.number === pos.number) ||
                  pitchPlayerNameMatches(lp.name, pos.name)
              );

            return (
              <TacticalPlayerNode
                key={pos.id}
                pos={pos}
                fullPlayer={fullPlayer}
                onSelectPlayer={onSelectPlayer}
                hasScored={hasScored}
                liveBadge={liveBadge}
                liveRating={matchedPersibProfile?.rating}
                isVerifiedLineup={isVerified}
              />
            );
          })}
      </div>

      {/* Live Bench / Substitutes Strip matching Sofascore/FotMob Match Lineup UX */}
      {(renderedPersibBench.length > 0 ||
        renderedOpponentBench.length > 0 ||
        subbedOutPersibRows.length > 0 ||
        subbedOutOppRows.length > 0) && (
        <div
          className={`p-3 rounded-2xl border space-y-2 ${
            isPro ? 'bg-slate-900/70 border-slate-800' : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-mono font-black uppercase text-slate-400">
            <span>🔁 Bangku Cadangan & Pergantian</span>
            <span>{isVerified ? 'Matchday Bench' : 'Rotasi Siap Turun'}</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px]">
            {(taktikClashMode === 'dual' || taktikClashMode === 'persib') &&
              (renderedPersibBench.length > 0 || subbedOutPersibRows.length > 0) && (
                <div className="space-y-1">
                  <div className="text-[9.5px] font-black text-blue-600 dark:text-cyan-400">
                    PERSIB Bandung ({renderedPersibBench.length + subbedOutPersibRows.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {subbedOutPersibRows.map((outRow, idx) => (
                      <button
                        key={`out-p-${outRow.player.id}-${idx}`}
                        type="button"
                        onClick={() => onSelectPlayer(outRow.player)}
                        className="px-2 py-0.5 rounded-lg border font-bold transition-all active:scale-95 flex items-center gap-1 bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300"
                      >
                        <span className="font-mono text-[9px]">#{outRow.player.number}</span>
                        <span>{outRow.player.name.split(' ').slice(0, 2).join(' ')}</span>
                        <span className="text-[8.5px] font-mono font-black">🔻{outRow.minute}</span>
                      </button>
                    ))}
                    {renderedPersibBench.slice(0, 9).map((sub) => {
                      const evB = getLiveEventBadgeForPlayer(sub.name, currentFixture.detailedEvents);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => onSelectPlayer(sub)}
                          className={`px-2 py-0.5 rounded-lg border font-bold transition-all active:scale-95 flex items-center gap-1 ${
                            evB.subInMinute
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                              : isPro
                              ? 'bg-slate-900 border-slate-800 text-slate-200'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <span className="font-mono text-[9px] text-blue-500">#{sub.number}</span>
                          <span>{sub.name.split(' ').slice(0, 2).join(' ')}</span>
                          {evB.subInMinute && (
                            <span className="text-[8.5px] font-mono font-black text-emerald-500">
                              🔼{evB.subInMinute}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

            {(taktikClashMode === 'dual' || taktikClashMode === 'opponent') &&
              (renderedOpponentBench.length > 0 || subbedOutOppRows.length > 0) && (
                <div className="space-y-1">
                  <div className="text-[9.5px] font-black text-red-500">
                    {opponentTeamName} ({renderedOpponentBench.length + subbedOutOppRows.length})
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {subbedOutOppRows.map((outRow, idx) => {
                      const subPlayer = convertOpponentPlayerToPlayer(
                        outRow.player,
                        opponentTeamName
                      );
                      return (
                        <button
                          key={`out-opp-${outRow.player.id}-${idx}`}
                          type="button"
                          onClick={() => onSelectPlayer(subPlayer)}
                          className="px-2 py-0.5 rounded-lg border font-bold transition-all active:scale-95 flex items-center gap-1 bg-rose-500/10 border-rose-500/35 text-rose-700 dark:text-rose-300"
                        >
                          <span className="font-mono text-[9px]">#{outRow.player.number}</span>
                          <span>{outRow.player.name.split(' ').slice(0, 2).join(' ')}</span>
                          <span className="text-[8.5px] font-mono font-black">
                            🔻{outRow.minute}
                          </span>
                        </button>
                      );
                    })}
                    {renderedOpponentBench.slice(0, 9).map((sub) => {
                      const subPlayer = convertOpponentPlayerToPlayer(sub, opponentTeamName);
                      const evB = getLiveEventBadgeForPlayer(sub.name, currentFixture.detailedEvents);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() => onSelectPlayer(subPlayer)}
                          className={`px-2 py-0.5 rounded-lg border font-bold transition-all active:scale-95 flex items-center gap-1 ${
                            evB.subInMinute
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                              : isPro
                              ? 'bg-slate-900 border-slate-800 text-slate-200'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          <span className="font-mono text-[9px] text-red-500">#{sub.number}</span>
                          <span>{sub.name.split(' ').slice(0, 2).join(' ')}</span>
                          {evB.subInMinute && (
                            <span className="text-[8.5px] font-mono font-black text-emerald-500">
                              🔼{evB.subInMinute}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
          </div>
        </div>
      )}
    </div>
  );
}

export function MatchCenter() {
  const {
    mode,
    activeTournament,
    setActiveTournament,
    fixtures,
    liga1Standings,
    aclStandings,
    shopeeCupStandings,
    players,
    setSelectedPlayer,
    tacticalPlaybook,
    activeTacticalStep,
    setActiveTacticalStep,
    isTacticsPlaying,
    setIsTacticsPlaying,
    topScorers,
    videoPopupConfig,
    setActiveGoalVideo,
  } = useClubTracker();
  const isPro = mode === 'pro';
  const activeTopScorers = topScorers || TOP_SCORERS_2026_2027;

  // Sub-Page Navigation Tabs: Laga (featured), Jadwal (schedule), Klasemen (standings), Taktik (lineup), Top Skor (scorers)
  const [matchViewTab, setMatchViewTab] = useState<'featured' | 'schedule' | 'standings' | 'lineup' | 'scorers'>('featured');
  const [scorerTournamentFilter, setScorerTournamentFilter] = useState<'liga1' | 'acl2' | 'shopee'>('liga1');
  const [scorerScopeFilter, setScorerScopeFilter] = useState<'all' | 'persib'>('all');
  // REFACTOR: Decouple from hardcoded 'l1-p8' string. Null allows dynamic auto-selection of active/latest match
  const [selectedFixtureId, setSelectedFixtureId] = useState<string | null>(null);
  const [scheduleFilter, setScheduleFilter] = useState<'all' | 'upcoming' | 'finished'>('all');
  // Minimize & Density controls to prevent mobile scrolling fatigue
  const [isScheduleMinimized, setIsScheduleMinimized] = useState<boolean>(true);
  const [scheduleViewDensity, setScheduleViewDensity] = useState<'compact' | 'full'>('full');
  const [isStandingsMinimized, setIsStandingsMinimized] = useState<boolean>(true);
  // REFACTOR: AAA-grade expanded match center tabs with minimalist chronological timeline filter (all/goal/card/sub)
  const [heroDetailTab, setHeroDetailTab] = useState<'events' | 'lineups' | 'duels' | 'pitch' | 'stats' | 'highlights'>('events');
  const [timelineFilter, setTimelineFilter] = useState<'all' | 'goal' | 'card' | 'sub'>('all');
  const [selectedClubForIntel, setSelectedClubForIntel] = useState<string | null>(null);
  const [selectedMomentumIdx, setSelectedMomentumIdx] = useState<number | null>(null);
  const [heroLineupFilter, setHeroLineupFilter] = useState<'all' | 'persib' | 'opponent'>('all');
  const [taktikClashMode, setTaktikClashMode] = useState<'dual' | 'persib' | 'opponent'>('dual');

  // REFACTOR: Support watch, youtu.be, embed, and YouTube Shorts URLs cleanly
  const extractYouTubeId = (urlOrId?: string): string | null => {
    if (!urlOrId) return null;
    if (/^[a-zA-Z0-9_-]{11}$/.test(urlOrId)) return urlOrId;
    const match = urlOrId.match(/(?:watch\?v=|youtu\.be\/|embed\/|shorts\/)([a-zA-Z0-9_-]{11})/);
    return match ? match[1] : null;
  };

  // REFACTOR: Open Goal Video strictly from real official YouTube match clips/highlights (no dummy MP4 showcase fallbacks)
  const handleOpenGoalVideo = (
    event: {
      player: string;
      minute: string;
      detail?: string;
      videoUrl?: string;
      youtubeId?: string;
      youtubeUrl?: string;
      youtubeShortsId?: string;
      youtubeShortsUrl?: string;
      type?: string;
    },
    fixture: MatchFixture
  ) => {
    // Priority 1: Direct official YouTube Shorts clip for the goal action
    let resolvedShortsId = event.youtubeShortsId || extractYouTubeId(event.youtubeShortsUrl);

    if (!resolvedShortsId) {
      const p = event.player.toLowerCase();
      if (fixture.id === 'l1-p11') {
        if (p.includes('beckham')) resolvedShortsId = '0Xn6zZ_CU1o';
        else if (p.includes('hokky') && event.minute.includes('45')) resolvedShortsId = 'oyzjq_fDMzk';
        else if (p.includes('hokky')) resolvedShortsId = 'ApqZOuw2h1g';
      } else if (fixture.id === 'l1-p10') {
        if (p.includes('peralta')) resolvedShortsId = '1GtEF6MxOu4';
        else if (p.includes('menalo')) resolvedShortsId = 'e8KmTBP291U';
      } else if (fixture.id === 'acl2-26-md5') {
        if (p.includes('peralta')) resolvedShortsId = '8k-Xx7Q7MaI';
        else if (p.includes('menalo')) resolvedShortsId = 'opDMTfAyPJI';
        else if (p.includes('beckham')) resolvedShortsId = 'ktL3ez0Ev5E';
      }
    }

    const fullHighlightYtId =
      fixture.youtubeHighlightId || extractYouTubeId(fixture.videoHighlightUrl) || undefined;

    // Priority 2: Explicit YouTube video ID or official match highlight YouTube ID
    const resolvedYtId =
      resolvedShortsId ||
      event.youtubeId ||
      extractYouTubeId(event.youtubeUrl) ||
      fullHighlightYtId;

    // Only keep explicit event-level videoUrl; NEVER fall back to dummy player intro MP4 clips
    const explicitEventVideoUrl = event.videoUrl;
    const isShorts = Boolean(resolvedShortsId);
    const safeMatchHighlightUrl =
      fixture.videoHighlightUrl && !fixture.videoHighlightUrl.includes('/results?search_query=')
        ? fixture.videoHighlightUrl
        : undefined;
    const externalUrl = resolvedShortsId
      ? `https://www.youtube.com/shorts/${resolvedShortsId}`
      : resolvedYtId
      ? `https://www.youtube.com/watch?v=${resolvedYtId}`
      : safeMatchHighlightUrl;

    const preferredVideoType: 'youtube' | 'mp4' =
      videoPopupConfig.defaultSource === 'mp4' && explicitEventVideoUrl && !resolvedYtId
        ? 'mp4'
        : resolvedYtId
        ? 'youtube'
        : explicitEventVideoUrl
        ? 'mp4'
        : 'youtube';

    setActiveGoalVideo({
      title: `Gol ${event.player} (${event.minute})`,
      videoType: preferredVideoType,
      isShorts,
      youtubeId: resolvedYtId || undefined,
      fullHighlightYoutubeId: fullHighlightYtId,
      videoUrl: explicitEventVideoUrl,
      scorer: event.player,
      minute: event.minute,
      detail: event.detail,
      matchTitle: `${fixture.homeTeam} vs ${fixture.awayTeam} (${fixture.roundOrWeek})`,
      externalHighlightUrl: externalUrl,
    });
  };

  const handleOpenMatchHighlight = (fixture: MatchFixture) => {
    let resolvedYtId = fixture.youtubeHighlightId || extractYouTubeId(fixture.videoHighlightUrl);
    if (!resolvedYtId) {
      if (fixture.id === 'l1-p11') resolvedYtId = 'yPAPpgDf6y4';
      else if (fixture.id === 'l1-p10') resolvedYtId = 'sjFspPvdz68';
      else if (fixture.id === 'acl2-26-md5') resolvedYtId = 'GNryrK9C_vQ';
    }

    const safeHighlightUrl =
      fixture.videoHighlightUrl && !fixture.videoHighlightUrl.includes('/results?search_query=')
        ? fixture.videoHighlightUrl
        : undefined;
    const externalUrl = resolvedYtId
      ? `https://www.youtube.com/watch?v=${resolvedYtId}`
      : safeHighlightUrl;

    setActiveGoalVideo({
      title: `Highlight: ${fixture.homeTeam} vs ${fixture.awayTeam}`,
      videoType: 'youtube',
      isShorts: false,
      youtubeId: resolvedYtId || undefined,
      fullHighlightYoutubeId: resolvedYtId || undefined,
      scorer: fixture.scorers?.[0] || 'PERSIB',
      minute: 'FT',
      detail: fixture.highlights?.[0] || 'Tayangan ulang aksi pertandingan resmi',
      matchTitle: `${fixture.homeTeam} vs ${fixture.awayTeam} (${fixture.roundOrWeek})`,
      externalHighlightUrl: externalUrl,
    });
  };

  // Auto-play tactical transition loop
  useEffect(() => {
    if (!isTacticsPlaying) return;
    const interval = setInterval(() => {
      setActiveTacticalStep(activeTacticalStep >= 3 ? 1 : activeTacticalStep + 1);
    }, 3500);
    return () => clearInterval(interval);
  }, [isTacticsPlaying, activeTacticalStep, setActiveTacticalStep]);

  const currentTacticalPhase =
    (tacticalPlaybook && tacticalPlaybook.find((s) => s.step === activeTacticalStep)) ||
    (tacticalPlaybook && tacticalPlaybook[0]) || {
      step: 1,
      label: 'Fase 1: Double Pivot Build-up (Haye & Klok Maestro)',
      description: 'Thom Haye turun menjemput bola di antara bek tengah Mutombo & Matricardi.',
      ballPos: { x: 34, y: 50 },
      playerPositions: [],
    };

  // REFACTOR: Memoize tournamentFixtures so React Compiler preserves downstream schedule memoization
  const tournamentFixtures = useMemo(
    () => fixtures.filter((f) => f.tournamentKey === activeTournament),
    [fixtures, activeTournament]
  );
  const globalTodayMatch = fixtures.find((f) => isFixtureTodayWib(f.date) || f.status === 'LIVE');
  const todayFixtureInTournament = tournamentFixtures.find((f) => isFixtureTodayWib(f.date) || f.status === 'LIVE');
  const latestFinishedInTournament = [...tournamentFixtures].reverse().find((f) => f.status === 'FINISHED');
  const nextScheduledInTournament = tournamentFixtures.find((f) => {
    if (f.status !== 'SCHEDULED') return false;
    if (isFixtureTodayWib(f.date)) return false;
    return isFixtureInFuture(f.date, f.time);
  });

  // Dynamic tournament-aware resolution: selected -> LIVE -> today's match -> latest finished -> next scheduled
  const currentFixture: MatchFixture =
    (selectedFixtureId ? tournamentFixtures.find((f: MatchFixture) => f.id === selectedFixtureId) : null) ||
    tournamentFixtures.find((f) => f.status === 'LIVE') ||
    todayFixtureInTournament ||
    latestFinishedInTournament ||
    nextScheduledInTournament ||
    tournamentFixtures[0] ||
    fixtures[0];

  const filteredSchedule = useMemo(() => {
    if (scheduleFilter === 'upcoming') {
      // Cross-competition chronological schedule of all upcoming/live matches
      return fixtures
        .filter((fix) => fix.status === 'SCHEDULED' || fix.status === 'LIVE')
        .sort((a, b) => {
          const da = parseIndonesianFixtureDate(a.date, a.time)?.getTime() ?? Number.MAX_SAFE_INTEGER;
          const db = parseIndonesianFixtureDate(b.date, b.time)?.getTime() ?? Number.MAX_SAFE_INTEGER;
          return da - db;
        });
    }
    if (scheduleFilter === 'finished') {
      return tournamentFixtures.filter((fix) => fix.status === 'FINISHED');
    }
    return tournamentFixtures;
  }, [fixtures, tournamentFixtures, scheduleFilter]);

  // Dynamic minimized slice centering around active match or showing full chronological upcoming calendar
  const displayedSchedule = React.useMemo(() => {
    if (!isScheduleMinimized || scheduleFilter === 'upcoming') {
      return filteredSchedule;
    }
    if (scheduleFilter === 'all') {
      const activeIdx = filteredSchedule.findIndex((f) => f.id === currentFixture.id);
      if (activeIdx !== -1) {
        const start = Math.max(0, activeIdx - 2);
        return filteredSchedule.slice(start, start + 6);
      }
      return filteredSchedule.slice(0, 6);
    }
    if (scheduleFilter === 'finished') {
      return filteredSchedule.slice(-5);
    }
    return filteredSchedule.slice(0, 6);
  }, [filteredSchedule, isScheduleMinimized, scheduleFilter, currentFixture.id]);

  const {
    startingXI,
    substitutes,
    unavailablePlayers,
    promotedStarterIds,
    suspendedReplacementsMap,
    availabilityById,
  } = useMemo(() => {
    const matchEligibleRoster = players.filter((p: Player) => p.category !== 'women');
    const baseStarters = matchEligibleRoster.filter((p: Player) => p.squadRole === 'starting');
    const baseSubs = matchEligibleRoster.filter((p: Player) => p.squadRole === 'substitute');
    const baseReserves = matchEligibleRoster.filter(
      (p: Player) => p.squadRole !== 'starting' && p.squadRole !== 'substitute'
    );

    const avMap = new Map<string, PlayerFixtureAvailability>();
    for (const p of matchEligibleRoster) {
      avMap.set(p.id, getPlayerFixtureAvailability(p, currentFixture, fixtures));
    }

    const unavailable: Array<{
      player: Player;
      reason: string;
      badgeText: string;
    }> = [];
    const eligibleStarters: Player[] = [];
    const suspendedStarters: Player[] = [];

    for (const p of baseStarters) {
      const avail = avMap.get(p.id);
      if (avail && !avail.eligible) {
        unavailable.push({
          player: p,
          reason: avail.reason || 'Absen / Skorsing Resmi Laga Ini',
          badgeText: avail.badgeText || '🟥 Skorsing Resmi',
        });
        suspendedStarters.push(p);
      } else {
        eligibleStarters.push(p);
      }
    }

    const eligibleSubsPool: Player[] = [];
    for (const p of baseSubs) {
      const avail = avMap.get(p.id);
      if (avail && !avail.eligible) {
        unavailable.push({
          player: p,
          reason: avail.reason || 'Absen / Skorsing Resmi Laga Ini',
          badgeText: avail.badgeText || '🟥 Skorsing Resmi',
        });
      } else {
        eligibleSubsPool.push(p);
      }
    }

    const replacementMap = new Map<number, Player>();
    const usedSubIds = new Set<string>();
    const promotedIds = new Set<string>();

    for (const missingStarter of suspendedStarters) {
      const candidate =
        eligibleSubsPool.find(
          (sub) =>
            !usedSubIds.has(sub.id) &&
            sub.position === missingStarter.position &&
            sub.id.includes('beckham')
        ) ||
        eligibleSubsPool.find(
          (sub) => !usedSubIds.has(sub.id) && sub.position === missingStarter.position
        ) ||
        eligibleSubsPool.find((sub) => !usedSubIds.has(sub.id) && sub.position !== 'GK') ||
        baseReserves.find((res) => {
          const av = avMap.get(res.id);
          return (!av || av.eligible) && res.position === missingStarter.position;
        });

      if (candidate) {
        usedSubIds.add(candidate.id);
        promotedIds.add(candidate.id);
        eligibleStarters.push(candidate);
        replacementMap.set(missingStarter.number, candidate);
      }
    }

    const remainingSubs = eligibleSubsPool.filter((p) => !usedSubIds.has(p.id));

    return {
      startingXI: eligibleStarters,
      substitutes: remainingSubs,
      unavailablePlayers: unavailable,
      promotedStarterIds: promotedIds,
      suspendedReplacementsMap: replacementMap,
      availabilityById: avMap,
    };
  }, [players, currentFixture, fixtures]);
  const persibStanding = liga1Standings.find((r) => r.isPersib || r.team.toLowerCase().includes('persib'));
  const persibAclTeam = aclStandings.find((t) => t.isPersib || t.name.toLowerCase().includes('persib'));
  const persibShopeeIdx = shopeeCupStandings.findIndex((t) => t.isPersib || t.name.toLowerCase().includes('persib'));
  const persibShopeeTeam = persibShopeeIdx >= 0 ? shopeeCupStandings[persibShopeeIdx] : undefined;
  const persibShopeeRank = persibShopeeIdx >= 0 ? persibShopeeIdx + 1 : 1;

  // REFACTOR: Opponent squad, tactical duels, and dual formation telemetry
  const isPersibHome = currentFixture.homeTeam.toUpperCase().includes('PERSIB');
  const opponentTeamName = isPersibHome ? currentFixture.awayTeam : currentFixture.homeTeam;
  const opponentLogo = isPersibHome ? currentFixture.awayLogo : currentFixture.homeLogo;
  const opponentSquadData = currentFixture.opponentSquad || getOpponentSquad(opponentTeamName);
  const opponentProfile = getClubProfile(opponentTeamName);
  // // REFACTOR: Prioritaskan susunan 11 pemain & formasi resmi real-time (FotMob / Match Center) jika sudah rilis
  const hasOfficialPersibXI = Boolean(
    currentFixture.persibLineup?.startingXI && currentFixture.persibLineup.startingXI.length === 11
  );
  const resolvedPersibFormation = currentFixture.persibFormation || '4-2-3-1';
  const resolvedOpponentFormation =
    currentFixture.opponentFormation || opponentProfile.preferredFormation;
  const resolvedPersibPitchPositions: TacticalPlayerPos[] = useMemo(() => {
    if (hasOfficialPersibXI && currentFixture.persibLineup?.startingXI) {
      return currentFixture.persibLineup.startingXI.map((lp, idx) => {
        const baseFallback =
          DEFAULT_PERSIB_PITCH_LINEUP[idx] || { id: lp.id, name: lp.name, number: lp.number, x: 25, y: 50 };
        return {
          id: `live-${lp.id}-${idx}`,
          name: lp.name.split(' ').slice(0, 2).join(' '),
          number: lp.number,
          x: typeof lp.pitchX === 'number' ? lp.pitchX : baseFallback.x,
          y: typeof lp.pitchY === 'number' ? lp.pitchY : baseFallback.y,
        };
      });
    }
    return resolvePitchPositionsForFixture(
      currentTacticalPhase.playerPositions,
      suspendedReplacementsMap
    );
  }, [hasOfficialPersibXI, currentFixture.persibLineup, currentTacticalPhase.playerPositions, suspendedReplacementsMap]);

  const displayedPersibXI: Player[] = useMemo(() => {
    if (hasOfficialPersibXI && currentFixture.persibLineup?.startingXI) {
      return currentFixture.persibLineup.startingXI.map((lp) => {
        const matched = players.find(
          (p) =>
            p.number === lp.number ||
            p.name.toLowerCase() === lp.name.toLowerCase() ||
            lp.name.toLowerCase().includes(p.name.toLowerCase())
        );
        return matched || convertOpponentPlayerToPlayer(lp, 'PERSIB Bandung');
      });
    }
    return startingXI;
  }, [hasOfficialPersibXI, currentFixture.persibLineup, players, startingXI]);

  const displayedPersibSubs: Player[] = useMemo(() => {
    if (hasOfficialPersibXI && currentFixture.persibLineup?.substitutes?.length) {
      return currentFixture.persibLineup.substitutes.map((lp) => {
        const matched = players.find(
          (p) =>
            p.number === lp.number ||
            p.name.toLowerCase() === lp.name.toLowerCase() ||
            lp.name.toLowerCase().includes(p.name.toLowerCase())
        );
        return matched || convertOpponentPlayerToPlayer(lp, 'PERSIB Bandung');
      });
    }
    return substitutes;
  }, [hasOfficialPersibXI, currentFixture.persibLineup, players, substitutes]);

  // Dynamic set of goal scorers in active match for 2D tactical pitch highlight
  const matchScorers = useMemo(() => {
    const list = new Set<string>();
    if (currentFixture.detailedEvents) {
      for (const ev of currentFixture.detailedEvents) {
        if (ev.type === 'goal' && ev.player) {
          list.add(ev.player.toLowerCase().trim());
        }
      }
    }
    return list;
  }, [currentFixture.detailedEvents]);

  const activeTacticalDuels: TacticalDuelMatchup[] =
    currentFixture.tacticalDuels && currentFixture.tacticalDuels.length > 0
      ? currentFixture.tacticalDuels
      : [
          {
            id: 'duel-default-1',
            title: 'Pertarungan Maestro Lini Tengah',
            zone: 'Central Midfield Zone',
            persibPlayer: {
              name: 'Thom Haye',
              number: 33,
              position: 'MF (DMF)',
              rating: 9.2,
              avatarUrl: getPlayerAvatar('Thom Haye'),
            },
            opponentPlayer: {
              name: opponentSquadData.startingXI[5]?.name || opponentSquadData.startingXI[0]?.name || 'Gelandang Lawan',
              number: opponentSquadData.startingXI[5]?.number || 8,
              position: opponentSquadData.startingXI[5]?.position || 'MF',
              rating: 8.5,
              avatarUrl: opponentSquadData.startingXI[5]?.avatarUrl,
            },
            keyInsight: 'Pertarungan penguasaan tempo dan progresi bola ke sepertiga akhir pertahanan lawan.',
            winProbability: [62, 38],
          },
          {
            id: 'duel-default-2',
            title: 'Duel Benteng Udara vs Ujung Tombak',
            zone: 'Central Defensive Box',
            persibPlayer: {
              name: 'Patricio Matricardi',
              number: 48,
              position: 'DF (CB)',
              rating: 8.7,
              avatarUrl: getPlayerAvatar('Patricio Matricardi'),
            },
            opponentPlayer: {
              name: opponentSquadData.startingXI[9]?.name || 'Striker Lawan',
              number: opponentSquadData.startingXI[9]?.number || 9,
              position: opponentSquadData.startingXI[9]?.position || 'CF',
              rating: 8.8,
              avatarUrl: opponentSquadData.startingXI[9]?.avatarUrl,
            },
            keyInsight: 'Duel fisik kotak penalti untuk menetralisir crossing udara dan bola liar secepat mungkin.',
            winProbability: [59, 41],
          },
        ];

  return (
    <div className="space-y-4">
      {/* 1. Header Info & Competition Pill Switcher */}
      <div className="pt-0.5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <h2 className={`text-base sm:text-lg font-black tracking-tight uppercase ${isPro ? 'text-white' : 'text-slate-950'}`}>
              {activeTournament === 'shopee_cup'
                ? 'Shopee Cup'
                : activeTournament === 'acl2'
                ? 'ACL Two'
                : 'BRI Liga 1'}
            </h2>
            <span className="text-[9px] font-mono font-extrabold px-1.5 py-0.2 rounded bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-cyan-300">
              2026/27
            </span>
          </div>

          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
            {activeTournament === 'shopee_cup'
              ? persibShopeeRank === 1
                ? 'Puncak Grup B'
                : `Peringkat #${persibShopeeRank} Grup B`
              : activeTournament === 'acl2'
              ? 'Juara Grup E'
              : `Peringkat #${persibStanding?.rank || 6}`}
          </span>
        </div>

        {/* Competition Selector (Responsive 3-Column Grid - Zero Text Clipping) */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => {
              setActiveTournament('liga1');
              // // REFACTOR: Sinkronkan filter Top Skor & reset seleksi antarkompetisi saat berpindah turnamen
              setScorerTournamentFilter('liga1');
              setSelectedClubForIntel(null);
              setSelectedMomentumIdx(null);
              setSelectedFixtureId(null);
            }}
            className={`py-2 px-1 rounded-xl text-xs font-black tracking-tight transition-all text-center ${
              activeTournament === 'liga1'
                ? isPro
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-blue-700 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Liga 1
          </button>

          <button
            onClick={() => {
              setActiveTournament('acl2');
              setScorerTournamentFilter('acl2');
              setSelectedClubForIntel(null);
              setSelectedMomentumIdx(null);
              setSelectedFixtureId(null);
            }}
            className={`py-2 px-1 rounded-xl text-xs font-black tracking-tight transition-all text-center flex items-center justify-center gap-1 ${
              activeTournament === 'acl2'
                ? isPro
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-blue-700 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>ACL Two</span>
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
          </button>

          <button
            onClick={() => {
              setActiveTournament('shopee_cup');
              setScorerTournamentFilter('shopee');
              setSelectedClubForIntel(null);
              setSelectedMomentumIdx(null);
              setSelectedFixtureId(null);
            }}
            className={`py-2 px-1 rounded-xl text-xs font-black tracking-tight transition-all text-center flex items-center justify-center gap-1 ${
              activeTournament === 'shopee_cup'
                ? isPro
                  ? 'bg-gradient-to-r from-orange-500 to-amber-500 text-white shadow-md'
                  : 'bg-gradient-to-r from-orange-600 to-amber-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <span>Shopee Cup</span>
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
          </button>
        </div>

        {/* Real-time Matchday Quick-Jump Alert when a match is active/today in another tournament */}
        {globalTodayMatch && globalTodayMatch.tournamentKey !== activeTournament && (
          <button
            type="button"
            onClick={() => {
              setActiveTournament(globalTodayMatch.tournamentKey);
              setSelectedFixtureId(globalTodayMatch.id);
            }}
            className="w-full mt-2 p-2 rounded-xl bg-blue-600/10 hover:bg-blue-600/20 border border-blue-500/30 flex items-center justify-between text-left transition-all active:scale-98"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="relative flex h-2 w-2 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2 w-2 bg-red-500"></span>
              </span>
              <span className="text-[10px] font-bold text-slate-800 dark:text-slate-200 truncate">
                Laga Hari Ini ({globalTodayMatch.tournamentKey.toUpperCase()}): {globalTodayMatch.homeTeam} vs {globalTodayMatch.awayTeam} ({globalTodayMatch.time})
              </span>
            </div>
            <span className="text-[10px] font-bold text-blue-600 dark:text-cyan-400 shrink-0 flex items-center">
              Lihat <ChevronRight className="w-3 h-3" />
            </span>
          </button>
        )}
      </div>

      {/* 2. Structured Sub-Page Navigation Tabs (5-Column Responsive Grid - Zero Truncation Mobile) */}
      <div
        className={`p-1 rounded-2xl border grid grid-cols-5 gap-0.5 sm:gap-1 text-xs font-bold ${
          isPro
            ? 'bg-[#121620] border-slate-800 text-slate-400'
            : 'bg-white border-slate-200 text-slate-600 shadow-xs'
        }`}
      >
        <button
          onClick={() => setMatchViewTab('featured')}
          className={`py-1.5 sm:py-2 px-0.5 sm:px-1 rounded-xl transition-all text-center flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
            matchViewTab === 'featured'
              ? isPro
                ? 'bg-slate-800 text-cyan-300 shadow-sm'
                : 'bg-blue-50 text-blue-900 shadow-xs'
              : 'hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Trophy className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[9.5px] sm:text-[11px] font-extrabold tracking-tight leading-none">Laga</span>
        </button>

        <button
          onClick={() => setMatchViewTab('schedule')}
          className={`py-1.5 sm:py-2 px-0.5 sm:px-1 rounded-xl transition-all text-center flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
            matchViewTab === 'schedule'
              ? isPro
                ? 'bg-slate-800 text-cyan-300 shadow-sm'
                : 'bg-blue-50 text-blue-900 shadow-xs'
              : 'hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[9.5px] sm:text-[11px] font-extrabold tracking-tight leading-none">Jadwal</span>
        </button>

        <button
          onClick={() => {
            setMatchViewTab('standings');
            setSelectedClubForIntel(null);
          }}
          className={`py-1.5 sm:py-2 px-0.5 sm:px-1 rounded-xl transition-all text-center flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
            matchViewTab === 'standings'
              ? isPro
                ? 'bg-slate-800 text-cyan-300 shadow-sm'
                : 'bg-blue-50 text-blue-900 shadow-xs'
              : 'hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <BarChart2 className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[9.5px] sm:text-[11px] font-extrabold tracking-tight leading-none">Klasemen</span>
        </button>

        <button
          onClick={() => setMatchViewTab('lineup')}
          className={`py-1.5 sm:py-2 px-0.5 sm:px-1 rounded-xl transition-all text-center flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
            matchViewTab === 'lineup'
              ? isPro
                ? 'bg-slate-800 text-cyan-300 shadow-sm'
                : 'bg-blue-50 text-blue-900 shadow-xs'
              : 'hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Users className="w-3.5 h-3.5 shrink-0" />
          <span className="text-[9.5px] sm:text-[11px] font-extrabold tracking-tight leading-none">Taktik</span>
        </button>

        <button
          onClick={() => setMatchViewTab('scorers')}
          className={`py-1.5 sm:py-2 px-0.5 sm:px-1 rounded-xl transition-all text-center flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1 ${
            matchViewTab === 'scorers'
              ? isPro
                ? 'bg-slate-800 text-cyan-300 shadow-sm'
                : 'bg-blue-50 text-blue-900 shadow-xs'
              : 'hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Flame className="w-3.5 h-3.5 shrink-0 text-amber-500" />
          <span className="text-[9.5px] sm:text-[11px] font-extrabold tracking-tight leading-none">Top Skor</span>
        </button>
      </div>

      {/* 3. Sub-Page Tab 1: Featured Match Detail (Bi-Tone Hero Card) */}
      {matchViewTab === 'featured' && (
        <div className="space-y-4">
          {/* Multi-match selector pills if tournament has multiple matches */}
          {tournamentFixtures.length > 1 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {tournamentFixtures.map((fix: MatchFixture) => (
                <button
                  key={fix.id}
                  onClick={() => setSelectedFixtureId(fix.id)}
                  className={`px-3 py-1.5 rounded-full text-[10px] font-bold transition-all shrink-0 border flex items-center gap-1.5 ${
                    (selectedFixtureId ? selectedFixtureId === fix.id : currentFixture.id === fix.id)
                      ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-950 border-transparent shadow-xs'
                      : isPro
                      ? 'bg-[#121620] border-slate-800 text-slate-400'
                      : 'bg-white border-slate-200 text-slate-600'
                  }`}
                >
                  <ClubThumb name={fix.homeTeam} logoUrl={fix.homeLogo} />
                  <span className="text-[9px] opacity-60">vs</span>
                  <ClubThumb name={fix.awayTeam} logoUrl={fix.awayLogo} />
                  <span>{fix.roundOrWeek.split('(')[0].trim()}</span>
                </button>
              ))}
            </div>
          )}

          {/* Bi-Tone Match Hero Card */}
          <div
            className={`rounded-[32px] overflow-hidden border shadow-xl transition-all ${
              isPro
                ? 'bg-[#121620] border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.5)]'
                : 'bg-white border-slate-200 shadow-[0_12px_35px_rgba(0,0,0,0.06)]'
            }`}
          >
            {/* Top Half: Teams & Circular VS Badge */}
            <div
              className={`p-4 sm:p-6 pb-4 sm:pb-5 transition-colors ${
                isPro
                  ? 'bg-gradient-to-b from-[#181D2A] to-[#121620]'
                  : 'bg-gradient-to-b from-slate-50 to-white'
              }`}
            >
              <div className="flex items-start justify-between gap-2 text-[10px] font-bold uppercase tracking-wider mb-4">
                <span className="text-slate-400 font-mono text-[9px] sm:text-[10px] whitespace-nowrap shrink-0 mt-0.5">
                  {currentFixture.tournament}
                </span>
                {(() => {
                  const heroParsed = parseRoundAndExtra(currentFixture.roundOrWeek);
                  return (
                    <div className="flex flex-col items-end gap-1 min-w-0">
                      <span className="px-2.5 py-0.5 rounded-full bg-blue-100 text-blue-900 dark:bg-blue-950 dark:text-cyan-300 font-extrabold text-[9px] sm:text-[9.5px] whitespace-nowrap text-right">
                        {heroParsed.mainText}
                      </span>
                      {heroParsed.subBadge && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/25 font-black text-[8.5px] uppercase tracking-wider whitespace-nowrap">
                          🔥 {heroParsed.subBadge}
                        </span>
                      )}
                    </div>
                  );
                })()}
              </div>

              {(() => {
                const isStrictlyFuture = isFixtureInFuture(currentFixture.date, currentFixture.time);

                const isHeroLive =
                  !isStrictlyFuture &&
                  (currentFixture.status === 'LIVE' ||
                    (!['FINISHED', 'SCHEDULED'].includes(currentFixture.status) &&
                      (currentFixture.roundOrWeek.toLowerCase().includes('live') ||
                        currentFixture.time?.includes("'") ||
                        currentFixture.time?.toLowerCase().includes('ht') ||
                        currentFixture.time?.toLowerCase().includes('jeda') ||
                        currentFixture.time?.toLowerCase().includes('babak'))));

                const isHeroFinished =
                  !isStrictlyFuture &&
                  (currentFixture.status === 'FINISHED' ||
                    (currentFixture.status !== 'SCHEDULED' &&
                      (currentFixture.time?.toLowerCase().includes('ft') ||
                        currentFixture.time?.toLowerCase().includes('full time') ||
                        currentFixture.time?.toLowerCase().includes('selesai'))));

                const hasHeroScore =
                  !isStrictlyFuture &&
                  currentFixture.status !== 'SCHEDULED' &&
                  typeof currentFixture.homeScore === 'number' &&
                  typeof currentFixture.awayScore === 'number';

                const homeEvents =
                  currentFixture.detailedEvents?.filter(
                    (ev) => ev.team === 'home' && (ev.type === 'goal' || ev.type === 'red_card')
                  ) || [];

                const awayEvents =
                  currentFixture.detailedEvents?.filter(
                    (ev) => ev.team === 'away' && (ev.type === 'goal' || ev.type === 'red_card')
                  ) || [];

                const hasDetailedGoalOrCard = homeEvents.length > 0 || awayEvents.length > 0;
                const generalGoalEvents =
                  !hasDetailedGoalOrCard && currentFixture.events
                    ? currentFixture.events.filter((ev) => ev.type === 'goal' || ev.type === 'card')
                    : [];

                return (
                  <>
                    {/* // REFACTOR: Pastikan layout kartu skor mobile tetap simetris kiri=Tuan Rumah, kanan=Tim Tamu tanpa wrap berdesakan */}
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5 sm:gap-3">
                      {/* Home Team */}
                      <div className="flex flex-col items-center text-center min-w-0">
                        <ClubBadge
                          name={currentFixture.homeTeam}
                          logoUrl={currentFixture.homeLogo}
                          isPersib={currentFixture.homeTeam.includes('PERSIB')}
                          isPro={isPro}
                        />
                        <h4 className="font-black text-[11.5px] sm:text-sm mt-2 leading-tight break-words w-full">
                          {currentFixture.homeTeam}
                        </h4>
                        <span className="text-[9.5px] sm:text-[10px] text-slate-400 font-semibold mt-0.5">Tuan Rumah</span>
                      </div>

                      {/* Center: Live/Final Score or Circular VS Pill */}
                      <div className="flex flex-col items-center px-1 sm:px-2 shrink-0">
                        {isHeroLive ? (
                          <>
                            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[8.5px] font-black uppercase tracking-wider mb-1.5 shadow-sm">
                              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                              <span>LIVE</span>
                            </div>
                            <div
                              className={`px-3 sm:px-4 py-1.5 rounded-2xl flex items-center justify-center font-black text-xl sm:text-3xl font-mono tabular-nums shadow-md border whitespace-nowrap ${
                                isPro
                                  ? 'bg-[#0E1118] border-red-500/40 text-white'
                                  : 'bg-white border-red-200 text-slate-950'
                              }`}
                            >
                              {currentFixture.homeScore ?? 0}
                              <span className="mx-1.5 text-red-500 text-base sm:text-lg">:</span>
                              {currentFixture.awayScore ?? 0}
                            </div>
                            <span className="text-[10px] font-mono font-extrabold text-red-500 mt-1.5 uppercase whitespace-nowrap">
                              {currentFixture.time}
                            </span>
                          </>
                        ) : isHeroFinished || hasHeroScore ? (
                          <>
                            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-600 text-white text-[8.5px] font-black uppercase tracking-wider mb-1.5 shadow-sm">
                              <span>{isHeroFinished ? 'FULL TIME' : 'SKOR'}</span>
                            </div>
                            <div
                              className={`px-3 sm:px-4 py-1.5 rounded-2xl flex items-center justify-center font-black text-xl sm:text-3xl font-mono tabular-nums shadow-md border whitespace-nowrap ${
                                isPro
                                  ? 'bg-[#0E1118] border-slate-700 text-cyan-300'
                                  : 'bg-white border-slate-200 text-slate-950'
                              }`}
                            >
                              {currentFixture.homeScore ?? 0}
                              <span className="mx-1.5 text-blue-500 text-base sm:text-lg">:</span>
                              {currentFixture.awayScore ?? 0}
                            </div>
                            <span className="text-[9.5px] font-mono font-bold text-slate-400 mt-1 uppercase whitespace-nowrap">
                              {isHeroFinished ? 'Selesai' : currentFixture.time}
                            </span>
                          </>
                        ) : (
                          <>
                            <div
                              className={`w-10 h-10 rounded-full flex items-center justify-center font-black text-xs shadow-md border ${
                                isPro
                                  ? 'bg-[#0E1118] border-slate-700 text-cyan-300'
                                  : 'bg-white border-slate-200 text-slate-800'
                              }`}
                            >
                              VS
                            </div>
                            <span className="text-[9px] font-mono font-bold text-slate-400 mt-1 uppercase whitespace-nowrap">
                              {currentFixture.time}
                            </span>
                          </>
                        )}
                      </div>

                      {/* Away Team */}
                      <div className="flex flex-col items-center text-center min-w-0">
                        <ClubBadge
                          name={currentFixture.awayTeam}
                          logoUrl={currentFixture.awayLogo}
                          isPersib={currentFixture.awayTeam.includes('PERSIB')}
                          isPro={isPro}
                        />
                        <h4 className="font-black text-[11.5px] sm:text-sm mt-2 leading-tight break-words w-full">
                          {currentFixture.awayTeam}
                        </h4>
                        <span className="text-[9.5px] sm:text-[10px] text-slate-400 font-semibold mt-0.5">Tim Tamu</span>
                      </div>
                    </div>

                    {/* Goal Scorers & Cards Strip (when LIVE, FINISHED, or has scores/events) */}
                    {(isHeroLive || isHeroFinished || hasHeroScore) && (
                      <>
                        {hasDetailedGoalOrCard ? (
                          <div
                            className={`mt-4 pt-3 border-t grid grid-cols-2 gap-2 sm:gap-3 text-[10px] sm:text-[10.5px] ${
                              isPro ? 'border-slate-800/80 text-slate-300' : 'border-slate-200/80 text-slate-700'
                            }`}
                          >
                            <div className="space-y-1 text-left min-w-0">
                              {/* // REFACTOR: Hilangkan tombol Video pada card skor header karena tombol video sudah tersedia pada kartu Video Gol & Highlight Laga */}
                              {homeEvents.map((ev, idx) => (
                                <div key={idx} className="flex items-center gap-1.5 font-semibold leading-tight min-w-0">
                                  <span className="shrink-0">{ev.type === 'goal' ? '⚽' : '🟥'}</span>
                                  <span className="truncate">{ev.player}</span>
                                  <span className="font-mono text-[9.5px] text-blue-600 dark:text-cyan-400 font-bold shrink-0">
                                    {ev.minute}
                                  </span>
                                </div>
                              ))}
                            </div>
                            <div className="space-y-1 text-right min-w-0">
                              {awayEvents.map((ev, idx) => (
                                <div key={idx} className="flex items-center justify-end gap-1.5 font-semibold leading-tight min-w-0">
                                  <span className="font-mono text-[9.5px] text-rose-500 font-bold shrink-0">
                                    {ev.minute}
                                  </span>
                                  <span className="truncate">{ev.player}</span>
                                  <span className="shrink-0">{ev.type === 'goal' ? '⚽' : '🟥'}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ) : generalGoalEvents.length > 0 ? (
                          <div
                            className={`mt-4 pt-3 border-t space-y-1 text-[10.5px] ${
                              isPro ? 'border-slate-800/80 text-slate-300' : 'border-slate-200/80 text-slate-700'
                            }`}
                          >
                            {generalGoalEvents.map((ev, idx) => (
                              <div key={idx} className="flex items-center gap-1.5 font-semibold text-xs leading-tight">
                                <span className="shrink-0">{ev.type === 'goal' ? '⚽' : '🟨'}</span>
                                <span className="font-mono text-[9.5px] text-blue-500 font-bold shrink-0">{ev.minute}</span>
                                <span className="truncate flex-1">{ev.text}</span>
                              </div>
                            ))}
                          </div>
                        ) : currentFixture.scorers && currentFixture.scorers.length > 0 ? (
                          <div
                            className={`mt-4 pt-3 border-t flex flex-wrap items-center gap-2 text-[10.5px] ${
                              isPro ? 'border-slate-800/80 text-slate-300' : 'border-slate-200/80 text-slate-700'
                            }`}
                          >
                            <span className="font-bold text-slate-400 text-[10px]">⚽ Pencetak Gol:</span>
                            {currentFixture.scorers.map((sc: string, idx: number) => (
                              <span key={idx} className="px-2 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-cyan-400 font-bold text-[10px]">
                                {sc}
                              </span>
                            ))}
                          </div>
                        ) : null}
                      </>
                    )}
                  </>
                );
              })()}
            </div>

            {/* Bottom Half: Score / Time Display Dual-Tone Canvas */}
            <div
              className={`p-5 pt-4 border-t ${
                isPro
                  ? 'bg-[#0E1118] border-slate-800/80 text-white'
                  : 'bg-slate-50/80 border-slate-200 text-slate-950'
              }`}
            >
              <div className="flex items-center justify-between gap-2 pb-3.5 border-b border-slate-200 dark:border-slate-800/80">
                {(() => {
                  const isStrictlyFuture = isFixtureInFuture(currentFixture.date, currentFixture.time);

                  const isHeroLive =
                    !isStrictlyFuture &&
                    (currentFixture.status === 'LIVE' ||
                      (!['FINISHED', 'SCHEDULED'].includes(currentFixture.status) &&
                        (currentFixture.roundOrWeek.toLowerCase().includes('live') ||
                          currentFixture.time?.includes("'") ||
                          currentFixture.time?.toLowerCase().includes('ht') ||
                          currentFixture.time?.toLowerCase().includes('jeda') ||
                          currentFixture.time?.toLowerCase().includes('babak'))));

                  const isHeroFinished =
                    !isStrictlyFuture &&
                    (currentFixture.status === 'FINISHED' ||
                      (currentFixture.status !== 'SCHEDULED' &&
                        (currentFixture.time?.toLowerCase().includes('ft') ||
                          currentFixture.time?.toLowerCase().includes('full time') ||
                          currentFixture.time?.toLowerCase().includes('selesai'))));

                  const hasHeroScore =
                    !isStrictlyFuture &&
                    currentFixture.status !== 'SCHEDULED' &&
                    typeof currentFixture.homeScore === 'number' &&
                    typeof currentFixture.awayScore === 'number';

                  return (
                    <>
                      <div className="shrink-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider whitespace-nowrap">
                          {isHeroLive ? 'Skor Live' : isHeroFinished || hasHeroScore ? 'Skor Akhir' : 'Jadwal Kick-off'}
                        </span>
                        <div className="mt-0.5 whitespace-nowrap">
                          {isHeroLive ? (
                            <div className="flex items-baseline gap-2">
                              <span className="text-xl sm:text-2xl font-black font-mono text-red-500 dark:text-red-400 tabular-nums">
                                {currentFixture.homeScore ?? 0} : {currentFixture.awayScore ?? 0}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 font-semibold">
                                • {currentFixture.time}
                              </span>
                            </div>
                          ) : isHeroFinished || hasHeroScore ? (
                            <div className="flex items-baseline gap-2">
                              <span className="text-xl sm:text-2xl font-black font-mono text-blue-600 dark:text-cyan-400">
                                {currentFixture.homeScore ?? 0} : {currentFixture.awayScore ?? 0}
                              </span>
                              <span className="text-[10px] font-mono text-slate-400 font-semibold">
                                • {isHeroFinished ? 'Full Time' : currentFixture.time}
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-baseline gap-1">
                              <span className="text-xl sm:text-2xl font-black font-mono tracking-tight text-slate-900 dark:text-white">
                                {currentFixture.time.split(' ')[0]}
                              </span>
                              <span className="text-xs sm:text-sm font-bold text-slate-500 dark:text-slate-400 font-mono">
                                {currentFixture.time.split(' ').slice(1).join(' ') || 'WIB'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="text-right min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider whitespace-nowrap">
                          {isHeroLive || isHeroFinished || hasHeroScore ? 'Status Laga' : 'Tanggal Pertandingan'}
                        </span>
                        <div className="text-[11px] sm:text-xs font-bold mt-1 whitespace-nowrap">
                          {isHeroLive ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950/80 dark:text-red-300 font-extrabold text-[10px] whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-ping" />
                                LIVE ({currentFixture.time})
                              </span>
                              <span className="text-[9.5px] font-mono text-slate-400">{currentFixture.date}</span>
                            </div>
                          ) : isHeroFinished || hasHeroScore ? (
                            <div className="flex flex-col items-end gap-0.5">
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 font-extrabold text-[10px] whitespace-nowrap">
                                FT (Selesai)
                              </span>
                              <span className="text-[9.5px] font-mono text-slate-400">{currentFixture.date}</span>
                            </div>
                          ) : (
                            <span className="font-mono text-slate-700 dark:text-slate-200 whitespace-nowrap">
                              {currentFixture.date}
                            </span>
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Compact Live Stats Strip strictly when LIVE or FINISHED & not pre-kickoff */}
              {!isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                (currentFixture.status === 'LIVE' || currentFixture.status === 'FINISHED') &&
                currentFixture.statsSummary && (
                <div className="grid grid-cols-3 gap-2 py-2.5 border-b border-slate-200 dark:border-slate-800/80 text-center text-[10px]">
                  <div>
                    <span className="block text-slate-400 text-[9px] uppercase font-bold">Penguasaan</span>
                    <span className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
                      {currentFixture.statsSummary.possession[0]}% - {currentFixture.statsSummary.possession[1]}%
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400 text-[9px] uppercase font-bold">On Target</span>
                    <span className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
                      {currentFixture.statsSummary.shotsOnTarget[0]} - {currentFixture.statsSummary.shotsOnTarget[1]}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-400 text-[9px] uppercase font-bold">Kartu Kuning</span>
                    <span className="font-mono font-extrabold text-amber-500">
                      🟨 {currentFixture.statsSummary.yellowCards[0]} - {currentFixture.statsSummary.yellowCards[1]}
                    </span>
                  </div>
                </div>
              )}

              {/* Venue Row */}
              <div className="flex items-center gap-2 pt-3 text-xs text-slate-400">
                <MapPin className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                <span className="truncate">{currentFixture.venue}</span>
              </div>

              {/* Aggregate Score Pill only when match is LIVE/FINISHED and NOT pre-kickoff */}
              {!isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                currentFixture.status !== 'SCHEDULED' &&
                currentFixture.aggregateScore && (
                  <div
                    className={`mt-3 p-2.5 rounded-2xl text-[11px] font-bold text-center border ${
                      isPro
                        ? 'bg-blue-950/40 border-blue-900/50 text-cyan-300'
                        : 'bg-blue-50 border-blue-200 text-blue-950'
                    }`}
                  >
                    🏆 {currentFixture.aggregateScore}
                  </div>
                )}

              {/* Fitur Video Gol & Cuplikan Highlight Laga (diblokir total bila pra-kickoff) */}
              {!isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                currentFixture.status !== 'SCHEDULED' &&
                (currentFixture.videoHighlightUrl || (currentFixture.detailedEvents && currentFixture.detailedEvents.some((e) => e.type === 'goal')) || currentFixture.status === 'FINISHED' || currentFixture.status === 'LIVE') && (
                <div
                  className={`mt-3 p-3 rounded-2xl border transition-all ${
                    isPro
                      ? 'bg-gradient-to-r from-blue-950/70 via-slate-900/90 to-blue-950/70 border-emerald-500/40 shadow-sm'
                      : 'bg-gradient-to-r from-emerald-50/80 via-blue-50/60 to-emerald-50/80 border-emerald-200 shadow-xs'
                  }`}
                >
                  <div className="flex flex-col gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0 shadow-md">
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-black text-slate-900 dark:text-white">
                            Video Gol & Highlight Laga
                          </span>
                          <span className="px-1.5 py-0.2 rounded-full text-[9px] font-mono font-bold bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/30 shrink-0">
                            Resmi
                          </span>
                        </div>
                        <p className="text-[10px] text-slate-600 dark:text-slate-400 leading-snug mt-0.5">
                          Tonton rekaman cuplikan gol & tayangan ulang pertandingan
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {/* Tombol Klip Video Gol Pemain */}
                      {currentFixture.detailedEvents
                        ?.filter((e) => e.type === 'goal')
                        .map((goalEv, gIdx) => (
                          <button
                            key={gIdx}
                            type="button"
                            onClick={() => handleOpenGoalVideo(goalEv, currentFixture)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition-all active:scale-95 cursor-pointer"
                          >
                            <Play className="w-2.5 h-2.5 fill-current" />
                            <span>Gol {goalEv.player} ({goalEv.minute})</span>
                          </button>
                        ))}

                      {/* Tombol Highlight Penuh (Mode Pop-up In-App) */}
                      <button
                        type="button"
                        onClick={() => handleOpenMatchHighlight(currentFixture)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-black transition-all active:scale-95 cursor-pointer ${
                          isPro
                            ? 'bg-blue-900/60 hover:bg-blue-800/80 text-cyan-300 border border-blue-700/60'
                            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                        }`}
                      >
                        <Film className="w-3 h-3" />
                        <span>Cuplikan Laga</span>
                      </button>

                      {/* // REFACTOR: Hapus tombol Setting Pop-up agar kontrol video pop-up ringkas hanya tombol Cuplikan & Gol */}
                    </div>
                  </div>
                </div>
              )}

              {/* Match Intelligence Navigation Switcher (6 Comprehensive AAA Sub-tabs) */}
              <div className="mt-4 pt-3.5 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto no-scrollbar mb-3.5">
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('events')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'events'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>⚽ Gol, Kartu & Sub</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('lineups')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'lineups'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>👥 Skuad & XI</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('duels')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'duels'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>⚔️ Duel 1v1</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('pitch')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'pitch'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>🗺️ Formasi 2D</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('stats')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'stats'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>📊 Statistik</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroDetailTab('highlights')}
                    className={`shrink-0 px-3 py-1.5 rounded-xl text-[10.5px] font-black transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
                      heroDetailTab === 'highlights'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    <span>💡 Catatan</span>
                  </button>
                </div>

                {/* // REFACTOR: Konsep UI/UX minimalis gaya timeline vertikal — nol event/gol ditampilkan saat laga berjadwal belum kick-off */}
                {heroDetailTab === 'events' && (
                  <div className="space-y-2.5">
                    {currentFixture.status !== 'SCHEDULED' &&
                    !isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                    currentFixture.detailedEvents &&
                    currentFixture.detailedEvents.length > 0 ? (
                      <>
                        {/* Minimalist Timeline Filter Pills */}
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                          {(
                            [
                              { id: 'all', label: `Semua (${currentFixture.detailedEvents.length})` },
                              {
                                id: 'goal',
                                label: `⚽ Gol (${currentFixture.detailedEvents.filter((e) => e.type === 'goal').length})`,
                              },
                              {
                                id: 'card',
                                label: `🟨 Kartu (${currentFixture.detailedEvents.filter((e) => e.type === 'yellow_card' || e.type === 'red_card').length})`,
                              },
                              {
                                id: 'sub',
                                label: `🔁 Pergantian (${currentFixture.detailedEvents.filter((e) => e.type === 'sub').length})`,
                              },
                            ] as const
                          ).map((pill) => (
                            <button
                              key={pill.id}
                              type="button"
                              onClick={() => setTimelineFilter(pill.id)}
                              className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold transition-all border ${
                                timelineFilter === pill.id
                                  ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                                  : isPro
                                  ? 'bg-slate-900/70 text-slate-300 border-slate-800 hover:border-slate-700'
                                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                              }`}
                            >
                              {pill.label}
                            </button>
                          ))}
                        </div>

                        {/* Vertical Minimalist Timeline Rail */}
                        <div
                          className={`relative pl-4 sm:pl-5 ml-2 border-l-2 space-y-2 ${
                            isPro ? 'border-slate-800' : 'border-slate-200'
                          }`}
                        >
                          {currentFixture.detailedEvents
                            .filter((ev) => {
                              if (timelineFilter === 'all') return true;
                              if (timelineFilter === 'goal') return ev.type === 'goal';
                              if (timelineFilter === 'card') {
                                return ev.type === 'yellow_card' || ev.type === 'red_card';
                              }
                              return ev.type === 'sub';
                            })
                            .map((ev, idx) => {
                              const matchedPersib = players.find(
                                (p) =>
                                  ev.player.toLowerCase().includes(p.name.toLowerCase()) ||
                                  p.name.toLowerCase().includes(ev.player.toLowerCase())
                              );
                              const matchedOpp = opponentSquadData.startingXI
                                .concat(opponentSquadData.substitutes)
                                .find(
                                  (op) =>
                                    ev.player.toLowerCase().includes(op.name.toLowerCase()) ||
                                    op.name.toLowerCase().includes(ev.player.toLowerCase())
                                );
                              const targetPlayerObj: Player | null = matchedPersib
                                ? matchedPersib
                                : matchedOpp
                                ? convertOpponentPlayerToPlayer(matchedOpp, opponentTeamName)
                                : null;

                              const isPersibEvent =
                                (ev.team === 'home' && isPersibHome) ||
                                (ev.team === 'away' && !isPersibHome);
                              const clubShortLabel = (
                                ev.team === 'home' ? currentFixture.homeTeam : currentFixture.awayTeam
                              )
                                .replace(/\s*\([^)]*\)/g, '')
                                .trim();
                              const subOutDisplay =
                                ev.subOut ||
                                (ev.detail && /menggantikan\s+/i.test(ev.detail)
                                  ? ev.detail.replace(/^.*?menggantikan\s+/i, '').trim()
                                  : undefined);

                              return (
                                <div key={idx} className="relative">
                                  {/* Timeline Rail Node */}
                                  <span
                                    className={`absolute -left-[22px] sm:-left-[26px] top-3 w-3 h-3 rounded-full ring-2 ${
                                      isPro ? 'ring-[#0E1118]' : 'ring-white'
                                    } ${
                                      ev.type === 'goal'
                                        ? 'bg-emerald-500'
                                        : ev.type === 'red_card'
                                        ? 'bg-red-500'
                                        : ev.type === 'yellow_card'
                                        ? 'bg-amber-400'
                                        : 'bg-blue-500'
                                    }`}
                                  />

                                  <div
                                    onClick={() => {
                                      if (targetPlayerObj) setSelectedPlayer(targetPlayerObj);
                                    }}
                                    className={`p-2.5 sm:p-3 rounded-2xl border transition-all ${
                                      targetPlayerObj ? 'cursor-pointer active:scale-[0.99]' : ''
                                    } ${
                                      isPro
                                        ? 'bg-slate-900/60 border-slate-800/90 text-slate-100 hover:border-cyan-500/40'
                                        : 'bg-white border-slate-200/90 text-slate-900 shadow-2xs hover:border-blue-300'
                                    }`}
                                  >
                                    {/* Top Meta Row: Minute + Club Tag + Event Type Badge */}
                                    <div className="flex items-center justify-between gap-2 mb-1.5">
                                      <div className="flex items-center gap-1.5 min-w-0">
                                        <span className="font-mono font-black text-[10px] px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 shrink-0">
                                          {ev.minute}
                                        </span>
                                        <span
                                          className={`text-[9.5px] font-extrabold truncate px-1.5 py-0.5 rounded-md ${
                                            isPersibEvent
                                              ? 'bg-blue-500/15 text-blue-700 dark:text-cyan-300'
                                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                          }`}
                                        >
                                          {clubShortLabel}
                                        </span>
                                      </div>

                                      <span
                                        className={`text-[8.5px] font-mono font-black uppercase px-1.5 py-0.5 rounded-full shrink-0 ${
                                          ev.type === 'goal'
                                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                            : ev.type === 'red_card'
                                            ? 'bg-red-500/15 text-red-600 dark:text-red-300'
                                            : ev.type === 'yellow_card'
                                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                                            : 'bg-blue-500/15 text-blue-700 dark:text-cyan-300'
                                        }`}
                                      >
                                        {ev.type === 'goal'
                                          ? '⚽ GOL'
                                          : ev.type === 'red_card'
                                          ? '🟥 MERAH'
                                          : ev.type === 'yellow_card'
                                          ? '🟨 KUNING'
                                          : '🔁 PERGANTIAN'}
                                      </span>
                                    </div>

                                    {/* Content Row */}
                                    {ev.type === 'sub' ? (
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="shrink-0">
                                          <PlayerAvatar
                                            name={targetPlayerObj ? targetPlayerObj.name : ev.player}
                                            avatarUrl={targetPlayerObj?.avatarUrl}
                                            number={targetPlayerObj?.number}
                                            size="xs"
                                          />
                                        </div>
                                        <div className="flex-1 min-w-0 space-y-0.5 text-[11px]">
                                          <div className="flex items-center gap-1 min-w-0">
                                            <span className="text-emerald-600 dark:text-emerald-400 font-black text-[10px] shrink-0">
                                              ▲ Masuk:
                                            </span>
                                            <span className="font-black truncate">{ev.player}</span>
                                          </div>
                                          {subOutDisplay && (
                                            <div className="flex items-center gap-1 min-w-0 text-slate-500 dark:text-slate-400">
                                              <span className="text-rose-500 dark:text-rose-400 font-bold text-[10px] shrink-0">
                                                ▼ Keluar:
                                              </span>
                                              <span className="font-semibold truncate">{subOutDisplay}</span>
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="flex items-center gap-2.5 min-w-0">
                                        <div className="shrink-0">
                                          <PlayerAvatar
                                            name={targetPlayerObj ? targetPlayerObj.name : ev.player}
                                            avatarUrl={targetPlayerObj?.avatarUrl}
                                            number={targetPlayerObj?.number}
                                            size="xs"
                                          />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                          <div className="flex items-center gap-1.5 flex-wrap">
                                            <span className="font-black text-xs leading-tight truncate">
                                              {ev.player}
                                            </span>
                                            {targetPlayerObj && (
                                              <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold shrink-0">
                                                #{targetPlayerObj.number}
                                              </span>
                                            )}
                                          </div>
                                          {ev.assistBy && (
                                            <p className="text-[10px] text-blue-600 dark:text-cyan-400 font-bold mt-0.5 truncate">
                                              👟 Assist: {ev.assistBy}
                                            </p>
                                          )}
                                          {!ev.assistBy && ev.detail && (
                                            <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                                              {ev.detail}
                                            </p>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                        </div>
                      </>
                    ) : currentFixture.status !== 'SCHEDULED' &&
                      !isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                      currentFixture.events &&
                      currentFixture.events.length > 0 ? (
                      <div
                        className={`relative pl-4 ml-2 border-l-2 space-y-2 ${
                          isPro ? 'border-slate-800' : 'border-slate-200'
                        }`}
                      >
                        {currentFixture.events.map((ev, idx) => (
                          <div
                            key={idx}
                            className={`flex items-start gap-2 text-xs p-2.5 rounded-2xl border ${
                              isPro
                                ? 'bg-slate-900/60 border-slate-800 text-slate-200'
                                : 'bg-white border-slate-200 text-slate-800 shadow-2xs'
                            }`}
                          >
                            <span className="font-mono font-black text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 shrink-0">
                              {ev.minute}
                            </span>
                            <span className="flex-1 leading-snug">{ev.text}</span>
                          </div>
                        ))}
                      </div>
                    ) : currentFixture.highlights && currentFixture.highlights.length > 0 && currentFixture.status !== 'SCHEDULED' ? (
                      <div className="space-y-2">
                        {currentFixture.highlights.map((hl, idx) => (
                          <div
                            key={idx}
                            className="flex items-start gap-2.5 text-xs p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                          >
                            <span className="font-mono font-black text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                              {currentFixture.status === 'FINISHED' ? 'FT' : currentFixture.time || 'LIVE'}
                            </span>
                            <span className="flex-1 leading-snug text-slate-700 dark:text-slate-200">{hl}</span>
                          </div>
                        ))}
                      </div>
                    ) : currentFixture.status === 'FINISHED' ? (
                      <div className="py-5 px-3 text-center space-y-1.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                        <p className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          Hasil Resmi: {currentFixture.homeTeam} {currentFixture.homeScore ?? 0} - {currentFixture.awayScore ?? 0} {currentFixture.awayTeam}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Pertandingan telah selesai (Full Time). Ringkasan otomatis tersimpan dari sinkronisasi resmi.
                        </p>
                      </div>
                    ) : currentFixture.status === 'LIVE' ? (
                      <div className="py-6 text-center text-xs text-cyan-600 dark:text-cyan-300 font-semibold">
                        Laga sedang berlangsung ({currentFixture.time || 'LIVE'}). Memanen timeline gol & kejadian real-time...
                      </div>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400">
                        Pertandingan belum dimulai ({currentFixture.date} • {currentFixture.time}). Timeline real-time akan aktif saat kick-off.
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 2: Skuad Lengkap Lawan & Persib (Starting XI & Substitutes) */}
                {heroDetailTab === 'lineups' && (
                  <div className="space-y-3.5">
                    {/* Filter Skuad Selector */}
                    <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                      <button
                        type="button"
                        onClick={() => setHeroLineupFilter('all')}
                        className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black transition-all ${
                          heroLineupFilter === 'all'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        Semua Skuad
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroLineupFilter('persib')}
                        className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black transition-all ${
                          heroLineupFilter === 'persib'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        🔵 Persib
                      </button>
                      <button
                        type="button"
                        onClick={() => setHeroLineupFilter('opponent')}
                        className={`flex-1 py-1 px-2 rounded-lg text-[10px] font-black transition-all truncate ${
                          heroLineupFilter === 'opponent'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        🔴 {opponentTeamName}
                      </button>
                    </div>

                    {/* Skuad Lawan (Starting XI & Substitutes) */}
                    {(heroLineupFilter === 'all' || heroLineupFilter === 'opponent') && (
                      <div className="p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <ClubThumb name={opponentTeamName} logoUrl={opponentLogo || opponentProfile.logoUrl} />
                            <h4 className="text-xs font-black uppercase text-slate-900 dark:text-white">
                              Skuad Resmi: {opponentTeamName}
                            </h4>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 font-bold">
                            {resolvedOpponentFormation}
                          </span>
                        </div>

                        {/* Opponent Starting XI */}
                        <div>
                          <div className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 uppercase mb-2 flex items-center justify-between">
                            <span>Starting XI ({opponentSquadData.startingXI.length} Pemain)</span>
                            <span className={currentFixture.lineupVerified ? 'text-emerald-500' : 'text-amber-500'}>
                              {currentFixture.lineupVerified
                                ? '✅ Line-up Resmi Live'
                                : '📋 Proyeksi Pra-Laga (±60m Kick-off)'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {opponentSquadData.startingXI.map((opp) => {
                              const oppAsPlayer = convertOpponentPlayerToPlayer(opp, opponentTeamName);
                              return (
                                <div
                                  key={opp.id}
                                  onClick={() => setSelectedPlayer(oppAsPlayer)}
                                  className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer active:scale-[0.98] transition-all ${
                                    isPro
                                      ? 'bg-slate-900/60 border-slate-800 hover:border-red-500/50'
                                      : 'bg-white border-slate-200 hover:border-red-500 shadow-xs'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <PlayerAvatar
                                      name={opp.name}
                                      avatarUrl={opp.avatarUrl}
                                      number={opp.number}
                                      position={opp.position.includes('GK') ? 'GK' : opp.position.includes('DF') ? 'DF' : opp.position.includes('MF') ? 'MF' : 'FW'}
                                      size="sm"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-black truncate">{opp.name}</div>
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                                        <span className="font-mono font-bold text-red-500">{opp.position}</span>
                                        <span>•</span>
                                        <span>{opp.tacticalRole || opp.marketValue}</span>
                                      </div>
                                    </div>
                                  </div>
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 shrink-0">
                                    #{opp.number}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Opponent Substitutes */}
                        {opponentSquadData.substitutes.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div className="text-[10px] font-mono font-bold text-slate-400 uppercase mb-2">
                              Pemain Cadangan / Substitutes ({opponentSquadData.substitutes.length} Pemain)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {opponentSquadData.substitutes.map((opp) => {
                                const oppAsPlayer = convertOpponentPlayerToPlayer(opp, opponentTeamName);
                                return (
                                  <div
                                    key={opp.id}
                                    onClick={() => setSelectedPlayer(oppAsPlayer)}
                                    className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer active:scale-[0.98] transition-all ${
                                      isPro
                                        ? 'bg-slate-900/30 border-slate-800/80 hover:border-slate-700'
                                        : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <PlayerAvatar
                                        name={opp.name}
                                        avatarUrl={opp.avatarUrl}
                                        number={opp.number}
                                        position={opp.position.includes('GK') ? 'GK' : opp.position.includes('DF') ? 'DF' : opp.position.includes('MF') ? 'MF' : 'FW'}
                                        size="xs"
                                      />
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold truncate">{opp.name}</div>
                                        <div className="text-[10px] text-slate-400 truncate">
                                          <span className="font-mono text-slate-500 font-bold">{opp.position}</span> • {opp.tacticalRole || opp.marketValue}
                                        </div>
                                      </div>
                                    </div>
                                    <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                                      #{opp.number}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Skuad PERSIB Bandung */}
                    {(heroLineupFilter === 'all' || heroLineupFilter === 'persib') && (
                      <div className="p-3 rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-blue-600 animate-pulse" />
                            <h4 className="text-xs font-black uppercase text-slate-900 dark:text-white">
                              Skuad Resmi: PERSIB BANDUNG
                            </h4>
                          </div>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-600/15 text-blue-600 dark:text-cyan-400 font-bold">
                            {resolvedPersibFormation} Pangeran Biru
                          </span>
                        </div>

                        {/* Persib Starting XI */}
                        <div>
                          <div className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400 uppercase mb-2 flex items-center justify-between">
                            <span>Starting XI ({displayedPersibXI.length} Pemain Sah)</span>
                            <span className={hasOfficialPersibXI ? 'text-emerald-500' : 'text-cyan-500'}>
                              {hasOfficialPersibXI ? '✅ Line-up Resmi Live' : '📋 Proyeksi 100% Layak'}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {displayedPersibXI.map((player) => {
                              const fixtureAvail = availabilityById.get(player.id);
                              const isPromotedReplacement = promotedStarterIds.has(player.id);
                              return (
                                <div
                                  key={player.id}
                                  onClick={() => setSelectedPlayer(player)}
                                  className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer active:scale-[0.98] transition-all ${
                                    isPro
                                      ? 'bg-slate-900/60 border-slate-800 hover:border-cyan-400/50'
                                      : 'bg-white border-slate-200 hover:border-blue-600 shadow-xs'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <PlayerAvatar
                                      name={player.name}
                                      avatarUrl={player.avatarUrl}
                                      number={player.number}
                                      position={player.position}
                                      size="sm"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-black truncate">{player.name}</div>
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 truncate">
                                        <span className="font-mono font-bold text-blue-600 dark:text-cyan-400">{player.position}</span>
                                        <span>•</span>
                                        <span>{player.marketValue}</span>
                                      </div>
                                      {isPromotedReplacement && (
                                        <div className="mt-1">
                                          <span className="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold font-mono tracking-tight bg-blue-500/15 text-blue-600 dark:text-cyan-300 border border-blue-500/30">
                                            ⚡ Starter Pengganti Skorsing
                                          </span>
                                        </div>
                                      )}
                                      {!isPromotedReplacement && fixtureAvail?.badgeText && (
                                        <div className="mt-1">
                                          <span
                                            className={`inline-block px-1.5 py-0.5 rounded text-[9px] font-bold font-mono tracking-tight ${
                                              fixtureAvail.status === 'yellow_card_accumulation'
                                                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                                                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                                            }`}
                                          >
                                            {fixtureAvail.badgeText}
                                          </span>
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                  <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-900 dark:text-cyan-300 shrink-0">
                                    #{player.number}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>

                        {/* Persib Suspended / Unavailable Players for This Fixture */}
                        {unavailablePlayers.length > 0 && (
                          <div className="pt-2 border-t border-red-200/70 dark:border-red-900/40">
                            <div className="text-[10px] font-mono font-bold text-red-600 dark:text-red-400 uppercase mb-2 flex items-center justify-between">
                              <span>⛔ Absen / Skorsing Laga Ini ({unavailablePlayers.length} Pemain)</span>
                              <span>Regulasi Kompetisi Aktif</span>
                            </div>
                            <div className="grid grid-cols-1 gap-2">
                              {unavailablePlayers.map(({ player, reason, badgeText }) => (
                                <div
                                  key={`unavail-${player.id}`}
                                  onClick={() => setSelectedPlayer(player)}
                                  className="flex items-start justify-between gap-2.5 p-2.5 rounded-xl border border-red-500/35 bg-red-500/5 dark:bg-red-950/25 cursor-pointer hover:border-red-500/60 transition-all"
                                >
                                  <div className="flex items-start gap-2.5 min-w-0">
                                    <div className="opacity-70 grayscale shrink-0">
                                      <PlayerAvatar
                                        name={player.name}
                                        avatarUrl={player.avatarUrl}
                                        number={player.number}
                                        position={player.position}
                                        size="xs"
                                      />
                                    </div>
                                    <div className="min-w-0 space-y-1">
                                      <div className="flex items-center gap-1.5 flex-wrap">
                                        <span className="text-xs font-black text-red-700 dark:text-red-300 line-through decoration-red-500/60">
                                          {player.name}
                                        </span>
                                        <span className="px-1.5 py-0.5 rounded text-[9px] font-bold font-mono bg-red-500/15 text-red-600 dark:text-red-300 border border-red-500/30">
                                          {badgeText}
                                        </span>
                                      </div>
                                      <p className="text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                                        {reason}
                                      </p>
                                    </div>
                                  </div>
                                  <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-red-500/15 text-red-600 dark:text-red-300 shrink-0">
                                    #{player.number}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Persib Substitutes */}
                        {displayedPersibSubs.length > 0 && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                            <div className="text-[10px] font-mono font-bold text-slate-400 uppercase mb-2">
                              Pemain Cadangan / Substitutes ({displayedPersibSubs.length} Pemain)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {displayedPersibSubs.map((player) => (
                                <div
                                  key={player.id}
                                  onClick={() => setSelectedPlayer(player)}
                                  className={`flex items-center justify-between p-2 rounded-xl border cursor-pointer active:scale-[0.98] transition-all ${
                                    isPro
                                      ? 'bg-slate-900/30 border-slate-800/80 hover:border-slate-700'
                                      : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <PlayerAvatar
                                      name={player.name}
                                      avatarUrl={player.avatarUrl}
                                      number={player.number}
                                      position={player.position}
                                      size="xs"
                                    />
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold truncate">{player.name}</div>
                                      <div className="text-[10px] text-slate-400 truncate">
                                        <span className="font-mono text-slate-500 font-bold">{player.position}</span> • {player.nationality}
                                      </div>
                                    </div>
                                  </div>
                                  <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                                    #{player.number}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Tab 3: Key Tactical Duels (1v1 Clash Cards) with Probabilities & Scouting Notes */}
                {heroDetailTab === 'duels' && (
                  <div className="space-y-3">
                    <div className="p-2.5 rounded-2xl bg-blue-600/10 border border-blue-600/20 text-xs">
                      <div className="flex items-center gap-2 font-black text-blue-600 dark:text-cyan-400 text-[11px]">
                        <Swords className="w-4 h-4 shrink-0" />
                        <span>Analisis Duel Kunci Pertandingan (1-on-1 Head-to-Head Clash)</span>
                      </div>
                      <p className="text-[10px] text-slate-600 dark:text-slate-300 mt-1">
                        Pertarungan spasial kunci yang menentukan penguasaan bola dan konversi peluang di atas lapangan.
                      </p>
                    </div>

                    <div className="space-y-3">
                      {activeTacticalDuels.map((duel, dIdx) => {
                        const matchedPersib = players.find((p) => p.name.toLowerCase().includes(duel.persibPlayer.name.toLowerCase()));
                        const matchedOpp = opponentSquadData.startingXI.concat(opponentSquadData.substitutes).find((op) => op.name.toLowerCase().includes(duel.opponentPlayer.name.toLowerCase()));
                        const oppAsPlayer = matchedOpp ? convertOpponentPlayerToPlayer(matchedOpp, opponentTeamName) : null;

                        return (
                          <div
                            key={duel.id || dIdx}
                            className={`w-full overflow-hidden p-3 sm:p-3.5 rounded-2xl border transition-all ${
                              isPro
                                ? 'bg-slate-900/60 border-slate-800'
                                : 'bg-slate-50/80 border-slate-200 shadow-xs'
                            }`}
                          >
                            <div className="flex items-start sm:items-center justify-between gap-2 pb-2 mb-3 border-b border-slate-200 dark:border-slate-800">
                              <span className="text-xs font-black tracking-tight flex-1 min-w-0">{duel.title}</span>
                              <span className="text-[8.5px] font-mono px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-cyan-300 font-bold uppercase shrink-0 whitespace-nowrap">
                                {duel.zone}
                              </span>
                            </div>

                            {/* Dual Clash Fighters Visual */}
                            <div className="flex items-center justify-between gap-1.5 sm:gap-2 w-full min-w-0">
                              {/* Persib Fighter */}
                              <div
                                onClick={() => { if (matchedPersib) setSelectedPlayer(matchedPersib); }}
                                className={`flex-1 min-w-0 p-2 sm:p-2.5 rounded-xl border flex items-center gap-1.5 sm:gap-2 cursor-pointer transition-all overflow-hidden ${
                                  isPro ? 'bg-slate-900/90 border-blue-800/60 hover:border-cyan-400' : 'bg-white border-blue-200 hover:border-blue-400'
                                }`}
                              >
                                <PlayerAvatar
                                  name={duel.persibPlayer.name}
                                  avatarUrl={duel.persibPlayer.avatarUrl}
                                  number={duel.persibPlayer.number}
                                  position={duel.persibPlayer.position.includes('CB') || duel.persibPlayer.position.includes('DF') ? 'DF' : duel.persibPlayer.position.includes('MF') ? 'MF' : 'FW'}
                                  size="xs"
                                />
                                <div className="min-w-0 flex-1 overflow-hidden">
                                  <div className="text-[11px] sm:text-xs font-black truncate leading-tight" title={duel.persibPlayer.name}>
                                    {duel.persibPlayer.name}
                                  </div>
                                  <div className="text-[9.5px] font-mono text-blue-600 dark:text-cyan-400 font-bold truncate mt-0.5">
                                    #{duel.persibPlayer.number} • {duel.persibPlayer.position}
                                  </div>
                                </div>
                              </div>

                              {/* VS Center Pillar */}
                              <div className="shrink-0 flex flex-col items-center px-0.5">
                                <span className="w-6 h-6 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center font-mono font-black text-[9px] text-slate-700 dark:text-slate-300 shadow-xs">
                                  VS
                                </span>
                              </div>

                              {/* Opponent Fighter */}
                              <div
                                onClick={() => { if (oppAsPlayer) setSelectedPlayer(oppAsPlayer); }}
                                className={`flex-1 min-w-0 p-2 sm:p-2.5 rounded-xl border flex items-center gap-1.5 sm:gap-2 cursor-pointer transition-all overflow-hidden ${
                                  isPro ? 'bg-slate-900/90 border-red-800/60 hover:border-red-400' : 'bg-white border-red-200 hover:border-red-400'
                                }`}
                              >
                                <PlayerAvatar
                                  name={duel.opponentPlayer.name}
                                  avatarUrl={duel.opponentPlayer.avatarUrl}
                                  number={duel.opponentPlayer.number}
                                  position={duel.opponentPlayer.position.includes('CB') || duel.opponentPlayer.position.includes('DF') ? 'DF' : duel.opponentPlayer.position.includes('MF') ? 'MF' : 'FW'}
                                  size="xs"
                                />
                                <div className="min-w-0 flex-1 overflow-hidden text-left">
                                  <div className="text-[11px] sm:text-xs font-black truncate leading-tight" title={duel.opponentPlayer.name}>
                                    {duel.opponentPlayer.name}
                                  </div>
                                  <div className="text-[9.5px] font-mono text-red-500 font-bold truncate mt-0.5">
                                    #{duel.opponentPlayer.number} • {duel.opponentPlayer.position}
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* Win Probability Bar */}
                            <div className="mt-3 space-y-1">
                              <div className="flex items-center justify-between text-[10px] font-mono font-black">
                                <span className="text-blue-600 dark:text-cyan-400">{duel.winProbability[0]}% Dominan</span>
                                <span className="text-slate-400">Probabilitas Duel</span>
                                <span className="text-red-500">{duel.winProbability[1]}% Dominan</span>
                              </div>
                              <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden flex">
                                <div className="h-full bg-blue-600 rounded-l-full transition-all duration-500" style={{ width: `${duel.winProbability[0]}%` }} />
                                <div className="h-full bg-red-500 rounded-r-full transition-all duration-500" style={{ width: `${duel.winProbability[1]}%` }} />
                              </div>
                            </div>

                            {/* Tactical Note */}
                            <p className="mt-2 text-[10px] text-slate-500 dark:text-slate-400 leading-relaxed italic">
                              💡 {duel.keyInsight}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Tab 4: Interactive 2D Pitch Dual Formation Clash */}
                {heroDetailTab === 'pitch' && (
                  <div className="space-y-3">
                    {/* Mode Toggle inside Pitch Tab */}
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
                      <button
                        type="button"
                        onClick={() => setTaktikClashMode('dual')}
                        className={`py-1.5 px-1 rounded-xl text-[10px] font-black transition-all ${
                          taktikClashMode === 'dual'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        ⚡ Dual Bentrok
                      </button>
                      <button
                        type="button"
                        onClick={() => setTaktikClashMode('persib')}
                        className={`py-1.5 px-1 rounded-xl text-[10px] font-black transition-all ${
                          taktikClashMode === 'persib'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        🔵 Formasi Persib
                      </button>
                      <button
                        type="button"
                        onClick={() => setTaktikClashMode('opponent')}
                        className={`py-1.5 px-1 rounded-xl text-[10px] font-black transition-all truncate ${
                          taktikClashMode === 'opponent'
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                        }`}
                      >
                        🔴 {opponentTeamName}
                      </button>
                    </div>

                    {/* // REFACTOR: Pakai komponen terpadu LiveDualFormationPitch yang membaca formasi & 11 starter live resmi */}
                    <LiveDualFormationPitch
                      currentFixture={currentFixture}
                      opponentTeamName={opponentTeamName}
                      opponentSquadData={opponentSquadData}
                      opponentFormation={resolvedOpponentFormation}
                      persibFormation={resolvedPersibFormation}
                      persibPositions={resolvedPersibPitchPositions}
                      persibBench={displayedPersibSubs}
                      opponentBench={opponentSquadData.substitutes}
                      taktikClashMode={taktikClashMode}
                      players={players}
                      matchScorers={matchScorers}
                      onSelectPlayer={setSelectedPlayer}
                      ballPos={currentTacticalPhase.ballPos}
                      isPro={isPro}
                    />

                    <div className="text-center">
                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        💡 Ketuk avatar pemain mana pun di atas lapangan untuk membuka lembar analisis mendalam
                      </span>
                    </div>
                  </div>
                )}

                {/* Tab 5: Detailed Match Statistics & Live Momentum Timeline */}
                {heroDetailTab === 'stats' && (
                  <div className="space-y-3.5">
                    {/* Live Momentum Timeline Bar Chart strictly when LIVE or FINISHED */}
                    {currentFixture.status !== 'SCHEDULED' &&
                      !isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                      currentFixture.liveMomentumTimeline &&
                      currentFixture.liveMomentumTimeline.length > 0 && (() => {
                      const timeline = currentFixture.liveMomentumTimeline;
                      const activePoint =
                        (selectedMomentumIdx !== null && timeline[selectedMomentumIdx]) ||
                        timeline.find((p) => p.minute === 81) ||
                        timeline[timeline.length - 1];
                      const activeIdx = timeline.findIndex((p) => p.minute === activePoint?.minute);

                      // Calculate average pressure
                      const avgPersib = Math.round(
                        timeline.reduce((acc, curr) => acc + curr.persibPressure, 0) / timeline.length
                      );
                      const avgOpponent = 100 - avgPersib;

                      return (
                        <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/90 dark:bg-slate-900/75 border border-slate-200 dark:border-slate-800 space-y-3 shadow-xs">
                          {/* Header Bar */}
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 text-xs font-black min-w-0">
                              <TrendingUp className="w-4 h-4 text-blue-600 dark:text-cyan-400 shrink-0" />
                              <span className="truncate">Momentum Laga</span>
                              <span className="px-1.5 py-0.5 rounded text-[8.5px] font-mono font-bold bg-blue-500/10 text-blue-600 dark:text-cyan-400 border border-blue-500/20 shrink-0">
                                90&apos;
                              </span>
                            </div>
                            <div className="flex items-center gap-2 text-[9px] font-mono font-bold shrink-0">
                              <span className="flex items-center gap-1 text-blue-600 dark:text-cyan-400">
                                <span className="w-2 h-2 rounded-full bg-blue-600" />
                                Persib {avgPersib}%
                              </span>
                              <span className="flex items-center gap-1 text-rose-500">
                                <span className="w-2 h-2 rounded-full bg-rose-500" />
                                {opponentTeamName} {avgOpponent}%
                              </span>
                            </div>
                          </div>

                          {/* Graphical Visual Zone Indicator */}
                          <div className="relative pt-6 pb-2">
                            {/* Visual Zone labels */}
                            <div className="absolute top-0 left-0 right-0 flex justify-between text-[8px] font-mono font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 pointer-events-none px-1">
                              <span className="text-blue-500/80">▲ Dominasi PERSIB</span>
                              <span className="text-rose-500/80">▼ Tekanan Lawan</span>
                            </div>

                            {/* Momentum Bars Container */}
                            <div className="h-28 w-full flex items-center justify-between gap-1 border-y border-dashed border-slate-300 dark:border-slate-700/60 relative bg-slate-100/40 dark:bg-slate-950/40 rounded-xl px-1.5">
                              {/* Center Baseline Zero Line */}
                              <div className="absolute top-1/2 left-0 right-0 h-[1.5px] bg-slate-300 dark:bg-slate-700 pointer-events-none z-0" />

                              {/* Half-time Divider Line at 45' */}
                              <div className="absolute top-1 bottom-1 left-1/2 -translate-x-1/2 w-[1px] bg-slate-300/60 dark:bg-slate-800 pointer-events-none z-0 flex flex-col justify-between items-center">
                                <span className="text-[7.5px] font-mono font-bold text-slate-400 -mt-2.5 bg-slate-50 dark:bg-slate-900 px-1 rounded">HT</span>
                              </div>

                              {timeline.map((pt, pIdx) => {
                                const diff = pt.persibPressure - pt.opponentPressure;
                                const isPositive = diff >= 0;
                                const heightPct = Math.min(100, Math.max(22, Math.abs(diff) * 1.2));
                                const isCurrentActive = pIdx === activeIdx;

                                const isGoal = pt.highlight && (pt.highlight.includes('Gol') || pt.highlight.includes('GOOOL'));
                                const isRedCard = pt.highlight && (pt.highlight.includes('Kartu Merah') || pt.highlight.includes('🟥'));

                                return (
                                  <button
                                    key={pIdx}
                                    type="button"
                                    onClick={() => setSelectedMomentumIdx(pIdx)}
                                    title={`Menit ${pt.minute}': Persib ${pt.persibPressure}% vs ${opponentTeamName} ${pt.opponentPressure}%`}
                                    className={`flex-1 flex flex-col items-center justify-center h-full relative group cursor-pointer transition-transform active:scale-95 z-10 ${
                                      isCurrentActive ? 'scale-105' : 'hover:opacity-90'
                                    }`}
                                  >
                                    {/* Event Badge above or below bar */}
                                    {isGoal && (
                                      <span className="absolute -top-3 text-[10px] animate-bounce z-20 drop-shadow-md">
                                        ⚽
                                      </span>
                                    )}
                                    {isRedCard && (
                                      <span className="absolute -top-3 text-[10px] animate-pulse z-20 drop-shadow-md">
                                        🟥
                                      </span>
                                    )}

                                    {/* Bar Graphic with sophisticated styling */}
                                    <div className="h-full w-full flex flex-col justify-center items-center py-1">
                                      {isPositive ? (
                                        <div className="h-1/2 w-full flex items-end justify-center">
                                          <div
                                            className={`w-full max-w-[16px] rounded-t-md transition-all ${
                                              isCurrentActive
                                                ? 'bg-gradient-to-t from-blue-600 to-cyan-400 ring-2 ring-cyan-300 shadow-[0_0_12px_rgba(34,211,238,0.5)]'
                                                : 'bg-gradient-to-t from-blue-700 to-blue-500 group-hover:from-blue-600 group-hover:to-cyan-400'
                                            }`}
                                            style={{ height: `${heightPct}%` }}
                                          />
                                        </div>
                                      ) : (
                                        <div className="h-1/2 w-full flex items-start justify-center">
                                          <div
                                            className={`w-full max-w-[16px] rounded-b-md transition-all ${
                                              isCurrentActive
                                                ? 'bg-gradient-to-b from-rose-600 to-red-400 ring-2 ring-rose-400 shadow-[0_0_12px_rgba(244,63,94,0.5)]'
                                                : 'bg-gradient-to-b from-rose-600 to-red-600 group-hover:from-rose-500 group-hover:to-red-400'
                                            }`}
                                            style={{ height: `${heightPct}%` }}
                                          />
                                        </div>
                                      )}
                                    </div>

                                    {/* Minute Marker Tick */}
                                    <span
                                      className={`text-[8.5px] font-mono font-bold mt-1 leading-none ${
                                        isCurrentActive
                                          ? 'text-cyan-400 font-black scale-110'
                                          : 'text-slate-400 group-hover:text-slate-200'
                                      }`}
                                    >
                                      {pt.minute}&apos;
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Interactive Tactical Insight Card for the selected minute */}
                          {activePoint && (
                            <div className="p-3 rounded-xl bg-white dark:bg-slate-950/80 border border-slate-200 dark:border-cyan-500/30 shadow-xs space-y-2 transition-all animate-fade-in">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5">
                                  <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping shrink-0" />
                                  <span className="font-mono font-black text-xs text-slate-950 dark:text-cyan-300">
                                    Fase Menit {activePoint.minute}&apos;
                                  </span>
                                </div>
                                <span
                                  className={`text-[9.5px] font-bold font-mono px-2 py-0.5 rounded-full border ${
                                    activePoint.persibPressure >= 70
                                      ? 'bg-cyan-500/15 text-cyan-400 border-cyan-400/40'
                                      : activePoint.persibPressure > 50
                                      ? 'bg-blue-500/15 text-blue-400 border-blue-400/30'
                                      : activePoint.persibPressure === 50
                                      ? 'bg-slate-500/15 text-slate-400 border-slate-400/30'
                                      : 'bg-rose-500/15 text-rose-400 border-rose-400/40'
                                  }`}
                                >
                                  {activePoint.persibPressure >= 70
                                    ? '⚡ Dominasi Serangan Penuh'
                                    : activePoint.persibPressure > 50
                                    ? 'Persib Menguasai Lini'
                                    : activePoint.persibPressure === 50
                                    ? 'Duel Berimbang Netral'
                                    : 'Tekanan Serangan Lawan'}
                                </span>
                              </div>

                              {/* Dual Pressure Meter */}
                              <div className="space-y-1">
                                <div className="flex justify-between text-[10px] font-mono font-bold">
                                  <span className="text-blue-600 dark:text-cyan-400">
                                    PERSIB {activePoint.persibPressure}%
                                  </span>
                                  <span className="text-rose-500">
                                    {opponentTeamName} {activePoint.opponentPressure}%
                                  </span>
                                </div>
                                <div className="h-2 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden flex">
                                  <div
                                    className="bg-gradient-to-r from-blue-600 to-cyan-400 h-full transition-all duration-300"
                                    style={{ width: `${activePoint.persibPressure}%` }}
                                  />
                                  <div
                                    className="bg-gradient-to-r from-rose-500 to-red-600 h-full transition-all duration-300"
                                    style={{ width: `${activePoint.opponentPressure}%` }}
                                  />
                                </div>
                              </div>

                              {/* Tactical Narrative Callout */}
                              {activePoint.highlight && (
                                <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300 font-medium pt-0.5">
                                  {activePoint.highlight}
                                </p>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-between text-[8px] font-mono text-slate-400 pt-0.5 px-0.5">
                            <span>0&apos; Kick-Off</span>
                            <span>💡 Ketuk pilar menit untuk rincian taktik</span>
                            <span>90+&apos; Selesai</span>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Sofascore Dual-Bar Comparison */}
                    {currentFixture.status !== 'SCHEDULED' &&
                    !isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                    currentFixture.statsSummary ? (
                      <div className="p-3.5 rounded-2xl bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-3">
                        {/* // REFACTOR: Warna header & bar statistik mengikuti identitas PERSIB (biru/cyan) vs lawan (rose/slate) agar tidak terbalik saat laga tandang */}
                        <div className="flex items-center justify-between text-xs font-black pb-2 border-b border-slate-200 dark:border-slate-800">
                          <span
                            className={`truncate max-w-[45%] ${
                              isPersibHome
                                ? 'text-blue-600 dark:text-cyan-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {currentFixture.homeTeam}
                          </span>
                          <span className="text-slate-400 text-[10px] font-mono">VS</span>
                          <span
                            className={`truncate max-w-[45%] text-right ${
                              !isPersibHome
                                ? 'text-blue-600 dark:text-cyan-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {currentFixture.awayTeam}
                          </span>
                        </div>

                        {/* Stat Item Rows */}
                        {[
                          {
                            label: 'Penguasaan Bola',
                            home: `${currentFixture.statsSummary.possession[0]}%`,
                            away: `${currentFixture.statsSummary.possession[1]}%`,
                            valHome: currentFixture.statsSummary.possession[0],
                            valAway: currentFixture.statsSummary.possession[1],
                          },
                          {
                            label: 'Total Tembakan',
                            home: currentFixture.statsSummary.totalShots[0],
                            away: currentFixture.statsSummary.totalShots[1],
                            valHome: currentFixture.statsSummary.totalShots[0],
                            valAway: currentFixture.statsSummary.totalShots[1],
                          },
                          {
                            label: 'Tembakan ke Gawang',
                            home: currentFixture.statsSummary.shotsOnTarget[0],
                            away: currentFixture.statsSummary.shotsOnTarget[1],
                            valHome: currentFixture.statsSummary.shotsOnTarget[0],
                            valAway: currentFixture.statsSummary.shotsOnTarget[1],
                          },
                          {
                            label: 'Akurasi Operan',
                            home: `${currentFixture.statsSummary.passAccuracy[0]}%`,
                            away: `${currentFixture.statsSummary.passAccuracy[1]}%`,
                            valHome: currentFixture.statsSummary.passAccuracy[0],
                            valAway: currentFixture.statsSummary.passAccuracy[1],
                          },
                          {
                            label: 'Tendangan Sudut',
                            home: currentFixture.statsSummary.corners[0],
                            away: currentFixture.statsSummary.corners[1],
                            valHome: currentFixture.statsSummary.corners[0],
                            valAway: currentFixture.statsSummary.corners[1],
                          },
                          {
                            label: 'Pelanggaran',
                            home: currentFixture.statsSummary.fouls[0],
                            away: currentFixture.statsSummary.fouls[1],
                            valHome: currentFixture.statsSummary.fouls[0],
                            valAway: currentFixture.statsSummary.fouls[1],
                          },
                          {
                            label: 'Kartu Kuning',
                            home: `${currentFixture.statsSummary.yellowCards[0]} 🟨`,
                            away: `${currentFixture.statsSummary.yellowCards[1]} 🟨`,
                            valHome: currentFixture.statsSummary.yellowCards[0],
                            valAway: currentFixture.statsSummary.yellowCards[1],
                          },
                          {
                            label: 'Kartu Merah',
                            home: `${currentFixture.statsSummary.redCards[0]} 🟥`,
                            away: `${currentFixture.statsSummary.redCards[1]} 🟥`,
                            valHome: currentFixture.statsSummary.redCards[0],
                            valAway: currentFixture.statsSummary.redCards[1],
                          },
                          {
                            label: 'Penyelamatan Kiper',
                            home: currentFixture.statsSummary.saves[0],
                            away: currentFixture.statsSummary.saves[1],
                            valHome: currentFixture.statsSummary.saves[0],
                            valAway: currentFixture.statsSummary.saves[1],
                          },
                        ].map((stat, i) => {
                          const total = (Number(stat.valHome) || 0) + (Number(stat.valAway) || 0) || 1;
                          const pctHome = Math.round(((Number(stat.valHome) || 0) / total) * 100);

                          return (
                            <div key={i} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-bold">
                                <span
                                  className={`font-mono ${
                                    isPersibHome
                                      ? 'text-blue-600 dark:text-cyan-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {stat.home}
                                </span>
                                <span className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold uppercase">
                                  {stat.label}
                                </span>
                                <span
                                  className={`font-mono ${
                                    !isPersibHome
                                      ? 'text-blue-600 dark:text-cyan-400'
                                      : 'text-rose-600 dark:text-rose-400'
                                  }`}
                                >
                                  {stat.away}
                                </span>
                              </div>
                              {/* Comparative Visual Bar */}
                              <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden flex">
                                <div
                                  className={`h-full rounded-l-full transition-all duration-500 ${
                                    isPersibHome ? 'bg-blue-600' : 'bg-rose-500'
                                  }`}
                                  style={{ width: `${pctHome}%` }}
                                />
                                <div
                                  className={`h-full rounded-r-full transition-all duration-500 ${
                                    !isPersibHome ? 'bg-blue-600' : 'bg-slate-400 dark:bg-slate-600'
                                  }`}
                                  style={{ width: `${100 - pctHome}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : currentFixture.status === 'FINISHED' ? (
                      <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                        Statistik detail tembakan & penguasaan resmi belum dipublikasikan operator kompetisi pada sumber terbuka untuk laga ini.
                      </div>
                    ) : currentFixture.status === 'LIVE' ? (
                      <div className="py-6 text-center text-xs text-blue-600 dark:text-cyan-400 font-semibold">
                        {/* // REFACTOR: Tampilkan status sinkronisasi aktif selama laga berlangsung sebelum data statistik final tersedia */}
                        Statistik live sedang disinkronkan dari pusat data resmi pertandingan...
                      </div>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400">
                        Statistik pertandingan akan otomatis tercatat saat pertandingan berlangsung.
                      </div>
                    )}

                    {/* // REFACTOR: Pencetak Gol & Kontributor Laga Resmi Terverifikasi */}
                    {currentFixture.status !== 'SCHEDULED' &&
                      !isFixtureInFuture(currentFixture.date, currentFixture.time) &&
                      currentFixture.detailedEvents &&
                      currentFixture.detailedEvents.filter((ev) => ev.type === 'goal').length > 0 && (
                        <div
                          className={`p-3.5 rounded-2xl border space-y-2.5 ${
                            isPro ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-1.5 text-xs font-black">
                              <Target className="w-3.5 h-3.5 text-blue-600 dark:text-cyan-400" />
                              <span>Pencetak Gol Pertandingan Ini</span>
                            </div>
                            <span className="text-[10px] font-mono font-bold text-slate-400">
                              {currentFixture.detailedEvents.filter((ev) => ev.type === 'goal').length} Gol Tercipta
                            </span>
                          </div>

                          <div className="space-y-2">
                            {currentFixture.detailedEvents
                              .filter((ev) => ev.type === 'goal')
                              .map((ev, gIdx) => {
                                const matchedPersib = players.find(
                                  (p) =>
                                    ev.player.toLowerCase().includes(p.name.toLowerCase()) ||
                                    p.name.toLowerCase().includes(ev.player.toLowerCase())
                                );
                                const matchedOpp = opponentSquadData.startingXI
                                  .concat(opponentSquadData.substitutes)
                                  .find(
                                    (op) =>
                                      ev.player.toLowerCase().includes(op.name.toLowerCase()) ||
                                      op.name.toLowerCase().includes(ev.player.toLowerCase())
                                  );
                                const targetPlayerObj: Player | null = matchedPersib
                                  ? matchedPersib
                                  : matchedOpp
                                  ? convertOpponentPlayerToPlayer(matchedOpp, opponentTeamName)
                                  : null;

                                const matchedAssistPersib = ev.assistBy
                                  ? players.find(
                                      (p) =>
                                        ev.assistBy?.toLowerCase().includes(p.name.toLowerCase()) ||
                                        p.name.toLowerCase().includes(ev.assistBy?.toLowerCase() || '')
                                    )
                                  : null;
                                const matchedAssistOpp = ev.assistBy
                                  ? opponentSquadData.startingXI
                                    .concat(opponentSquadData.substitutes)
                                    .find(
                                      (op) =>
                                        ev.assistBy?.toLowerCase().includes(op.name.toLowerCase()) ||
                                        op.name.toLowerCase().includes(ev.assistBy?.toLowerCase() || '')
                                    )
                                  : null;
                                const assistPlayerObj: Player | null = matchedAssistPersib
                                  ? matchedAssistPersib
                                  : matchedAssistOpp
                                  ? convertOpponentPlayerToPlayer(matchedAssistOpp, opponentTeamName)
                                  : null;

                                return (
                                  <div
                                    key={gIdx}
                                    onClick={() => {
                                      if (targetPlayerObj) setSelectedPlayer(targetPlayerObj);
                                    }}
                                    className={`p-2.5 rounded-xl border flex items-center justify-between gap-2.5 transition-all ${
                                      targetPlayerObj ? 'cursor-pointer active:scale-[0.99]' : ''
                                    } ${
                                      ev.team === 'home'
                                        ? isPro
                                          ? 'bg-blue-950/30 border-blue-900/50'
                                          : 'bg-blue-50/60 border-blue-100'
                                        : isPro
                                        ? 'bg-slate-900 border-slate-800'
                                        : 'bg-slate-50 border-slate-200'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <span className="font-mono font-black text-[10px] px-2 py-0.5 rounded-lg bg-blue-600 text-white shrink-0">
                                        {ev.minute}
                                      </span>
                                      <PlayerAvatar
                                        name={targetPlayerObj ? targetPlayerObj.name : ev.player}
                                        avatarUrl={targetPlayerObj?.avatarUrl}
                                        number={targetPlayerObj?.number}
                                        size="sm"
                                      />
                                      <div className="min-w-0">
                                        <div className="flex items-center gap-1.5">
                                          <span className="font-black text-xs truncate">
                                            {ev.player}
                                          </span>
                                          {targetPlayerObj && (
                                            <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold shrink-0">
                                              #{targetPlayerObj.number}
                                            </span>
                                          )}
                                        </div>
                                        {ev.detail && (
                                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                                            {ev.detail}
                                          </p>
                                        )}
                                      </div>
                                    </div>

                                    {ev.assistBy && (
                                      <div className="flex items-center gap-1.5 shrink-0 text-right">
                                        <div className="min-w-0 hidden sm:block">
                                          <span className="text-[8px] text-slate-400 font-mono block uppercase">
                                            Assist
                                          </span>
                                          <span className="text-[10px] font-bold text-blue-600 dark:text-cyan-400 truncate">
                                            {ev.assistBy}
                                          </span>
                                        </div>
                                        <PlayerAvatar
                                          name={assistPlayerObj ? assistPlayerObj.name : ev.assistBy}
                                          avatarUrl={assistPlayerObj?.avatarUrl}
                                          number={assistPlayerObj?.number}
                                          size="xs"
                                        />
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                          </div>
                        </div>
                      )}

                    {/* // REFACTOR: Papan Top Skor terisolasi per kompetisi aktif (zero kebocoran BRI Super League ke Shopee Cup / ACL Two) */}
                    {(() => {
                      const compKey: 'liga1' | 'acl2' | 'shopee' =
                        currentFixture.tournamentKey === 'shopee_cup'
                          ? 'shopee'
                          : currentFixture.tournamentKey === 'acl2'
                          ? 'acl2'
                          : 'liga1';
                      const compTitle =
                        compKey === 'shopee'
                          ? 'Shopee Cup ASEAN'
                          : compKey === 'acl2'
                          ? 'ACL Two Asia'
                          : 'BRI Super League';
                      const compBadge =
                        compKey === 'shopee'
                          ? 'AFF Shopee Cup'
                          : compKey === 'acl2'
                          ? 'AFC Official'
                          : 'PT LIB Resmi';
                      const compScorerRows = (activeTopScorers[compKey] || []).slice(0, 4);
                      if (currentFixture.status === 'SCHEDULED' && compScorerRows.length === 0) {
                        return null;
                      }
                      return (
                        <div
                          className={`p-3.5 rounded-2xl border space-y-2.5 ${
                            isPro ? 'bg-slate-900/60 border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                            <div className="flex items-center gap-1.5 text-xs font-black">
                              <Flame className="w-3.5 h-3.5 text-amber-500" />
                              <span>Top Skor {compTitle} 2026/2027</span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[8.5px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>{compBadge}</span>
                            </span>
                          </div>

                          <div className="space-y-1.5 text-xs">
                            {compScorerRows.map((entry, idx) => (
                              <div
                                key={`${entry.playerName}-${idx}`}
                                className={`flex items-center justify-between p-2 rounded-xl border ${
                                  entry.isPersib
                                    ? isPro
                                      ? 'bg-blue-950/35 border-blue-800/50 text-cyan-200'
                                      : 'bg-blue-50/70 border-blue-200 text-blue-950'
                                    : isPro
                                    ? 'bg-slate-900/80 border-slate-800 text-slate-200'
                                    : 'bg-slate-50 border-slate-200 text-slate-800'
                                }`}
                              >
                                <div className="min-w-0 pr-2">
                                  <div className="font-extrabold text-[11px] truncate">
                                    {idx + 1}. {entry.playerName}
                                  </div>
                                  <div className="text-[9.5px] font-mono opacity-75 truncate">
                                    {entry.clubName}
                                  </div>
                                </div>
                                <span className="font-mono font-black text-blue-600 dark:text-cyan-400 shrink-0 text-[11px]">
                                  {entry.goals} Gol
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Tab 6: Tactical Highlights & Knowledge Notes */}
                {heroDetailTab === 'highlights' && (
                  <div className="space-y-2">
                    {currentFixture.highlights && currentFixture.highlights.length > 0 ? (
                      <ul className="space-y-2 text-xs">
                        {currentFixture.highlights.map((h: string, i: number) => (
                          <li
                            key={i}
                            className={`flex items-start gap-2.5 p-2.5 rounded-xl border leading-relaxed ${
                              isPro
                                ? 'bg-slate-900/40 border-slate-800 text-slate-300'
                                : 'bg-slate-50 border-slate-200 text-slate-800'
                            }`}
                          >
                            <span className="text-blue-500 font-bold shrink-0 mt-0.5">•</span>
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <div className="py-6 text-center text-xs text-slate-400">
                        Belum ada catatan taktikal untuk laga ini.
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 4. Sub-Page Tab 2: Dedicated Schedule & Calendar of Matches (Jadwal Pertandingan Lengkap) */}
      {matchViewTab === 'schedule' && (
        <div className="space-y-3.5">
          {/* Header & Filter Controls */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-1">
            <div>
              <h3 className="text-sm font-black tracking-tight">Kalender & Jadwal Laga</h3>
              <p className="text-[11px] text-slate-400">
                Pertandingan yang telah dilalui & jadwal yang akan dihadapi
              </p>
            </div>
            <div className="flex items-center gap-1 self-start sm:self-auto">
              <button
                onClick={() => setScheduleFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                  scheduleFilter === 'all'
                    ? isPro
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-700 text-white'
                    : isPro
                    ? 'bg-slate-800 text-slate-400'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Semua
              </button>
              <button
                onClick={() => setScheduleFilter('upcoming')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                  scheduleFilter === 'upcoming'
                    ? isPro
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-700 text-white'
                    : isPro
                    ? 'bg-slate-800 text-slate-400'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Mendatang
              </button>
              <button
                onClick={() => setScheduleFilter('finished')}
                className={`px-2.5 py-1 rounded-lg text-[10px] font-bold transition-all ${
                  scheduleFilter === 'finished'
                    ? isPro
                      ? 'bg-blue-600 text-white'
                      : 'bg-blue-700 text-white'
                    : isPro
                    ? 'bg-slate-800 text-slate-400'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Hasil
              </button>
            </div>
          </div>

          {/* Sub-Bar: View Density Switcher & Minimization Status (Anti Capek Scroll) */}
          <div className="flex items-center justify-between gap-2 p-2 rounded-2xl bg-slate-100/80 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              <span className="font-mono text-[10px] font-bold text-slate-500 dark:text-slate-400 truncate">
                {isScheduleMinimized ? `Diperkecil: ${displayedSchedule.length} dari ${filteredSchedule.length} laga` : `Lengkap: ${filteredSchedule.length} laga`}
              </span>
              {filteredSchedule.length > 6 && (
                <button
                  onClick={() => setIsScheduleMinimized(!isScheduleMinimized)}
                  className="px-2 py-0.5 rounded-full text-[9px] font-bold bg-blue-500/10 text-blue-600 dark:text-cyan-400 hover:bg-blue-500/20 transition-colors shrink-0"
                >
                  {isScheduleMinimized ? 'Buka Semua' : 'Perkecil'}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={() => setScheduleViewDensity('compact')}
                className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold transition-all flex items-center gap-1 ${
                  scheduleViewDensity === 'compact'
                    ? isPro
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                      : 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
                title="Tampilan ringkas padat anti scroll panjang"
              >
                <Minimize2 className="w-3 h-3" />
                Mode Ringkas
              </button>
              <button
                onClick={() => setScheduleViewDensity('full')}
                className={`px-2 py-0.5 rounded-lg text-[9.5px] font-bold transition-all flex items-center gap-1 ${
                  scheduleViewDensity === 'full'
                    ? isPro
                      ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                      : 'bg-blue-600 text-white shadow-2xs'
                    : 'text-slate-400 hover:text-slate-600 dark:hover:text-slate-200'
                }`}
                title="Tampilan kartu detail lengkap"
              >
                <Maximize2 className="w-3 h-3" />
                Kartu Detail
              </button>
            </div>
          </div>

          {/* List of Matches: Either High-Density Compact Rows OR Full Rich Cards */}
          {scheduleViewDensity === 'compact' ? (
            <div className="space-y-1.5">
              {displayedSchedule.map((fix: MatchFixture) => {
                const isFinished = !isFixtureInFuture(fix.date, fix.time) && fix.status === 'FINISHED';
                const isCurrent = (selectedFixtureId ? selectedFixtureId === fix.id : currentFixture.id === fix.id);
                const parsedRound = parseRoundAndExtra(fix.roundOrWeek);

                return (
                  <div
                    key={fix.id}
                    onClick={() => {
                      setActiveTournament(fix.tournamentKey);
                      setSelectedFixtureId(fix.id);
                      setMatchViewTab('featured');
                    }}
                    className={`px-3 py-2 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-2 active:scale-[0.99] select-none ${
                      isCurrent
                        ? isPro
                          ? 'bg-[#181D2A] border-cyan-500/60 ring-1 ring-cyan-500/30'
                          : 'bg-blue-50/80 border-blue-400 ring-1 ring-blue-300'
                        : isPro
                        ? 'bg-[#121620] border-slate-800/80 hover:border-slate-700'
                        : 'bg-white border-slate-200 hover:border-slate-300 shadow-2xs'
                    }`}
                  >
                    {/* Left: Round Pill & Date */}
                    <div className="shrink-0 w-[70px]">
                      {scheduleFilter === 'upcoming' && (
                        <span className="text-[8.5px] font-black uppercase tracking-wider text-blue-600 dark:text-cyan-400 block truncate">
                          {fix.tournamentKey === 'acl2'
                            ? 'ACL Two'
                            : fix.tournamentKey === 'shopee_cup'
                            ? 'Shopee Cup'
                            : 'Super League'}
                        </span>
                      )}
                      <span className="font-mono font-black text-[10px] text-slate-400 dark:text-slate-400 truncate block">
                        {parsedRound.mainText}
                      </span>
                      <span className="text-[9px] text-slate-500 dark:text-slate-400 block font-mono truncate">
                        {fix.date ? fix.date.replace(/\s+202[0-9]/, '').trim() : ''}
                      </span>
                    </div>

                    {/* Center: Matchup (Home vs Away) */}
                    <div className="flex-1 min-w-0 flex items-center justify-center gap-1.5 px-1">
                      <div className="flex-1 flex items-center justify-end gap-1.5 min-w-0">
                        <span
                          className={`text-[11px] truncate text-right ${
                            fix.homeTeam.includes('PERSIB')
                              ? 'font-black text-blue-600 dark:text-cyan-400'
                              : 'font-semibold text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {fix.homeTeam.replace(' FC', '')}
                        </span>
                        <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                          <ClubThumb name={fix.homeTeam} logoUrl={fix.homeLogo} />
                        </div>
                      </div>

                      <span className="text-[9.5px] font-bold text-slate-400 shrink-0">vs</span>

                      <div className="flex-1 flex items-center justify-start gap-1.5 min-w-0">
                        <div className="w-4 h-4 shrink-0 flex items-center justify-center">
                          <ClubThumb name={fix.awayTeam} logoUrl={fix.awayLogo} />
                        </div>
                        <span
                          className={`text-[11px] truncate text-left ${
                            fix.awayTeam.includes('PERSIB')
                              ? 'font-black text-blue-600 dark:text-cyan-400'
                              : 'font-semibold text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {fix.awayTeam.replace(' FC', '')}
                        </span>
                      </div>
                    </div>

                    {/* Right: Score or Schedule Time */}
                    <div className="shrink-0 text-right min-w-[64px]">
                      {isFinished ? (
                        <span className="font-mono font-black text-xs px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 inline-block text-center min-w-[42px]">
                          {fix.homeScore} - {fix.awayScore}
                        </span>
                      ) : (
                        <span className="font-mono font-bold text-[9.5px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 inline-block text-center whitespace-nowrap">
                          {fix.time === 'Menunggu rilis' ? 'TBA' : fix.time || 'TBA'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-3">
              {displayedSchedule.map((fix: MatchFixture) => {
                const isFinished = !isFixtureInFuture(fix.date, fix.time) && fix.status === 'FINISHED';
                const parsedRound = parseRoundAndExtra(fix.roundOrWeek);

                return (
                  <div
                    key={fix.id}
                    onClick={() => {
                      setActiveTournament(fix.tournamentKey);
                      setSelectedFixtureId(fix.id);
                      setMatchViewTab('featured');
                    }}
                    className={`p-4 rounded-3xl border transition-all cursor-pointer active:scale-[0.99] ${
                      (selectedFixtureId ? selectedFixtureId === fix.id : currentFixture.id === fix.id)
                        ? isPro
                          ? 'bg-[#181D2A] border-cyan-500/50 ring-1 ring-cyan-500/30'
                          : 'bg-blue-50/70 border-blue-400 ring-1 ring-blue-300'
                        : isPro
                        ? 'bg-[#121620] border-slate-800 hover:border-slate-700'
                        : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                    }`}
                  >
                    {/* Top Status & Date Header - Clean Sub-Badge Layout */}
                    <div className="pb-2.5 mb-2 border-b border-slate-200 dark:border-slate-800">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          {scheduleFilter === 'upcoming' && (
                            <span
                              className={`inline-block mb-1 px-2 py-0.2 rounded-full text-[9px] font-black uppercase tracking-wider border ${
                                fix.tournamentKey === 'acl2'
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                  : fix.tournamentKey === 'shopee_cup'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                  : 'bg-blue-500/15 text-blue-700 dark:text-cyan-300 border-blue-500/30'
                              }`}
                            >
                              {fix.tournamentKey === 'acl2'
                                ? 'ACL Two Asia'
                                : fix.tournamentKey === 'shopee_cup'
                                ? 'ACC Shopee Cup'
                                : 'BRI Super League'}
                            </span>
                          )}
                          <span className="text-slate-400 font-mono font-bold text-[10.5px] block leading-tight">
                            {parsedRound.mainText}
                          </span>
                          {parsedRound.subBadge && (
                            <div className="mt-1">
                              <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/25 px-2 py-0.5 rounded-md">
                                🔥 {parsedRound.subBadge}
                              </span>
                            </div>
                          )}
                        </div>

                        <div className="shrink-0 text-right">
                          <span
                            className={`inline-block px-2.5 py-1 rounded-full font-mono font-black text-[9.5px] whitespace-nowrap shadow-2xs ${
                              isFinished
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300/60 dark:border-emerald-800'
                                : 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 border border-amber-300/60 dark:border-amber-800'
                            }`}
                          >
                            {isFinished ? 'SELESAI (FT)' : formatCardDate(fix.date, fix.time)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Teams & Score / Schedule (Mobile-First Sofascore Format - Zero Ellipsis) */}
                    <div className="py-1.5 space-y-2.5">
                      {/* Home Club */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <ClubThumb name={fix.homeTeam} logoUrl={fix.homeLogo} />
                          <span
                            className={`text-xs leading-tight ${
                              fix.homeTeam.includes('PERSIB')
                                ? 'font-black text-blue-600 dark:text-cyan-400'
                                : 'font-bold text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {fix.homeTeam}
                          </span>
                        </div>
                        {isFinished ? (
                          <span className="font-mono font-black text-sm text-slate-950 dark:text-white shrink-0 pl-2">
                            {fix.homeScore}
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-slate-400 shrink-0 pl-2">-</span>
                        )}
                      </div>

                      {/* Away Club */}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <ClubThumb name={fix.awayTeam} logoUrl={fix.awayLogo} />
                          <span
                            className={`text-xs leading-tight ${
                              fix.awayTeam.includes('PERSIB')
                                ? 'font-black text-blue-600 dark:text-cyan-400'
                                : 'font-bold text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {fix.awayTeam}
                          </span>
                        </div>
                        {isFinished ? (
                          <span className="font-mono font-black text-sm text-slate-950 dark:text-white shrink-0 pl-2">
                            {fix.awayScore}
                          </span>
                        ) : (
                          <span className="font-mono text-xs text-slate-400 shrink-0 pl-2">-</span>
                        )}
                      </div>
                    </div>

                    {/* Venue and Action - Concise Venue Display */}
                    <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[10.5px]">
                      <div className="flex items-center gap-1.5 text-slate-400 min-w-0 pr-2">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-blue-500" />
                        <span className="truncate">{simplifyVenueName(fix.venue)}</span>
                      </div>
                      <span className="text-blue-600 dark:text-cyan-400 font-extrabold shrink-0 flex items-center gap-0.5">
                        Lihat Detail <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bottom Expand / Minimize Toggle Button */}
          {filteredSchedule.length > 5 && (
            <div className="pt-2 text-center">
              <button
                onClick={() => setIsScheduleMinimized(!isScheduleMinimized)}
                className={`w-full py-2.5 px-4 rounded-2xl font-bold text-xs flex items-center justify-center gap-2 border transition-all active:scale-[0.99] ${
                  isPro
                    ? 'bg-slate-900/90 hover:bg-slate-800 border-slate-800 text-cyan-400 shadow-md'
                    : 'bg-white hover:bg-blue-50 border-blue-200 text-blue-700 shadow-xs'
                }`}
              >
                {isScheduleMinimized ? (
                  <>
                    <ChevronDown className="w-4 h-4 text-blue-500 shrink-0" />
                    <span>Tampilkan Seluruh Laga ({filteredSchedule.length} Pertandingan Lengkap)</span>
                    <span className="text-[10px] font-mono opacity-60">+{filteredSchedule.length - displayedSchedule.length} Laga</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-4 h-4 text-blue-500 shrink-0" />
                    <span>Perkecil Tampilan Laga (Mode Minimalis - Anti Capek Scroll)</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* 5. Sub-Page Tab 3: Dedicated Group Cards & Standings (Klasemen Group Card Lengkap) */}
      {matchViewTab === 'standings' && (
        selectedClubForIntel ? (
          <ClubIntelligenceView
            profile={getClubProfile(
              selectedClubForIntel,
              activeTournament === 'liga1'
                ? liga1Standings.find((r: LeagueStandingRow) => r.team === selectedClubForIntel)
                : undefined
            )}
            standingRow={
              activeTournament === 'liga1'
                ? liga1Standings.find((r: LeagueStandingRow) => r.team === selectedClubForIntel)
                : undefined
            }
            onBack={() => setSelectedClubForIntel(null)}
          />
        ) : (
          <div className="space-y-4">
            {/* Quick Top Scorer Callout Shortcut for Active Tournament */}
            {(() => {
              const currentKey = activeTournament === 'liga1' ? 'liga1' : activeTournament === 'shopee_cup' ? 'shopee' : 'acl2';
              const topList = activeTopScorers[currentKey] || [];
              const leader = topList[0];
              if (!leader) return null;

              return (
                <div
                  onClick={() => {
                    setScorerTournamentFilter(currentKey);
                    setMatchViewTab('scorers');
                  }}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 active:scale-[0.99] ${
                    isPro
                      ? 'bg-amber-950/20 border-amber-900/40 hover:bg-amber-950/30'
                      : 'bg-amber-50/70 border-amber-200 hover:bg-amber-100/70 shadow-xs'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border-2 border-amber-400 bg-slate-900">
                      <img
                        src={leader.avatarUrl || getPlayerAvatar(leader.playerName)}
                        alt={leader.playerName}
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(leader.playerName)}&background=d97706&color=ffffff&bold=true`;
                        }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-mono font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wide flex items-center gap-1">
                          👑 Top Scorer {activeTournament === 'liga1' ? 'Super League' : activeTournament === 'shopee_cup' ? 'Shopee Cup' : 'ACL Two'}
                        </span>
                      </div>
                      <h5 className="text-xs font-black truncate text-slate-900 dark:text-white mt-0.5">
                        {leader.playerName} <span className="font-semibold text-[10.5px] text-slate-400">({leader.clubName})</span>
                      </h5>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <span className="text-sm font-black font-mono text-amber-600 dark:text-amber-400">
                        {leader.goals} Gol
                      </span>
                      <span className="block text-[9px] text-slate-400 font-mono">
                        {leader.matches} Laga
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </div>
                </div>
              );
            })()}

            {/* Visual High-Impact Group Card */}
          {activeTournament === 'acl2' && (
            <div
              className={`p-5 rounded-3xl border shadow-lg ${
                isPro
                  ? 'bg-gradient-to-br from-blue-900/40 via-[#121620] to-[#0E1118] border-blue-800/50'
                  : 'bg-gradient-to-br from-blue-50 via-white to-blue-50/30 border-blue-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-mono uppercase font-bold text-blue-600 dark:text-cyan-300">
                  Grup E • AFC Champions League Two
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-500 text-white text-[9px] font-black uppercase tracking-wider">
                  Juara Grup E • Lolos 16 Besar
                </span>
              </div>
              <div className="flex items-end justify-between mt-1">
                <div>
                  <h4 className={`text-xl font-black tracking-tight ${isPro ? 'text-white' : 'text-slate-950'}`}>
                    PERSIB Bandung
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                    Rekor Sempurna 100% Menang ({persibAclTeam?.played ?? 4} Laga, {persibAclTeam?.points ?? 12} Poin)
                  </p>
                </div>
                <div className="text-right font-mono">
                  <span className="text-3xl font-black text-blue-600 dark:text-cyan-400">{persibAclTeam?.points ?? 12}</span>
                  <span className="text-[10px] text-slate-400 block -mt-1 font-bold">Poin</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-slate-200 dark:border-blue-900/40 text-center text-[10px]">
                <div>
                  <span className="block text-slate-400 font-medium">Main</span>
                  <span className="font-mono font-bold text-xs">{persibAclTeam?.played ?? 4} Laga</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Gol (GF:GA)</span>
                  <span className="font-mono font-bold text-xs">{persibAclTeam?.gf ?? 6} : {persibAclTeam?.ga ?? 1}</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Selisih Gol</span>
                  <span className="font-mono font-bold text-emerald-500 text-xs">+{((persibAclTeam?.gf ?? 6) - (persibAclTeam?.ga ?? 1))}</span>
                </div>
              </div>
            </div>
          )}

          {activeTournament === 'shopee_cup' && (
            <div
              className={`p-5 rounded-3xl border shadow-lg ${
                isPro
                  ? 'bg-gradient-to-br from-orange-950/40 via-[#121620] to-[#0E1118] border-orange-800/50'
                  : 'bg-gradient-to-br from-orange-50 via-white to-amber-50/30 border-orange-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-mono uppercase font-bold text-orange-600 dark:text-orange-400">
                  Grup B • Shopee Cup ASEAN
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-orange-600 text-white text-[9px] font-black uppercase tracking-wider">
                  {persibShopeeRank === 1 ? 'Puncak Klasemen Grup B' : `Peringkat #${persibShopeeRank} Grup B`}
                </span>
              </div>
              <div className="flex items-end justify-between mt-1">
                <div>
                  <h4 className={`text-xl font-black tracking-tight ${isPro ? 'text-white' : 'text-slate-950'}`}>
                    PERSIB Bandung
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                    Rekor Grup B: {persibShopeeTeam?.won ?? 2} Menang, {persibShopeeTeam?.drawn ?? 0} Seri, {persibShopeeTeam?.lost ?? 0} Kalah ({persibShopeeTeam?.played ?? 2} Laga)
                  </p>
                </div>
                <div className="text-right font-mono">
                  <span className="text-3xl font-black text-orange-600 dark:text-orange-400">{persibShopeeTeam?.points ?? 6}</span>
                  <span className="text-[10px] text-slate-400 block -mt-1 font-bold">Poin</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-slate-200 dark:border-orange-900/40 text-center text-[10px]">
                <div>
                  <span className="block text-slate-400 font-medium">Main</span>
                  <span className="font-mono font-bold text-xs">{persibShopeeTeam?.played ?? 2} Laga</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Gol (GF:GA)</span>
                  <span className="font-mono font-bold text-xs">{persibShopeeTeam?.gf ?? 9} : {persibShopeeTeam?.ga ?? 1}</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Selisih Gol</span>
                  <span className="font-mono font-bold text-emerald-500 text-xs">+{((persibShopeeTeam?.gf ?? 9) - (persibShopeeTeam?.ga ?? 1))}</span>
                </div>
              </div>
            </div>
          )}

          {activeTournament === 'liga1' && persibStanding && (
            <div
              className={`p-5 rounded-3xl border shadow-lg ${
                isPro
                  ? 'bg-gradient-to-br from-blue-900/30 via-[#121620] to-[#0E1118] border-slate-800'
                  : 'bg-gradient-to-br from-slate-50 via-white to-blue-50/20 border-slate-200'
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="text-[10px] font-mono uppercase font-bold text-blue-600 dark:text-blue-400">
                  Super League 2026/27 • Pekan {persibStanding.played} Terkini
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-700 text-white text-[9px] font-black uppercase tracking-wider">
                  Peringkat #{persibStanding.rank} (Championship Zone)
                </span>
              </div>
              <div className="flex items-end justify-between mt-1">
                <div>
                  <h4 className={`text-xl font-black tracking-tight ${isPro ? 'text-white' : 'text-slate-950'}`}>
                    PERSIB Bandung
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                    {(() => {
                      // // REFACTOR: Hitung selisih poin pemuncak klasemen secara dinamis dari data klasemen terkini
                      const leader = liga1Standings[0];
                      if (!leader) return 'Update posisi klasemen resmi BRI Super League 2026/27.';
                      if (persibStanding.rank === 1) {
                        return 'Memimpin puncak klasemen sementara BRI Super League 2026/27!';
                      }
                      const pointGap = Math.max(0, leader.points - persibStanding.points);
                      return `Terpaut ${pointGap} poin dari pemuncak klasemen (${leader.team} ${leader.points} Poin)`;
                    })()}
                  </p>
                </div>
                <div className="text-right font-mono">
                  <span className="text-3xl font-black text-blue-600 dark:text-cyan-400">{persibStanding.points}</span>
                  <span className="text-[10px] text-slate-400 block -mt-1 font-bold">Poin</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 mt-4 pt-3.5 border-t border-slate-200 dark:border-slate-800 text-center text-[10px]">
                <div>
                  <span className="block text-slate-400 font-medium">Rekor Laga</span>
                  <span className="font-mono font-bold text-xs">{persibStanding.won}M - {persibStanding.drawn}S - {persibStanding.lost}K</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Gol (GF:GA)</span>
                  <span className="font-mono font-bold text-xs">{persibStanding.gf} : {persibStanding.ga}</span>
                </div>
                <div>
                  <span className="block text-slate-400 font-medium">Selisih Gol</span>
                  <span className="font-mono font-bold text-emerald-500 text-xs">
                    {persibStanding.gd > 0 ? `+${persibStanding.gd}` : persibStanding.gd}
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* Standings Table Container */}
          <div
            className={`rounded-[32px] border p-5 shadow-xl transition-all ${
              isPro
                ? 'bg-[#121620] border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.5)]'
                : 'bg-white border-slate-200 shadow-[0_12px_35px_rgba(0,0,0,0.06)]'
            }`}
          >
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-mono font-bold uppercase text-slate-400 block">
                  Tabel Klasemen Lengkap
                </span>
                <h3 className="text-sm font-black tracking-tight mt-0.5">
                  {activeTournament === 'shopee_cup'
                    ? 'ASEAN Club Championship 2026/27'
                    : activeTournament === 'acl2'
                    ? 'AFC Champions League Two 2026/27'
                    : '18 Klub BRI Liga 1 2026/2027'}
                </h3>
              </div>
              <span className="inline-flex items-center gap-1 text-[9px] font-bold text-blue-600 dark:text-cyan-400 bg-blue-500/10 px-2.5 py-1 rounded-full border border-blue-500/20">
                <Users className="w-3 h-3" /> Ketuk Klub: Profil & Scouting
              </span>
            </div>

            <div className="overflow-x-auto no-scrollbar mt-3">
              {activeTournament === 'shopee_cup' || activeTournament === 'acl2' ? (
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-400">
                      <th className="py-2.5 px-2 text-center">#</th>
                      <th className="py-2.5 px-2">Klub</th>
                      <th className="py-2.5 px-1.5 text-center">Main</th>
                      <th className="py-2.5 px-1.5 text-center">M-S-K</th>
                      <th className="py-2.5 px-1.5 text-center">Gol</th>
                      <th className="py-2.5 px-2 text-center font-black">Poin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(activeTournament === 'shopee_cup' ? shopeeCupStandings : aclStandings).map(
                      (team: GroupTeam, index: number) => (
                        <tr
                          key={team.name}
                          onClick={() => setSelectedClubForIntel(team.name)}
                          className={`border-b transition-colors cursor-pointer hover:bg-blue-500/10 active:scale-[0.99] select-none group ${
                            team.isPersib
                              ? isPro
                                ? 'bg-blue-600/15 border-blue-800/80 text-cyan-300 font-black'
                                : 'bg-blue-50/80 border-blue-200 text-blue-950 font-black'
                              : isPro
                              ? 'border-slate-800/50 text-slate-300'
                              : 'border-slate-100 text-slate-800'
                          }`}
                        >
                          <td className="py-3 px-2 text-center">
                            <span
                              className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-black text-[10px] ${
                                index === 0
                                  ? 'bg-blue-600 text-white'
                                  : isPro
                                  ? 'bg-slate-800 text-slate-400'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {index + 1}
                            </span>
                          </td>
                          <td className="py-3 px-2 font-bold text-xs truncate max-w-[170px]">
                            <div className="flex items-center gap-2">
                              <ClubThumb name={team.name} logoUrl={team.logoUrl} />
                              <span className="truncate group-hover:text-blue-500 dark:group-hover:text-cyan-300 transition-colors">
                                {team.name}
                              </span>
                              {/* // REFACTOR: Tampilkan badge Puncak/Juara Grup hanya bila PERSIB benar-benar menempati peringkat #1 */}
                              {team.isPersib && index === 0 && (
                                <span className="ml-1 text-[8.5px] uppercase px-1.5 py-0.5 rounded-full bg-emerald-500 text-white font-mono shrink-0">
                                  {activeTournament === 'shopee_cup' ? 'Puncak Grup' : 'Juara Grup'}
                                </span>
                              )}
                              {team.isPersib && index > 0 && (
                                <span className="ml-1 text-[8.5px] uppercase px-1.5 py-0.5 rounded-full bg-blue-600/90 text-white font-mono shrink-0">
                                  Rank #{index + 1}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-1.5 text-center font-mono text-[11px]">{team.played}</td>
                          <td className="py-3 px-1.5 text-center font-mono text-[11px] text-slate-400">
                            {team.won}-{team.drawn}-{team.lost ?? 0}
                          </td>
                          <td className="py-3 px-1.5 text-center font-mono text-[11px] text-slate-400">
                            {team.gf}:{team.ga}
                          </td>
                          <td className="py-3 px-2 text-center font-mono font-black text-sm text-blue-600 dark:text-cyan-400">
                            {team.points}
                          </td>
                        </tr>
                      )
                    )}
                  </tbody>
                </table>
              ) : (
                <table className="w-full text-left text-xs whitespace-nowrap">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase font-bold text-slate-400">
                      <th className="py-2.5 px-2 text-center">#</th>
                      <th className="py-2.5 px-2">Klub</th>
                      <th className="py-2.5 px-1 text-center">M</th>
                      <th className="py-2.5 px-1 text-center">M-S-K</th>
                      <th className="py-2.5 px-1 text-center">SG</th>
                      <th className="py-2.5 px-2 text-center font-black">Poin</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(isStandingsMinimized ? liga1Standings.slice(0, 6) : liga1Standings).map((row: LeagueStandingRow) => (
                      <tr
                        key={row.team}
                        onClick={() => setSelectedClubForIntel(row.team)}
                        className={`border-b transition-colors cursor-pointer hover:bg-blue-500/10 active:scale-[0.99] select-none group ${
                          row.isPersib
                            ? isPro
                              ? 'bg-blue-600/15 border-blue-800/80 text-cyan-300 font-black'
                              : 'bg-blue-50/80 border-blue-200 text-blue-950 font-black'
                            : isPro
                            ? 'border-slate-800/50 text-slate-300'
                            : 'border-slate-100 text-slate-800'
                        }`}
                      >
                        <td className="py-2.5 px-2 text-center">
                          <span
                            className={`inline-flex items-center justify-center w-5 h-5 rounded-full font-black text-[10px] ${
                              row.isPersib
                                ? 'bg-blue-600 text-white'
                                : row.rank <= 3
                                ? 'bg-amber-400 text-slate-950'
                                : isPro
                                ? 'bg-slate-800 text-slate-400'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {row.rank}
                          </span>
                        </td>
                        <td className="py-2.5 px-2 font-bold text-xs truncate max-w-[160px]">
                          <div className="flex items-center gap-2">
                            <ClubThumb name={row.team} logoUrl={row.logoUrl} />
                            <span className="truncate group-hover:text-blue-500 dark:group-hover:text-cyan-300 transition-colors">
                              {row.team}
                            </span>
                            {row.isPersib && (
                              <span className="ml-1 text-[8px] uppercase px-1 rounded bg-blue-700 text-white font-mono shrink-0">
                                Persib
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-1 text-center font-mono text-[11px]">{row.played}</td>
                        <td className="py-2.5 px-1 text-center font-mono text-[10px] text-slate-400">
                          {row.won}-{row.drawn}-{row.lost}
                        </td>
                        <td className="py-2.5 px-1 text-center font-mono text-[11px] text-slate-400">
                          {row.gd > 0 ? `+${row.gd}` : row.gd}
                        </td>
                        <td className="py-2.5 px-2 text-center font-mono font-black text-sm text-blue-600 dark:text-cyan-400">
                          {row.points}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}

              {/* Bottom Expand / Minimize Toggle Button for Liga 1 Standings Table */}
              {liga1Standings.length > 6 && (
                <div className="p-2.5 border-t border-slate-200 dark:border-slate-800/80 text-center bg-slate-50/50 dark:bg-slate-900/40">
                  <button
                    onClick={() => setIsStandingsMinimized(!isStandingsMinimized)}
                    className={`w-full py-2 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 border transition-all active:scale-[0.99] ${
                      isPro
                        ? 'bg-slate-800/80 hover:bg-slate-800 border-slate-700 text-slate-200'
                        : 'bg-white hover:bg-slate-100 border-slate-300 text-slate-700 shadow-2xs'
                    }`}
                  >
                    {isStandingsMinimized ? (
                      <>
                        <ChevronDown className="w-3.5 h-3.5 text-blue-500" />
                        <span>Tampilkan Seluruh 18 Klub Klasemen (12 Klub Lainnya)</span>
                      </>
                    ) : (
                      <>
                        <ChevronUp className="w-3.5 h-3.5 text-blue-500" />
                        <span>Perkecil Klasemen (Top 6 Papan Atas Saja)</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )
    )}

      {/* 6. Sub-Page Tab 4: Interactive 2D Visual Pitch & Lineup List (Taktik XI & Skuad) */}
      {matchViewTab === 'lineup' && (
        <div className="space-y-4">
          {/* Card Formasi Visual Lapangan (Interactive 2D Football Pitch) */}
          <div
            className={`rounded-[32px] border p-4 sm:p-5 shadow-2xl transition-all overflow-hidden ${
              isPro
                ? 'bg-[#121620] border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.5)]'
                : 'bg-white border-slate-200 shadow-[0_12px_35px_rgba(0,0,0,0.06)]'
            }`}
          >
            {/* 3-Way Tactical Mode Switcher */}
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mb-3 text-center">
              <button
                type="button"
                onClick={() => setTaktikClashMode('dual')}
                className={`py-2 px-1 rounded-xl text-[10px] font-black transition-all ${
                  taktikClashMode === 'dual'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                ⚡ Bentrok Dual Formasi
              </button>
              <button
                type="button"
                onClick={() => setTaktikClashMode('persib')}
                className={`py-2 px-1 rounded-xl text-[10px] font-black transition-all ${
                  taktikClashMode === 'persib'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                🔵 Persib 4-2-3-1
              </button>
              <button
                type="button"
                onClick={() => setTaktikClashMode('opponent')}
                className={`py-2 px-1 rounded-xl text-[10px] font-black transition-all truncate ${
                  taktikClashMode === 'opponent'
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                🔴 {opponentTeamName}
              </button>
            </div>

            {/* Header Formasi & Telemetry */}
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800 mb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h3 className={`text-xs sm:text-sm font-black tracking-tight whitespace-nowrap ${isPro ? 'text-white' : 'text-slate-950'}`}>
                    {taktikClashMode === 'dual'
                      ? `Bentrok Taktikal: Persib (${resolvedPersibFormation}) vs ${opponentTeamName} (${resolvedOpponentFormation})`
                      : taktikClashMode === 'opponent'
                      ? `Formasi ${opponentTeamName}: ${resolvedOpponentFormation}`
                      : `Formasi Visual ${resolvedPersibFormation} Persib Bandung`}
                  </h3>
                  <span className="px-2 py-0.5 rounded-full bg-blue-600/15 border border-blue-600/30 text-blue-700 dark:text-cyan-300 font-mono text-[9px] font-black uppercase whitespace-nowrap">
                    {taktikClashMode === 'opponent' ? opponentProfile.headCoach : 'Igor Tolic'}
                  </span>
                </div>
                <p className="text-[10px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {taktikClashMode === 'dual'
                    ? 'Konfrontasi spasial 22 pemain utama dengan verified avatar transfermarkt & klub'
                    : 'Posisi spasial & pergerakan taktis real-time per detik'}
                </p>
              </div>

              {/* Tactical Phase Telemetry Badge */}
              {taktikClashMode === 'persib' && (
                <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-mono font-bold shrink-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 dark:bg-cyan-400" />
                  <span>Fase {activeTacticalStep}/3</span>
                </div>
              )}
            </div>

            {/* Tactical Phase Selector Tabs (Only when Persib formation mode) */}
            {taktikClashMode === 'persib' && (
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 mb-3 text-center">
                {[
                  { step: 1, label: 'Fase 1: Build-Up' },
                  { step: 2, label: 'Fase 2: Flank Overload' },
                  { step: 3, label: 'Fase 3: Box Finishing' },
                ].map((phase) => (
                  <button
                    key={phase.step}
                    type="button"
                    onClick={() => {
                      setIsTacticsPlaying(false);
                      setActiveTacticalStep(phase.step);
                    }}
                    className={`py-1.5 px-2 rounded-xl text-[10px] font-black transition-all ${
                      activeTacticalStep === phase.step
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {phase.label}
                  </button>
                ))}
              </div>
            )}

            {/* Tactical Phase Briefing Card */}
            {taktikClashMode === 'persib' && (
              <div
                className={`p-2.5 rounded-2xl border text-xs mb-3 transition-all ${
                  isPro
                    ? 'bg-blue-950/20 border-blue-900/50 text-cyan-200'
                    : 'bg-blue-50/70 border-blue-200 text-blue-950'
                }`}
              >
                <div className="flex items-center gap-1.5 font-bold text-[11px] text-blue-600 dark:text-cyan-400">
                  <Activity className="w-3.5 h-3.5" />
                  <span>{currentTacticalPhase.label}</span>
                </div>
                <p className="text-[10px] mt-1 text-slate-600 dark:text-slate-300 leading-relaxed">
                  {currentTacticalPhase.description}
                </p>
              </div>
            )}

            {/* // REFACTOR: Pakai komponen terpadu LiveDualFormationPitch di sub-tab Taktik agar identik dengan tab Formasi 2D Laga */}
            <LiveDualFormationPitch
              currentFixture={currentFixture}
              opponentTeamName={opponentTeamName}
              opponentSquadData={opponentSquadData}
              opponentFormation={resolvedOpponentFormation}
              persibFormation={resolvedPersibFormation}
              persibPositions={resolvedPersibPitchPositions}
              persibBench={displayedPersibSubs}
              opponentBench={opponentSquadData.substitutes}
              taktikClashMode={taktikClashMode}
              players={players}
              matchScorers={matchScorers}
              onSelectPlayer={setSelectedPlayer}
              ballPos={currentTacticalPhase.ballPos}
              isPro={isPro}
            />

            <div className="mt-2.5 text-center">
              <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400">
                💡 Ketuk foto pemain mana pun di lapangan untuk membuka lembar analisis mendalam
              </span>
            </div>
          </div>

          {/* Skuad Lawan (Starting XI & Substitutes) Card when in dual or opponent mode */}
          {(taktikClashMode === 'dual' || taktikClashMode === 'opponent') && (
            <div
              className={`rounded-[32px] border p-5 shadow-xl transition-all ${
                isPro
                  ? 'bg-[#121620] border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.5)]'
                  : 'bg-white border-slate-200 shadow-[0_12px_35px_rgba(0,0,0,0.06)]'
              }`}
            >
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-black tracking-tight text-red-500">
                    Daftar Skuad Resmi: {opponentTeamName}
                  </h3>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    Pelatih: <strong className="text-red-400">{opponentProfile.headCoach}</strong> • Formasi: {resolvedOpponentFormation}
                  </p>
                </div>
                <span className="text-[10px] font-mono px-2.5 py-0.5 rounded-full bg-red-500/15 text-red-600 dark:text-red-400 font-black">
                  Nilai Skuad {opponentProfile.squadMarketValue}
                </span>
              </div>

              <div className="space-y-4">
                {/* Starting XI Section */}
                <div>
                  <h4 className="text-[10px] font-mono font-black uppercase tracking-wider mb-2 text-red-500 flex items-center justify-between">
                    <span>11 Pemain Pertama (Starting XI)</span>
                    <span className={currentFixture.lineupVerified ? 'text-emerald-500 font-bold' : 'text-amber-500 font-bold'}>
                      {currentFixture.lineupVerified
                        ? '✅ Line-up Resmi Live'
                        : '📋 Proyeksi Pra-Laga (±60m Kick-off)'}
                    </span>
                  </h4>
                  <div className="space-y-2">
                    {opponentSquadData.startingXI.map((opp) => {
                      const oppAsPlayer = convertOpponentPlayerToPlayer(opp, opponentTeamName);
                      return (
                        <div
                          key={opp.id}
                          onClick={() => setSelectedPlayer(oppAsPlayer)}
                          className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border cursor-pointer active:scale-[0.98] transition-all ${
                            isPro
                              ? 'bg-slate-900/80 border-slate-800 hover:border-red-500/50'
                              : 'bg-slate-50 border-slate-200 hover:border-red-500 shadow-xs'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <PlayerAvatar
                              name={opp.name}
                              number={opp.number}
                              avatarUrl={opp.avatarUrl}
                              position={opp.position.includes('GK') ? 'GK' : opp.position.includes('DF') ? 'DF' : opp.position.includes('MF') ? 'MF' : 'FW'}
                              isStarting={true}
                              size="md"
                            />
                            <div>
                              <div className="text-xs font-black">{opp.name}</div>
                              <div className="text-[10px] text-slate-400 font-medium">
                                <span className="font-mono font-bold text-red-500">
                                  {opp.position}
                                </span>{' '}
                                • {opp.nationality} • {opp.tacticalRole || opp.marketValue}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono text-emerald-500 font-bold">
                              {opp.fitnessPercentage || 100}% Fit
                            </span>
                            <ChevronRight className="w-4 h-4 text-slate-400" />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Opponent Substitutes Section */}
                {opponentSquadData.substitutes.length > 0 && (
                  <div>
                    <h4 className="text-[10px] font-mono font-black uppercase tracking-wider mb-2 text-slate-400">
                      Pemain Cadangan & Rotasi ({opponentSquadData.substitutes.length} Pemain)
                    </h4>
                    <div className="space-y-2">
                      {opponentSquadData.substitutes.map((opp) => {
                        const oppAsPlayer = convertOpponentPlayerToPlayer(opp, opponentTeamName);
                        return (
                          <div
                            key={opp.id}
                            onClick={() => setSelectedPlayer(oppAsPlayer)}
                            className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border cursor-pointer active:scale-[0.98] transition-all ${
                              isPro
                                ? 'bg-slate-900/40 border-slate-800/80 hover:border-slate-700'
                                : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                            }`}
                          >
                            <div className="flex items-center gap-3">
                              <PlayerAvatar
                                name={opp.name}
                                number={opp.number}
                                avatarUrl={opp.avatarUrl}
                                position={opp.position.includes('GK') ? 'GK' : opp.position.includes('DF') ? 'DF' : opp.position.includes('MF') ? 'MF' : 'FW'}
                                isStarting={false}
                                size="md"
                              />
                              <div>
                                <div className="text-xs font-bold">{opp.name}</div>
                                <div className="text-[10px] text-slate-400 font-medium">
                                  <span className="font-mono font-bold text-slate-500">{opp.position}</span> •{' '}
                                  {opp.nationality}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-mono text-emerald-500 font-bold">
                                {opp.fitnessPercentage || 100}% Fit
                              </span>
                              <ChevronRight className="w-4 h-4 text-slate-400" />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 11 Pemain Pertama (Starting XI) & Substitutes Card (Persib) */}
          {(taktikClashMode === 'dual' || taktikClashMode === 'persib') && (
            <div
              className={`rounded-[32px] border p-5 shadow-xl transition-all ${
                isPro
                  ? 'bg-[#121620] border-slate-800 shadow-[0_12px_40px_rgba(0,0,0,0.5)]'
                  : 'bg-white border-slate-200 shadow-[0_12px_35px_rgba(0,0,0,0.06)]'
              }`}
            >
              <div className="pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
                <h3 className="text-sm font-black tracking-tight text-blue-600 dark:text-cyan-400">Daftar Skuad & Rating Fisik: PERSIB BANDUNG</h3>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Head Coach: <strong className="text-blue-600 dark:text-cyan-400">Igor Tolic</strong> • Starting XI & Rotasi
                </p>
              </div>

              <div className="space-y-4">
                {/* Starting XI Section */}
                <div>
                  <h4 className="text-[10px] font-mono font-black uppercase tracking-wider mb-2 text-amber-500 flex items-center justify-between">
                    <span>11 Pemain Pertama (Starting XI)</span>
                    <span className="text-emerald-500 font-bold">100% Siap Tempur</span>
                  </h4>
                  <div className="space-y-2">
                    {startingXI.map((player: Player) => (
                      <div
                        key={player.id}
                        onClick={() => setSelectedPlayer(player)}
                        className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border cursor-pointer active:scale-[0.98] transition-all ${
                          isPro
                            ? 'bg-slate-900/80 border-slate-800 hover:border-cyan-400/50'
                            : 'bg-slate-50 border-slate-200 hover:border-blue-600 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <PlayerAvatar
                            name={player.name}
                            number={player.number}
                            avatarUrl={player.avatarUrl}
                            position={player.position}
                            isStarting={true}
                            size="md"
                          />
                          <div>
                            <div className="text-xs font-black">{player.name}</div>
                            <div className="text-[10px] text-slate-400 font-medium">
                              <span className="font-mono font-bold text-blue-600 dark:text-cyan-400">
                                {player.position}
                              </span>{' '}
                              • {player.nationality} • {player.marketValue}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-emerald-500 font-bold">
                            {player.fitness.percentage}% Fit
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Substitutes Section */}
                <div>
                  <h4 className="text-[10px] font-mono font-black uppercase tracking-wider mb-2 text-slate-400">
                    Pemain Pengganti & Rotasi (Substitutes)
                  </h4>
                  <div className="space-y-2">
                    {substitutes.map((player: Player) => (
                      <div
                        key={player.id}
                        onClick={() => setSelectedPlayer(player)}
                        className={`flex items-center justify-between p-2.5 sm:p-3 rounded-2xl border cursor-pointer active:scale-[0.98] transition-all ${
                          isPro
                            ? 'bg-slate-900/40 border-slate-800/80 hover:border-slate-700'
                            : 'bg-white border-slate-200 hover:border-slate-300 shadow-xs'
                        }`}
                      >
                        <div className="flex items-center gap-3">
                          <PlayerAvatar
                            name={player.name}
                            number={player.number}
                            avatarUrl={player.avatarUrl}
                            position={player.position}
                            isStarting={false}
                            size="md"
                          />
                          <div>
                            <div className="text-xs font-bold">{player.name}</div>
                            <div className="text-[10px] text-slate-400 font-medium">
                              <span className="font-mono font-bold text-slate-500">{player.position}</span> •{' '}
                              {player.nationality}
                            </div>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono text-emerald-500 font-bold">
                            {player.fitness.percentage}% Fit
                          </span>
                          <ChevronRight className="w-4 h-4 text-slate-400" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. Sub-Page Tab 5: Dedicated Top Scorers & Playmaker Hub (Semua Event Resmi) */}
      {matchViewTab === 'scorers' && (
        <div className="space-y-4">
          {/* Header & Tournament Filter Controls */}
          <div
            className={`p-4 rounded-3xl border transition-all ${
              isPro
                ? 'bg-gradient-to-br from-[#121622] via-[#0E121A] to-[#0A0D14] border-slate-800'
                : 'bg-gradient-to-br from-blue-50/70 via-white to-slate-50 border-blue-200 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div>
                <div className="flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-amber-500 animate-pulse" />
                  <h3 className="text-sm font-black tracking-tight text-slate-900 dark:text-white">
                    Pusat Top Skor & Playmaker
                  </h3>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Statistik gol & assist resmi terpisah per kompetisi musim 2026/2027 (Liga 1, ACL Two, Shopee Cup)
                </p>
              </div>

              <span className="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                GOLDEN BOOT
              </span>
            </div>

            {/* Tournament Selector Pills - Masing-masing Kompetisi Terpisah (Tanpa Akumulasi Campuran) */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {[
                { id: 'liga1', label: 'BRI Liga 1 (Super League)' },
                { id: 'acl2', label: 'ACL Two (Asia)' },
                { id: 'shopee', label: 'Shopee Cup (ASEAN)' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setScorerTournamentFilter(t.id as 'liga1' | 'acl2' | 'shopee')}
                  className={`px-3 py-1.5 rounded-full text-[10.5px] font-extrabold whitespace-nowrap transition-all border shrink-0 ${
                    scorerTournamentFilter === t.id
                      ? 'bg-blue-600 text-white border-blue-500 shadow-sm'
                      : isPro
                      ? 'bg-[#161B28] text-slate-400 border-slate-800 hover:text-white'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Scope Filter Switcher: Seluruh Klub Kompetisi vs Khusus PERSIB */}
            <div className="flex items-center gap-2 mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-800/80">
              <span className="text-[10px] font-mono font-bold text-slate-400 uppercase tracking-wider shrink-0">
                Cakupan:
              </span>
              <div className="flex items-center gap-1.5 flex-1">
                <button
                  type="button"
                  onClick={() => setScorerScopeFilter('all')}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-[10.5px] font-extrabold transition-all border flex items-center justify-center gap-1.5 ${
                    scorerScopeFilter === 'all'
                      ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                      : isPro
                      ? 'bg-[#161B28] text-slate-400 border-slate-800 hover:text-white'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Globe className="w-3.5 h-3.5" />
                  <span>Seluruh Klub</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScorerScopeFilter('persib')}
                  className={`flex-1 py-1.5 px-2 rounded-xl text-[10.5px] font-extrabold transition-all border flex items-center justify-center gap-1.5 ${
                    scorerScopeFilter === 'persib'
                      ? 'bg-blue-600 text-white border-blue-500 shadow-xs'
                      : isPro
                      ? 'bg-[#161B28] text-slate-400 border-slate-800 hover:text-white'
                      : 'bg-white text-slate-600 border-slate-200 hover:text-slate-900'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5 text-blue-400" />
                  <span>Khusus PERSIB</span>
                </button>
              </div>
            </div>
          </div>

          {/* Quick Metrics Banner (3 Cards) */}
          {(() => {
            const rawList = activeTopScorers[scorerTournamentFilter] || [];
            const list = scorerScopeFilter === 'persib' ? rawList.filter((sc) => sc.isPersib) : rawList;
            const topScorer = list[0];

            return (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div
                    className={`p-3 rounded-2xl border text-center ${
                      isPro ? 'bg-[#121620] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase font-bold text-slate-400 block">Total Gol Tim</span>
                    <div className="text-xl font-black font-mono text-blue-600 dark:text-cyan-400 mt-0.5">
                      {scorerTournamentFilter === 'liga1'
                        ? '18 Gol'
                        : scorerTournamentFilter === 'acl2'
                        ? '6 Gol'
                        : '9 Gol'}
                    </div>
                    <span className="text-[9px] text-slate-400 font-medium">
                      {scorerTournamentFilter === 'liga1'
                        ? '10 Laga (Super League)'
                        : scorerTournamentFilter === 'acl2'
                        ? '4 Laga (Grup E Asia)'
                        : '2 Laga (Grup B ASEAN)'}
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-2xl border text-center flex flex-col items-center justify-between ${
                      isPro ? 'bg-[#121620] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase font-bold text-slate-400 block">Top Scorer #1</span>
                    <div className="flex items-center justify-center gap-2 my-1">
                      {topScorer && (
                        <div className="w-8 h-8 rounded-full overflow-hidden border-2 border-amber-400 shrink-0 shadow-md">
                          <img
                            src={topScorer.avatarUrl || getPlayerAvatar(topScorer.playerId || topScorer.playerName)}
                            alt={topScorer.playerName}
                            className="w-full h-full object-cover"
                            onError={(e) => {
                              (e.target as HTMLImageElement).src = getPlayerAvatar(topScorer.playerName);
                            }}
                          />
                        </div>
                      )}
                      <div className="text-xl font-black font-mono text-amber-500">
                        {topScorer ? `${topScorer.goals} Gol` : '-'}
                      </div>
                    </div>
                    <span className="text-[9px] text-slate-400 font-medium truncate block max-w-full">
                      {topScorer ? `${topScorer.playerName} (${topScorer.clubName.replace('PERSIB Bandung', 'PERSIB')})` : '-'}
                    </span>
                  </div>

                  <div
                    className={`p-3 rounded-2xl border text-center ${
                      isPro ? 'bg-[#121620] border-slate-800' : 'bg-white border-slate-200 shadow-2xs'
                    }`}
                  >
                    <span className="text-[10px] font-mono uppercase font-bold text-slate-400 block">Raja Assist</span>
                    <div className="text-xl font-black font-mono text-emerald-500 mt-0.5">
                      {scorerTournamentFilter === 'liga1' ? '5 Ast' : scorerTournamentFilter === 'acl2' ? '3 Ast' : '2 Ast'}
                    </div>
                    <span className="text-[9px] text-slate-400 font-medium truncate block">
                      {scorerTournamentFilter === 'liga1'
                        ? 'Thom Haye (#33)'
                        : scorerTournamentFilter === 'acl2'
                        ? 'Thom Haye (#33)'
                        : 'Arif Aiman / Beckham'}
                    </span>
                  </div>
                </div>

                {/* Golden Boot Podium (Top 3 Visual Display) */}
                {(() => {
                  const first = list[0];
                  const second = list[1];
                  const third = list[2];

                  if (!first) return null;

                  return (
                    <div
                      className={`p-4 rounded-3xl border transition-all ${
                        isPro
                          ? 'bg-gradient-to-b from-[#181D2A] to-[#10141D] border-slate-800'
                          : 'bg-gradient-to-b from-blue-50/50 to-white border-slate-200 shadow-sm'
                      }`}
                    >
                      <div className="text-center mb-3">
                        <span className="text-[10px] font-mono uppercase font-black tracking-wider text-amber-500 flex items-center justify-center gap-1">
                          <Crown className="w-3.5 h-3.5" />
                          PODIUM GOLDEN BOOT {scorerTournamentFilter === 'liga1' ? 'BRI LIGA 1' : scorerTournamentFilter === 'acl2' ? 'ACL TWO' : 'SHOPEE CUP'} ({scorerScopeFilter === 'persib' ? 'PERSIB' : 'SELURUH KLUB'})
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 items-end pt-2 pb-1">
                        {/* Rank 2 (Silver) */}
                        {second && (
                          <div className="flex flex-col items-center text-center">
                            <div className="relative">
                              <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-slate-300 dark:border-slate-500 shadow-md bg-slate-800">
                                <img
                                  src={second.avatarUrl || getPlayerAvatar(second.playerName)}
                                  alt={second.playerName}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(second.playerName)}&background=475569&color=ffffff&bold=true`;
                                  }}
                                />
                              </div>
                              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-slate-300 text-slate-900 font-black text-[10px] flex items-center justify-center shadow-xs">
                                2
                              </span>
                            </div>
                            <h4 className="text-[11px] font-black mt-2 leading-tight truncate w-full text-slate-900 dark:text-white">
                              {second.playerName.split(' ')[0]}
                            </h4>
                            <span className="text-[9px] text-slate-400 font-medium truncate w-full">
                              {second.clubName.replace('PERSIB Bandung', 'PERSIB')}
                            </span>
                            <div className="mt-1 px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-[10px] font-mono font-black text-slate-800 dark:text-slate-200">
                              {second.goals} Gol
                            </div>
                          </div>
                        )}

                        {/* Rank 1 (Gold - Elevated) */}
                        {first && (
                          <div className="flex flex-col items-center text-center -translate-y-2">
                            <div className="relative">
                              <div className="w-18 h-18 rounded-full overflow-hidden border-3 border-amber-400 shadow-lg shadow-amber-500/20 bg-slate-900">
                                <img
                                  src={first.avatarUrl || getPlayerAvatar(first.playerName)}
                                  alt={first.playerName}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(first.playerName)}&background=d97706&color=ffffff&bold=true`;
                                  }}
                                />
                              </div>
                              <span className="absolute -top-3 left-1/2 -translate-x-1/2 text-amber-400 text-base">
                                👑
                              </span>
                              <span className="absolute -bottom-1.5 -right-1.5 w-6 h-6 rounded-full bg-amber-400 text-slate-950 font-black text-xs flex items-center justify-center shadow-sm">
                                1
                              </span>
                            </div>
                            <h4 className="text-xs font-black mt-2.5 leading-tight truncate w-full text-amber-500 dark:text-amber-400">
                              {first.playerName}
                            </h4>
                            <span className="text-[9.5px] text-slate-400 font-medium truncate w-full">
                              {first.clubName.replace('PERSIB Bandung', 'PERSIB')}
                            </span>
                            <div className="mt-1 px-3 py-0.5 rounded-full bg-amber-500 text-slate-950 text-xs font-mono font-black shadow-xs">
                              {first.goals} Gol
                            </div>
                            <span className="text-[9px] text-slate-400 mt-0.5 font-mono">
                              {first.assists} Assist • {first.matches} Laga
                            </span>
                          </div>
                        )}

                        {/* Rank 3 (Bronze) */}
                        {third && (
                          <div className="flex flex-col items-center text-center">
                            <div className="relative">
                              <div className="w-14 h-14 rounded-full overflow-hidden border-2 border-amber-700/70 shadow-md bg-slate-800">
                                <img
                                  src={third.avatarUrl || getPlayerAvatar(third.playerName)}
                                  alt={third.playerName}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    (e.target as HTMLImageElement).src = `https://ui-avatars.com/api/?name=${encodeURIComponent(third.playerName)}&background=92400e&color=ffffff&bold=true`;
                                  }}
                                />
                              </div>
                              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-amber-700 text-white font-black text-[10px] flex items-center justify-center shadow-xs">
                                3
                              </span>
                            </div>
                            <h4 className="text-[11px] font-black mt-2 leading-tight truncate w-full text-slate-900 dark:text-white">
                              {third.playerName.split(' ')[0]}
                            </h4>
                            <span className="text-[9px] text-slate-400 font-medium truncate w-full">
                              {third.clubName.replace('PERSIB Bandung', 'PERSIB')}
                            </span>
                            <div className="mt-1 px-2 py-0.5 rounded-full bg-slate-200 dark:bg-slate-800 text-[10px] font-mono font-black text-slate-800 dark:text-slate-200">
                              {third.goals} Gol
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* Full Leaderboard Table / Cards */}
                <div
                  className={`p-4 rounded-3xl border transition-all ${
                    isPro ? 'bg-[#121620] border-slate-800' : 'bg-white border-slate-200 shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                      Daftar Pencetak Gol {scorerTournamentFilter === 'liga1' ? 'BRI Liga 1 (Super League)' : scorerTournamentFilter === 'acl2' ? 'AFC Champions League Two' : 'Shopee Cup ASEAN'} ({scorerScopeFilter === 'persib' ? 'Khusus PERSIB' : 'Seluruh Klub'})
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">
                      Peringkat & Efisiensi
                    </span>
                  </div>

                  <div className="space-y-2">
                    {list.map((sc: TopScorerEntry, scIndex: number) => (
                      <div
                        key={`${sc.tournament}-${sc.playerName}-${scIndex}`}
                        className={`p-2.5 rounded-2xl border transition-all flex items-center justify-between gap-2 ${
                          sc.isPersib
                            ? isPro
                              ? 'bg-blue-950/20 border-blue-900/40 hover:bg-blue-950/30'
                              : 'bg-blue-50/50 border-blue-200 hover:bg-blue-50/80'
                            : isPro
                            ? 'bg-[#161B28] border-slate-800 hover:bg-[#1a2130]'
                            : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full font-mono font-black text-[11px] flex items-center justify-center shrink-0 ${
                              scIndex === 0
                                ? 'bg-amber-400 text-slate-950'
                                : scIndex === 1
                                ? 'bg-slate-300 text-slate-900'
                                : scIndex === 2
                                ? 'bg-amber-700 text-white'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {scIndex + 1}
                          </span>

                          <div className="w-8 h-8 rounded-full overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700">
                            <img
                              src={sc.avatarUrl || getPlayerAvatar(sc.playerId || sc.playerName)}
                              alt={sc.playerName}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = getPlayerAvatar(sc.playerId || sc.playerName);
                              }}
                            />
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="font-black text-xs truncate text-slate-900 dark:text-white">
                                {sc.playerName}
                              </span>
                              {sc.isPersib && (
                                <span className="px-1.5 py-0.2 rounded text-[8.5px] font-black bg-blue-600 text-white shrink-0">
                                  PERSIB
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-slate-400 font-medium flex items-center gap-1">
                              <span className="font-semibold text-slate-600 dark:text-slate-300">{sc.clubName}</span>
                              <span>•</span>
                              <span>{sc.position}</span>
                              <span>•</span>
                              <span>{sc.matches} Main</span>
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-black font-mono text-blue-600 dark:text-cyan-400">
                            {sc.goals} <span className="text-[10px] font-sans font-bold text-slate-400">GOL</span>
                          </div>
                          <div className="text-[9.5px] font-mono text-slate-400">
                            {sc.assists} Ast • {Math.round(sc.minutesPlayed / Math.max(1, sc.goals))} m/gol
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            );
          })()}

          {/* Raja Assist Spotlight (Playmakers of the Season) */}
          <div
            className={`p-4 rounded-3xl border transition-all ${
              isPro ? 'bg-[#121620] border-slate-800' : 'bg-white border-slate-200 shadow-sm'
            }`}
          >
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-1.5">
                <Target className="w-4 h-4 text-emerald-500" />
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 dark:text-white">
                  Raja Assist (Playmaker Kunci)
                </h4>
              </div>
              <span className="text-[9.5px] font-mono text-emerald-500 font-bold">
                Kreasi Peluang
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {OFFICIAL_SQUAD_2026_2027
                .filter((p) => (p.stats?.assists ?? 0) > 0)
                .sort((a, b) => (b.stats?.assists ?? 0) - (a.stats?.assists ?? 0))
                .slice(0, 4)
                .map((pm) => (
                  <div
                    key={pm.id || pm.name}
                    className={`p-3 rounded-2xl border transition-all ${
                      isPro ? 'bg-[#161B28] border-slate-800' : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-slate-400">#{pm.number}</span>
                      <span className="text-xs font-mono font-black text-emerald-500">{pm.stats?.assists ?? 0} Assist</span>
                    </div>
                    <div className="font-black text-xs text-slate-900 dark:text-white mt-1 truncate">
                      {pm.name}
                    </div>
                    <div className="text-[9.5px] text-slate-400 mt-0.5 truncate">
                      {pm.position === 'MF' ? 'Playmaker Maestro' : 'Penyerang Sayap'}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
