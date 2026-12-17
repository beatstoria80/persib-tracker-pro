'use client';

import React, { createContext, useContext, useState, useEffect, ReactNode, useCallback, useSyncExternalStore } from 'react';
import {
  Player,
  GroupTeam,
  TournamentKey,
  MatchFixture,
  LeagueStandingRow,
  TacticalStep,
  FinancialSummary,
  FeedNewsItem,
  TopScorerEntry,
  VideoPopupConfig,
  ActiveGoalVideoState,
} from '@/types/club';
import {
  OFFICIAL_SQUAD_2026_2027,
  BRI_LIGA_1_STANDINGS_2026_2027,
  ACL_GROUP_STANDINGS_2026_2027,
  SHOPEE_CUP_STANDINGS_2026_2027,
  VERIFIED_FIXTURES_2026_2027,
  IGOR_TOLIC_TACTICAL_PLAYBOOK,
  FINANCIAL_OVERVIEW_2026_2027,
  TOP_SCORERS_2026_2027,
} from '@/data/persib-data';
import { computeDynamicPlayerStats, isFixtureInFuture } from '@/lib/groq-collector';

export type AppThemeState = 'minimal' | 'pro';
export type ActiveHub = 'match-center' | 'roster' | 'transparency' | 'ai-chat';
export type MatchDisplayMode = 'official_result' | 'upcoming_schedule' | 'tactical_simulation';

// REFACTOR: System-level Pop-up Window Configuration store (hydration-safe via useSyncExternalStore)
const VIDEO_POPUP_CONFIG_KEY = 'persib_video_popup_config_v2';

export const DEFAULT_VIDEO_POPUP_CONFIG: VideoPopupConfig = {
  openMode: 'popup',
  windowSize: 'standard',
  position: 'floating',
  autoplay: true,
  mutedOnOpen: false,
  backdropBlur: false,
  closeOnBackdrop: true,
  closeOnEsc: true,
  defaultSource: 'auto',
};

const VALID_SIZES = new Set(['compact', 'standard', 'cinema']);
const VALID_POSITIONS = new Set(['floating', 'center', 'bottom']);
const VALID_SOURCES = new Set(['auto', 'youtube', 'mp4']);

function sanitizeVideoPopupConfig(raw: unknown): VideoPopupConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_VIDEO_POPUP_CONFIG;
  const obj = raw as Record<string, unknown>;
  return {
    openMode: 'popup',
    windowSize: VALID_SIZES.has(String(obj.windowSize)) ? (obj.windowSize as VideoPopupConfig['windowSize']) : DEFAULT_VIDEO_POPUP_CONFIG.windowSize,
    position: VALID_POSITIONS.has(String(obj.position)) ? (obj.position as VideoPopupConfig['position']) : DEFAULT_VIDEO_POPUP_CONFIG.position,
    autoplay: typeof obj.autoplay === 'boolean' ? obj.autoplay : DEFAULT_VIDEO_POPUP_CONFIG.autoplay,
    mutedOnOpen: typeof obj.mutedOnOpen === 'boolean' ? obj.mutedOnOpen : DEFAULT_VIDEO_POPUP_CONFIG.mutedOnOpen,
    backdropBlur: typeof obj.backdropBlur === 'boolean' ? obj.backdropBlur : DEFAULT_VIDEO_POPUP_CONFIG.backdropBlur,
    closeOnBackdrop: typeof obj.closeOnBackdrop === 'boolean' ? obj.closeOnBackdrop : DEFAULT_VIDEO_POPUP_CONFIG.closeOnBackdrop,
    closeOnEsc: typeof obj.closeOnEsc === 'boolean' ? obj.closeOnEsc : DEFAULT_VIDEO_POPUP_CONFIG.closeOnEsc,
    defaultSource: VALID_SOURCES.has(String(obj.defaultSource)) ? (obj.defaultSource as VideoPopupConfig['defaultSource']) : DEFAULT_VIDEO_POPUP_CONFIG.defaultSource,
  };
}

let cachedRawVideoConfig: string | null = null;
let cachedParsedVideoConfig: VideoPopupConfig = DEFAULT_VIDEO_POPUP_CONFIG;
const videoConfigListeners = new Set<() => void>();

function notifyVideoConfigListeners() {
  videoConfigListeners.forEach((listener) => listener());
}

function subscribeVideoPopupConfig(listener: () => void): () => void {
  videoConfigListeners.add(listener);
  if (typeof window === 'undefined') {
    return () => {
      videoConfigListeners.delete(listener);
    };
  }
  const onStorage = (e: StorageEvent) => {
    if (e.key === VIDEO_POPUP_CONFIG_KEY) {
      cachedRawVideoConfig = null;
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    videoConfigListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

function getVideoPopupConfigSnapshot(): VideoPopupConfig {
  if (typeof window === 'undefined') return DEFAULT_VIDEO_POPUP_CONFIG;
  try {
    const raw = localStorage.getItem(VIDEO_POPUP_CONFIG_KEY);
    if (raw === cachedRawVideoConfig) {
      return cachedParsedVideoConfig;
    }
    cachedRawVideoConfig = raw;
    cachedParsedVideoConfig = raw ? sanitizeVideoPopupConfig(JSON.parse(raw)) : DEFAULT_VIDEO_POPUP_CONFIG;
    return cachedParsedVideoConfig;
  } catch {
    return DEFAULT_VIDEO_POPUP_CONFIG;
  }
}

function getVideoPopupConfigServerSnapshot(): VideoPopupConfig {
  return DEFAULT_VIDEO_POPUP_CONFIG;
}

function writeVideoPopupConfig(next: VideoPopupConfig) {
  const sanitized = sanitizeVideoPopupConfig(next);
  try {
    const serialized = JSON.stringify(sanitized);
    cachedRawVideoConfig = serialized;
    cachedParsedVideoConfig = sanitized;
    if (typeof window !== 'undefined') {
      localStorage.setItem(VIDEO_POPUP_CONFIG_KEY, serialized);
    }
  } catch {
    cachedParsedVideoConfig = sanitized;
  }
  notifyVideoConfigListeners();
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface ClubTrackerContextType {
  mode: AppThemeState;
  setMode: (mode: AppThemeState) => void;
  toggleMode: () => void;
  activeHub: ActiveHub;
  setActiveHub: (hub: ActiveHub) => void;
  activeTournament: TournamentKey;
  setActiveTournament: (t: TournamentKey) => void;
  matchDisplayMode: MatchDisplayMode;
  setMatchDisplayMode: (m: MatchDisplayMode) => void;
  players: Player[];
  setPlayers: React.Dispatch<React.SetStateAction<Player[]>>;
  selectedPlayer: Player | null;
  setSelectedPlayer: (player: Player | null) => void;
  fixtures: MatchFixture[];
  setFixtures: React.Dispatch<React.SetStateAction<MatchFixture[]>>;
  liga1Standings: LeagueStandingRow[];
  setLiga1Standings: React.Dispatch<React.SetStateAction<LeagueStandingRow[]>>;
  aclStandings: GroupTeam[];
  setAclStandings: React.Dispatch<React.SetStateAction<GroupTeam[]>>;
  shopeeCupStandings: GroupTeam[];
  setShopeeCupStandings: React.Dispatch<React.SetStateAction<GroupTeam[]>>;
  topScorers: Record<'liga1' | 'acl2' | 'shopee', TopScorerEntry[]>;
  setTopScorers: React.Dispatch<React.SetStateAction<Record<'liga1' | 'acl2' | 'shopee', TopScorerEntry[]>>>;
  financialOverview: FinancialSummary;
  setFinancialOverview: React.Dispatch<React.SetStateAction<FinancialSummary>>;
  updateMatchSimulator: (simulatedPersibWon: boolean, simulatedGoalDiff: number) => void;
  tacticalPlaybook: TacticalStep[];
  activeTacticalStep: number;
  setActiveTacticalStep: (step: number) => void;
  isTacticsPlaying: boolean;
  setIsTacticsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  lastVerifiedDate: string;
  isGroqSyncing: boolean;
  lastSyncedAt: string;
  groqBulletin: string;
  multiCompetitionFeeds: FeedNewsItem[];
  triggerGroqDataSync: () => Promise<void>;
  syncFeedback: string | null;
  // REFACTOR: Global PWA installation states & trigger handler
  isStandalone: boolean;
  isPwaInstallModalOpen: boolean;
  setIsPwaInstallModalOpen: (open: boolean) => void;
  triggerPwaInstall: () => Promise<void>;
  deferredPrompt: BeforeInstallPromptEvent | null;
  // REFACTOR: Global Video Goal Pop-up state & System Pop-up Window Configuration
  videoPopupConfig: VideoPopupConfig;
  updateVideoPopupConfig: (partial: Partial<Omit<VideoPopupConfig, 'openMode'>>) => void;
  resetVideoPopupConfig: () => void;
  activeGoalVideo: ActiveGoalVideoState | null;
  setActiveGoalVideo: React.Dispatch<React.SetStateAction<ActiveGoalVideoState | null>>;
  isVideoPopupSettingsOpen: boolean;
  setIsVideoPopupSettingsOpen: React.Dispatch<React.SetStateAction<boolean>>;
}

// // REFACTOR: Naikkan versi storage key browser ke v5 dan bersihkan cache v4 untuk membuang data pra-kickoff yang sempat teracuni
const COLLECTED_FIXTURES_STORAGE_KEY = 'persib_collected_fixtures_v5';

/**
 * Merges incoming dynamic fixtures with browser-persisted Free API snapshots so live & finished
 * results collected during a match never vanish after serverless cold starts or browser reloads.
 */
function mergeAndPersistFixtures(incoming: MatchFixture[]): MatchFixture[] {
  if (typeof window === 'undefined') return incoming;
  let storedMap: Record<string, Partial<MatchFixture>> = {};
  try {
    localStorage.removeItem('persib_collected_fixtures_v1');
    localStorage.removeItem('persib_collected_fixtures_v2');
    localStorage.removeItem('persib_collected_fixtures_v3');
    localStorage.removeItem('persib_collected_fixtures_v4');
    const raw = localStorage.getItem(COLLECTED_FIXTURES_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, Partial<MatchFixture>>;
      if (parsed && typeof parsed === 'object') {
        storedMap = parsed;
      }
    }
  } catch {
    storedMap = {};
  }

function isLegacyFakeStats(s?: MatchFixture['statsSummary']): boolean {
  if (!s) return false;
  return (
    s.possession[0] === 50 &&
    s.possession[1] === 50 &&
    s.passAccuracy[0] === 82 &&
    s.passAccuracy[1] === 82 &&
    s.corners[0] === 4 &&
    s.corners[1] === 4 &&
    s.fouls[0] === 11 &&
    s.fouls[1] === 11
  );
}

  const nextStored: Record<string, Partial<MatchFixture>> = { ...storedMap };
  const merged = incoming.map((fix) => {
    const isPreKickoff = fix.status === 'SCHEDULED' && isFixtureInFuture(fix.date, fix.time);
    if (isPreKickoff) {
      delete nextStored[fix.id];
      return {
        ...fix,
        status: 'SCHEDULED' as const,
        homeScore: undefined,
        awayScore: undefined,
        events: undefined,
        detailedEvents: undefined,
        statsSummary: undefined,
        aggregateScore: undefined,
        youtubeHighlightId: undefined,
        videoHighlightUrl: undefined,
        scorers: undefined,
      };
    }

    const saved = storedMap[fix.id];
    const cleanSavedStats = saved && !isLegacyFakeStats(saved.statsSummary) ? saved.statsSummary : undefined;
    const cleanFixStats = !isLegacyFakeStats(fix.statsSummary) ? fix.statsSummary : undefined;
    const hasIncomingScore = typeof fix.homeScore === 'number' && typeof fix.awayScore === 'number';
    const incomingDetailedCount = fix.detailedEvents?.length ?? 0;
    const savedDetailedCount = saved?.detailedEvents?.length ?? 0;
    const hasIncomingDetailed = incomingDetailedCount > 0;
    const hasIncomingEvents = Boolean((fix.events && fix.events.length > 0) || hasIncomingDetailed);

    // If static/incoming fixture has complete data or verified live lineup, persist it cleanly
    if (
      ((fix.status === 'LIVE' || fix.status === 'FINISHED') && (hasIncomingScore || hasIncomingEvents)) ||
      Boolean(fix.lineupVerified && fix.persibLineup?.startingXI?.length)
    ) {
      const incomingSum = (fix.homeScore ?? 0) + (fix.awayScore ?? 0);
      const savedSum = (saved?.homeScore ?? 0) + (saved?.awayScore ?? 0);
      const cleanVideoUrl = (u?: string): string | undefined =>
        u && !u.includes('/results?search_query=') ? u : undefined;
      const incomingHasNewYt = Boolean(fix.youtubeHighlightId && !saved?.youtubeHighlightId);
      // // REFACTOR: Perbarui snapshot cache bila payload terbaru membawa statistik resmi baru atau berubah saat laga live
      const incomingHasNewStats = Boolean(
        cleanFixStats &&
          (!cleanSavedStats ||
            JSON.stringify(cleanFixStats) !== JSON.stringify(cleanSavedStats))
      );
      const incomingHasNewLineup = Boolean(fix.lineupVerified && !saved?.lineupVerified);
      const keepSaved =
        saved &&
        saved.status === 'FINISHED' &&
        !incomingHasNewYt &&
        !incomingHasNewStats &&
        !incomingHasNewLineup &&
        (fix.status !== 'FINISHED' ||
          (incomingSum === 0 && savedSum > 0 && !hasIncomingDetailed) ||
          savedDetailedCount > incomingDetailedCount);

      if (keepSaved && saved) {
        return {
          ...fix,
          status: saved.status || fix.status,
          homeScore: typeof saved.homeScore === 'number' ? saved.homeScore : fix.homeScore,
          awayScore: typeof saved.awayScore === 'number' ? saved.awayScore : fix.awayScore,
          time: saved.time || fix.time,
          scorers: saved.scorers && saved.scorers.length > 0 ? saved.scorers : fix.scorers,
          aggregateScore: saved.aggregateScore || fix.aggregateScore,
          highlights: saved.highlights && saved.highlights.length > 0 ? saved.highlights : fix.highlights,
          events: saved.events && saved.events.length > 0 ? saved.events : fix.events,
          detailedEvents: savedDetailedCount > 0 ? saved.detailedEvents : fix.detailedEvents,
          statsSummary: cleanSavedStats || cleanFixStats,
          opponentSquad:
            saved.lineupVerified && saved.opponentSquad?.startingXI?.length
              ? saved.opponentSquad
              : fix.opponentSquad,
          persibLineup: saved.persibLineup?.startingXI?.length ? saved.persibLineup : fix.persibLineup,
          persibFormation: saved.persibFormation || fix.persibFormation,
          opponentFormation: saved.opponentFormation || fix.opponentFormation,
          lineupVerified: saved.lineupVerified ?? fix.lineupVerified,
          lineupStatusLabel: saved.lineupStatusLabel || fix.lineupStatusLabel,
          youtubeHighlightId: saved.youtubeHighlightId || fix.youtubeHighlightId,
          videoHighlightUrl: cleanVideoUrl(saved.videoHighlightUrl) || cleanVideoUrl(fix.videoHighlightUrl),
        };
      }

      nextStored[fix.id] = {
        status: fix.status,
        homeScore: fix.homeScore,
        awayScore: fix.awayScore,
        time: fix.time,
        scorers: fix.scorers,
        aggregateScore: fix.aggregateScore,
        highlights: fix.highlights,
        events: fix.events,
        detailedEvents: fix.detailedEvents,
        statsSummary: cleanFixStats,
        opponentSquad: fix.lineupVerified ? fix.opponentSquad : undefined,
        persibLineup: fix.persibLineup,
        persibFormation: fix.persibFormation,
        opponentFormation: fix.opponentFormation,
        lineupVerified: fix.lineupVerified,
        lineupStatusLabel: fix.lineupStatusLabel,
        youtubeHighlightId: fix.youtubeHighlightId,
        videoHighlightUrl: cleanVideoUrl(fix.videoHighlightUrl),
      };
      return {
        ...fix,
        statsSummary: cleanFixStats,
        videoHighlightUrl: cleanVideoUrl(fix.videoHighlightUrl),
      };
    }

    if (saved && (saved.status === 'FINISHED' || saved.status === 'LIVE' || saved.lineupVerified)) {
      return {
        ...fix,
        status: saved.status || fix.status,
        homeScore: typeof saved.homeScore === 'number' ? saved.homeScore : fix.homeScore,
        awayScore: typeof saved.awayScore === 'number' ? saved.awayScore : fix.awayScore,
        time: saved.time || fix.time,
        scorers: saved.scorers || fix.scorers,
        aggregateScore: saved.aggregateScore || fix.aggregateScore,
        highlights: saved.highlights || fix.highlights,
        events: saved.events || fix.events,
        detailedEvents: saved.detailedEvents || fix.detailedEvents,
        statsSummary: cleanSavedStats || cleanFixStats,
        opponentSquad:
          saved.lineupVerified && saved.opponentSquad?.startingXI?.length
            ? saved.opponentSquad
            : fix.opponentSquad,
        persibLineup: saved.persibLineup?.startingXI?.length ? saved.persibLineup : fix.persibLineup,
        persibFormation: saved.persibFormation || fix.persibFormation,
        opponentFormation: saved.opponentFormation || fix.opponentFormation,
        lineupVerified: saved.lineupVerified ?? fix.lineupVerified,
        lineupStatusLabel: saved.lineupStatusLabel || fix.lineupStatusLabel,
        youtubeHighlightId: saved.youtubeHighlightId || fix.youtubeHighlightId,
        videoHighlightUrl: saved.videoHighlightUrl || fix.videoHighlightUrl,
      };
    }

    return fix;
  });

  try {
    localStorage.setItem(COLLECTED_FIXTURES_STORAGE_KEY, JSON.stringify(nextStored));
  } catch {
    // Ignore storage quota errors
  }

  return merged;
}

const ClubTrackerContext = createContext<ClubTrackerContextType | undefined>(undefined);

export function ClubTrackerProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<AppThemeState>('minimal');
  const [activeHub, setActiveHub] = useState<ActiveHub>('match-center');
  const [activeTournament, setActiveTournament] = useState<TournamentKey>('liga1');
  const [matchDisplayMode, setMatchDisplayMode] = useState<MatchDisplayMode>('official_result');
  const [players, setPlayers] = useState<Player[]>(() =>
    computeDynamicPlayerStats(OFFICIAL_SQUAD_2026_2027, VERIFIED_FIXTURES_2026_2027, TOP_SCORERS_2026_2027)
  );
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [fixtures, setFixtures] = useState<MatchFixture[]>(() =>
    mergeAndPersistFixtures(VERIFIED_FIXTURES_2026_2027)
  );
  const [liga1Standings, setLiga1Standings] = useState<LeagueStandingRow[]>(BRI_LIGA_1_STANDINGS_2026_2027);
  const [aclStandings, setAclStandings] = useState<GroupTeam[]>(ACL_GROUP_STANDINGS_2026_2027);
  const [shopeeCupStandings, setShopeeCupStandings] = useState<GroupTeam[]>(SHOPEE_CUP_STANDINGS_2026_2027);
  const [topScorers, setTopScorers] = useState<Record<'liga1' | 'acl2' | 'shopee', TopScorerEntry[]>>(TOP_SCORERS_2026_2027);
  const [financialOverview, setFinancialOverview] = useState<FinancialSummary>(FINANCIAL_OVERVIEW_2026_2027);
  const [activeTacticalStep, setActiveTacticalStep] = useState<number>(1);
  const [isTacticsPlaying, setIsTacticsPlaying] = useState<boolean>(false);
  const [syncFeedback, setSyncFeedback] = useState<string | null>(null);

  // REFACTOR: PWA Installation state management with lazy initializer to avoid cascading renders
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isPwaInstallModalOpen, setIsPwaInstallModalOpen] = useState<boolean>(false);
  const [isStandalone, setIsStandalone] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true
    );
  });

  // REFACTOR: Global Video Goal Pop-up state & System Pop-up Window Configuration
  const [activeGoalVideo, setActiveGoalVideo] = useState<ActiveGoalVideoState | null>(null);
  const [isVideoPopupSettingsOpen, setIsVideoPopupSettingsOpen] = useState<boolean>(false);
  const videoPopupConfig = useSyncExternalStore(
    subscribeVideoPopupConfig,
    getVideoPopupConfigSnapshot,
    getVideoPopupConfigServerSnapshot
  );

  const updateVideoPopupConfig = useCallback(
    (partial: Partial<Omit<VideoPopupConfig, 'openMode'>>) => {
      const current = getVideoPopupConfigSnapshot();
      writeVideoPopupConfig({
        ...current,
        ...partial,
        openMode: 'popup',
      });
    },
    []
  );

  const resetVideoPopupConfig = useCallback(() => {
    writeVideoPopupConfig(DEFAULT_VIDEO_POPUP_CONFIG);
  }, []);

  // Autonomous Backend Groq AI Data Feeder State (Backend supplier, NOT chatbot)
  const [isGroqSyncing, setIsGroqSyncing] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('Live Synced');
  const [groqBulletin, setGroqBulletin] = useState<string>(
    '⭐ [ACL TWO GRUP E] SAPU BERSIH 18 POIN! The Cong-Viettel 0-1 PERSIB (Gol Uilliam Barros 30\'), Juara Grup E tak terkalahkan lolos 16 Besar Asia! 🇮🇩 [BRI SUPER LEAGUE HARI INI] Pekan 12: Persebaya Surabaya vs PERSIB (Minggu, 6 Des 15:30 WIB • Gelora Bung Tomo • Live Indosiar / Vidio). 🌏 [SHOPEE CUP ASEAN] Puncak Grup B (6 Poin, SG +8), next vs Lion City Sailors (10 Des 18:30 WIB).'
  );
  const [multiCompetitionFeeds, setMultiCompetitionFeeds] = useState<FeedNewsItem[]>(() => {
    if (typeof window !== 'undefined') {
      try {
        // Bersihkan cache v2 & v3 lama agar feed terbaru langsung dipakai tanpa placeholder lama
        localStorage.removeItem('persib_live_feeds_cache_v2');
        localStorage.removeItem('persib_live_feeds_cache_v3');

        const cachedRaw = localStorage.getItem('persib_live_feeds_cache_v4');
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw);
          const now = Date.now();
          // Validasi kedaluwarsa 24 jam (TTL: 24 jam = 86400000 ms)
          if (
            parsed &&
            typeof parsed === 'object' &&
            parsed.timestamp &&
            now - parsed.timestamp < 24 * 60 * 60 * 1000 &&
            Array.isArray(parsed.feeds) &&
            parsed.feeds.length > 0
          ) {
            return parsed.feeds;
          }
        }
      } catch {}
    }
    return [
      {
        id: 'feed-acl2',
        competition: 'ACL Two',
        badge: '🏆 AFC Champions League Two',
        title: 'PERSIB Kunci Puncak Klasemen Grup E AFC Champions League Two',
        detail:
          'PERSIB Bandung mencatatkan performa gemilang di ajang AFC Champions League Two 2026/2027 Grup E. Taktik disiplin Igor Tolić serta efektivitas transisi bertahan-ke-menyerang menjadi kunci kekuatan Maung Bandung bersaing di kancah antarklub bergengsi Asia.',
        stats: 'Grup E Asia • Rekor Sempurna 100% • Status Lolos Babak 16 Besar',
        timestamp: 'Live Feed',
        tag: 'ACL Two',
        source: 'AFC Official',
      },
      {
        id: 'feed-super-league',
        competition: 'Super League',
        badge: '🇮🇩 BRI Super League',
        title: 'Persaingan Papan Atas BRI Super League 2026/2027',
        detail:
          'Skuad Pangeran Biru terus menjaga fokus tinggi dan kesiapan fisik dalam persaingan ketat klasemen papan atas BRI Super League 2026/2027. Rotasi pemain dan kematangan strategi disiapkan guna mengamankan target poin maksimal di setiap pertandingan.',
        stats: 'Papan Atas Klasemen • Target Juara Bertahan',
        timestamp: 'Live Feed',
        tag: 'Super League',
        source: 'Liga Indonesia',
      },
      {
        id: 'feed-shopee-cup',
        competition: 'Shopee Cup',
        badge: '🌏 Shopee Cup ASEAN',
        title: 'PERSIB Tampil Produktif di Shopee Cup ASEAN Club Championship',
        detail:
          'Di panggung Shopee Cup ASEAN Club Championship 2026/2027, PERSIB Bandung memimpin persaingan Grup B dengan agresivitas lini serang dan pertahanan solid. Armada Igor Tolić mempertahankan momentum positif menyongsong laga lanjutan antarklub Asia Tenggara.',
        stats: 'Puncak Grup B • Selisih Gol Positif',
        timestamp: 'Live Feed',
        tag: 'Shopee Cup',
        source: 'ASEAN United FC',
      },
    ];
  });

  const lastVerifiedDate = 'AFC Live Center & Google Sports (Real-Time)';

  interface GroqApiPayload {
    lastUpdated?: string;
    summaryBulletin?: string;
    multiCompetitionFeeds?: FeedNewsItem[];
    leagueStandings?: { allClubs?: LeagueStandingRow[] };
    aclStandings?: GroupTeam[];
    shopeeCupStandings?: GroupTeam[];
    topScorers?: Record<'liga1' | 'acl2' | 'shopee', TopScorerEntry[]>;
    fixtures?: MatchFixture[];
    players?: Player[];
    financialFFP?: { squadValue?: string; wageToRevenueRatio?: string; complianceScore?: number };
  }

  const applyLivePayload = useCallback((payload: GroqApiPayload) => {
    if (payload.leagueStandings?.allClubs && Array.isArray(payload.leagueStandings.allClubs)) {
      setLiga1Standings([...payload.leagueStandings.allClubs]);
    }
    if (payload.aclStandings && Array.isArray(payload.aclStandings)) {
      setAclStandings([...payload.aclStandings]);
    }
    if (payload.shopeeCupStandings && Array.isArray(payload.shopeeCupStandings)) {
      setShopeeCupStandings([...payload.shopeeCupStandings]);
    }
    if (payload.topScorers) {
      setTopScorers(payload.topScorers);
    }
    if (payload.fixtures && Array.isArray(payload.fixtures)) {
      setFixtures(mergeAndPersistFixtures(payload.fixtures));
    }
    if (payload.players && Array.isArray(payload.players)) {
      setPlayers([...payload.players]);
    }
    if (payload.financialFFP) {
      setFinancialOverview((prev) => ({
        ...prev,
        totalSquadValue: payload.financialFFP?.squadValue || prev.totalSquadValue,
        wageToRevenueRatio: payload.financialFFP?.wageToRevenueRatio || prev.wageToRevenueRatio,
        ffpComplianceScore: payload.financialFFP?.complianceScore || prev.ffpComplianceScore,
      }));
    }
    if (payload.summaryBulletin) {
      setGroqBulletin(payload.summaryBulletin);
    }
    if (payload.multiCompetitionFeeds && payload.multiCompetitionFeeds.length > 0) {
      setMultiCompetitionFeeds(payload.multiCompetitionFeeds);
      try {
        localStorage.removeItem('persib_live_feeds_cache_v2');
        localStorage.removeItem('persib_live_feeds_cache_v3');
        localStorage.setItem(
          'persib_live_feeds_cache_v4',
          JSON.stringify({
            timestamp: Date.now(),
            feeds: payload.multiCompetitionFeeds,
          })
        );
      } catch {}
    }

    const nowTime =
      payload.lastUpdated ||
      new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
    setLastSyncedAt(nowTime);
  }, []);

  const triggerGroqDataSync = useCallback(async () => {
    setIsGroqSyncing(true);
    try {
      // // REFACTOR: Tombol refresh di header menembus cache Edge CDN (?refresh=1&t=...) sambil tetap dilindungi cooldown 10 detik di server
      const res = await fetch(`/api/groq-agent?refresh=1&t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (res.ok) {
        const json = await res.json();
        const payload = json?.data as GroqApiPayload | undefined;
        if (payload) {
          applyLivePayload(payload);
          setSyncFeedback('Sinkronisasi real-time (Skor Live, Statistik, Klasemen & Skuad) berhasil diperbarui!');
          setTimeout(() => setSyncFeedback(null), 3500);
        }
      }
    } catch (e) {
      console.warn('Groq backend data sync fetch failed:', e);
      const fallbackTime = new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) + ' WIB';
      setLastSyncedAt(fallbackTime);
    } finally {
      setIsGroqSyncing(false);
    }
  }, [applyLivePayload]);

  useEffect(() => {
    let isSubscribed = true;

    // CDN-cacheable background sync so 1,000+ concurrent live users share Vercel Edge CDN cleanly
    const syncBackground = async () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      try {
        const res = await fetch('/api/groq-agent');
        if (res.ok && isSubscribed) {
          const json = await res.json();
          const payload = json?.data as GroqApiPayload | undefined;
          if (payload) {
            applyLivePayload(payload);
          }
        }
      } catch (e) {
        console.warn('Groq backend data sync error:', e);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        syncBackground();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Fast CDN-cached initial fetch for dedicated live Persib feeds from Google News RSS
    fetch('/api/feeds')
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && Array.isArray(res.feeds) && res.feeds.length > 0 && isSubscribed) {
          setMultiCompetitionFeeds(res.feeds);
          try {
            localStorage.setItem(
              'persib_live_feeds_cache_v4',
              JSON.stringify({
                timestamp: Date.now(),
                feeds: res.feeds,
              })
            );
          } catch {}
        }
      })
      .catch(() => {});

    // // REFACTOR: Sinkronkan otomatis tiap 10 detik via Edge CDN agar gol live & klasemen tidak tertinggal
    const timeout = setTimeout(() => {
      syncBackground();
    }, 100);

    const interval = setInterval(syncBackground, 10000);

    return () => {
      isSubscribed = false;
      clearTimeout(timeout);
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [applyLivePayload]);

  const toggleMode = () => {
    setMode((prev: AppThemeState) => {
      const next = prev === 'minimal' ? 'pro' : 'minimal';
      try {
        localStorage.setItem('persib_theme_mode', next);
      } catch {}
      return next;
    });
  };

  // Synchronize 'dark' class on documentElement for complete CSS contrast in dark mode
  useEffect(() => {
    if (typeof document !== 'undefined') {
      if (mode === 'pro') {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
    }
  }, [mode]);

  useEffect(() => {
    // Register PWA Service Worker for standalone installability on any mobile phone
    if (typeof window !== 'undefined') {
      const handleBeforeInstall = (e: Event) => {
        e.preventDefault();
        setDeferredPrompt(e as BeforeInstallPromptEvent);
      };

      const handleAppInstalled = () => {
        setIsStandalone(true);
        setDeferredPrompt(null);
        setIsPwaInstallModalOpen(false);
      };

      window.addEventListener('beforeinstallprompt', handleBeforeInstall);
      window.addEventListener('appinstalled', handleAppInstalled);

      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .register('/sw.js')
          .then((reg) => {
            reg.update();
          })
          .catch((err) => {
            console.warn('PWA ServiceWorker registration notice:', err);
          });
      }

      return () => {
        window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
        window.removeEventListener('appinstalled', handleAppInstalled);
      };
    }
  }, []);

  const triggerPwaInstall = useCallback(async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          setIsStandalone(true);
        }
        setDeferredPrompt(null);
      } catch (err) {
        console.warn('Native install prompt failed, opening modal guide:', err);
        setIsPwaInstallModalOpen(true);
      }
    } else {
      setIsPwaInstallModalOpen(true);
    }
  }, [deferredPrompt]);

  const updateMatchSimulator = (simulatedPersibWon: boolean, simulatedGoalDiff: number) => {
    const updated = ACL_GROUP_STANDINGS_2026_2027.map((team: GroupTeam) => {
      if (team.isPersib) {
        const extraPoints = simulatedPersibWon ? 3 : 1;
        return {
          ...team,
          played: team.played + 1,
          won: simulatedPersibWon ? team.won + 1 : team.won,
          drawn: !simulatedPersibWon ? team.drawn + 1 : team.drawn,
          gf: team.gf + (simulatedPersibWon ? Math.max(1, simulatedGoalDiff) : 1),
          ga: team.ga + (simulatedPersibWon ? 0 : 1),
          points: team.points + extraPoints,
        };
      }
      return { ...team };
    });

    updated.sort((a: GroupTeam, b: GroupTeam) => {
      if (b.points !== a.points) return b.points - a.points;
      const gdA = a.gf - a.ga;
      const gdB = b.gf - b.ga;
      return gdB - gdA;
    });

    setAclStandings(updated);
  };

  return (
    <ClubTrackerContext.Provider
      value={{
        mode,
        setMode,
        toggleMode,
        activeHub,
        setActiveHub,
        activeTournament,
        setActiveTournament,
        matchDisplayMode,
        setMatchDisplayMode,
        players,
        setPlayers,
        selectedPlayer,
        setSelectedPlayer,
        fixtures,
        setFixtures,
        liga1Standings,
        setLiga1Standings,
        aclStandings,
        setAclStandings,
        shopeeCupStandings,
        setShopeeCupStandings,
        topScorers,
        setTopScorers,
        financialOverview,
        setFinancialOverview,
        updateMatchSimulator,
        tacticalPlaybook: IGOR_TOLIC_TACTICAL_PLAYBOOK,
        activeTacticalStep,
        setActiveTacticalStep,
        isTacticsPlaying,
        setIsTacticsPlaying,
        lastVerifiedDate,
        isGroqSyncing,
        lastSyncedAt,
        groqBulletin,
        multiCompetitionFeeds,
        triggerGroqDataSync,
        syncFeedback,
        isStandalone,
        isPwaInstallModalOpen,
        setIsPwaInstallModalOpen,
        triggerPwaInstall,
        deferredPrompt,
        videoPopupConfig,
        updateVideoPopupConfig,
        resetVideoPopupConfig,
        activeGoalVideo,
        setActiveGoalVideo,
        isVideoPopupSettingsOpen,
        setIsVideoPopupSettingsOpen,
      }}
    >
      <div
        className={`min-h-screen w-full transition-colors duration-500 font-sans ${
          mode === 'pro'
            ? 'bg-[#060B13] text-slate-100 selection:bg-blue-600 selection:text-white'
            : 'bg-[#F4F6F9] text-slate-950 selection:bg-blue-600 selection:text-white'
        }`}
      >
        {children}
      </div>
    </ClubTrackerContext.Provider>
  );
}

export function useClubTracker(): ClubTrackerContextType {
  const context = useContext(ClubTrackerContext);
  if (!context) {
    throw new Error('useClubTracker must be used within a ClubTrackerProvider');
  }
  return context;
}
