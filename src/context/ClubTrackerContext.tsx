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
import { parseIndonesianFixtureDate } from '@/lib/groq';
import { computeDynamicPlayerStats } from '@/lib/groq-collector';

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

const COLLECTED_FIXTURES_STORAGE_KEY = 'persib_collected_fixtures_v2';

/**
 * Merges incoming dynamic fixtures with browser-persisted Free API snapshots so live & finished
 * results collected during a match never vanish after serverless cold starts or browser reloads.
 */
function mergeAndPersistFixtures(incoming: MatchFixture[]): MatchFixture[] {
  if (typeof window === 'undefined') return incoming;
  let storedMap: Record<string, Partial<MatchFixture>> = {};
  try {
    localStorage.removeItem('persib_collected_fixtures_v1');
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

  const nextStored: Record<string, Partial<MatchFixture>> = { ...storedMap };
  const merged = incoming.map((fix) => {
    const saved = storedMap[fix.id];
    const hasIncomingScore = typeof fix.homeScore === 'number' && typeof fix.awayScore === 'number';
    const hasIncomingEvents = Boolean((fix.events && fix.events.length > 0) || (fix.detailedEvents && fix.detailedEvents.length > 0));

    // If static/incoming fixture has complete data, persist it when LIVE or FINISHED
    if ((fix.status === 'LIVE' || fix.status === 'FINISHED') && (hasIncomingScore || hasIncomingEvents)) {
      const incomingSum = (fix.homeScore ?? 0) + (fix.awayScore ?? 0);
      const savedSum = (saved?.homeScore ?? 0) + (saved?.awayScore ?? 0);
      const keepSaved =
        saved &&
        saved.status === 'FINISHED' &&
        (fix.status !== 'FINISHED' || (incomingSum === 0 && savedSum > 0 && !hasIncomingEvents));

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
          detailedEvents: saved.detailedEvents && saved.detailedEvents.length > 0 ? saved.detailedEvents : fix.detailedEvents,
          statsSummary: saved.statsSummary || fix.statsSummary,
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
        statsSummary: fix.statsSummary,
      };
      return fix;
    }

    // If incoming is empty/missing score on a finished/past slot, restore saved snapshot if available
    if (saved && (saved.status === 'FINISHED' || saved.status === 'LIVE')) {
      return {
        ...fix,
        status: saved.status,
        homeScore: typeof saved.homeScore === 'number' ? saved.homeScore : fix.homeScore,
        awayScore: typeof saved.awayScore === 'number' ? saved.awayScore : fix.awayScore,
        time: saved.time || fix.time,
        scorers: saved.scorers || fix.scorers,
        aggregateScore: saved.aggregateScore || fix.aggregateScore,
        highlights: saved.highlights || fix.highlights,
        events: saved.events || fix.events,
        detailedEvents: saved.detailedEvents || fix.detailedEvents,
        statsSummary: saved.statsSummary || fix.statsSummary,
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
        // Bersihkan cache v2 lama yang statis
        localStorage.removeItem('persib_live_feeds_cache_v2');

        const cachedRaw = localStorage.getItem('persib_live_feeds_cache_v3');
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
          'PERSIB Bandung mencatatkan performa gemilang di ajang AFC Champions League Two 2026/2027 Grup E. Taktik disiplin Bojan Hodak serta efektivitas transisi bertahan-ke-menyerang menjadi kunci kekuatan Maung Bandung bersaing di kancah antarklub bergengsi Asia.',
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
          'Di panggung Shopee Cup ASEAN Club Championship 2026/2027, PERSIB Bandung memimpin persaingan Grup B dengan agresivitas lini serang dan pertahanan solid. Armada Bojan Hodak mempertahankan momentum positif menyongsong laga lanjutan antarklub Asia Tenggara.',
        stats: 'Puncak Grup B • Selisih Gol Positif',
        timestamp: 'Live Feed',
        tag: 'Shopee Cup',
        source: 'ASEAN United FC',
      },
    ];
  });

  const lastVerifiedDate = 'AFC Live Center & Google Sports (Real-Time)';

  const triggerGroqDataSync = useCallback(async () => {
    setIsGroqSyncing(true);
    try {
      const res = await fetch(`/api/groq-agent?t=${Date.now()}`);
      if (res.ok) {
        const json = await res.json();
        const payload = json?.data;
        if (payload) {
          // 1. Sinkronisasi Data Klasemen Real-Time (Liga 1, ACL Two, Shopee Cup)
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

          // 2. Sinkronisasi Jadwal & Hasil Pertandingan dengan Client Persistence Shield
          if (payload.fixtures && Array.isArray(payload.fixtures)) {
            setFixtures(mergeAndPersistFixtures(payload.fixtures));
          }

          // 3. Sinkronisasi Skuad Pemain & Medis (Fitness Live Updates)
          if (payload.players && Array.isArray(payload.players)) {
            setPlayers([...payload.players]);
          } else {
            setPlayers((prev) =>
              prev.map((p) => {
                if (p.id.includes('peralta')) {
                  return {
                    ...p,
                    fitness: {
                      ...p.fitness,
                      percentage: 100,
                      notes: 'Kondisi 100% prima dan siap tempur. Sah dan bebas bermain di ajang Asia (ACL Two vs FC Seoul & Shopee Cup).',
                    },
                  };
                }
                return p;
              })
            );
          }

          // 4. Sinkronisasi Data Finansial & FFP
          if (payload.financialFFP) {
            setFinancialOverview((prev) => ({
              ...prev,
              totalSquadValue: payload.financialFFP.squadValue || prev.totalSquadValue,
              wageToRevenueRatio: payload.financialFFP.wageToRevenueRatio || prev.wageToRevenueRatio,
              ffpComplianceScore: payload.financialFFP.complianceScore || prev.ffpComplianceScore,
            }));
          }

          // 5. Sinkronisasi Teks Intelijen AI & Live Time Ticker
          if (payload.summaryBulletin) {
            setGroqBulletin(payload.summaryBulletin);
          }
          if (payload.multiCompetitionFeeds && payload.multiCompetitionFeeds.length > 0) {
            setMultiCompetitionFeeds(payload.multiCompetitionFeeds);
            try {
              localStorage.removeItem('persib_live_feeds_cache_v2');
              localStorage.setItem(
                'persib_live_feeds_cache_v3',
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

          // 6. Feedback Visual Responsif
          setSyncFeedback('Data seluruh 4 fitur (Klasemen, Jadwal, Skuad & Finansial) berhasil diperbarui real-time!');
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
  }, []);

  useEffect(() => {
    let isSubscribed = true;

    const syncBackground = async () => {
      try {
        const res = await fetch(`/api/groq-agent?t=${Date.now()}`);
        if (res.ok && isSubscribed) {
          const json = await res.json();
          const payload = json?.data;
          if (payload) {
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
                totalSquadValue: payload.financialFFP.squadValue || prev.totalSquadValue,
                wageToRevenueRatio: payload.financialFFP.wageToRevenueRatio || prev.wageToRevenueRatio,
                ffpComplianceScore: payload.financialFFP.complianceScore || prev.ffpComplianceScore,
              }));
            }
            if (payload.summaryBulletin) {
              setGroqBulletin(payload.summaryBulletin);
            }
            if (payload.multiCompetitionFeeds && payload.multiCompetitionFeeds.length > 0) {
              setMultiCompetitionFeeds(payload.multiCompetitionFeeds);
              try {
                localStorage.setItem(
                  'persib_live_feeds_cache_v2',
                  JSON.stringify(payload.multiCompetitionFeeds)
                );
              } catch {}
            }
            if (payload.lastUpdated) {
              setLastSyncedAt(payload.lastUpdated);
            }
          }
        }
      } catch (e) {
        console.warn('Groq backend data sync error:', e);
      }
    };

    // Fast initial fetch for dedicated live Persib feeds from Google News RSS
    fetch(`/api/feeds?t=${Date.now()}`)
      .then((r) => r.json())
      .then((res) => {
        if (res?.success && Array.isArray(res.feeds) && res.feeds.length > 0 && isSubscribed) {
          setMultiCompetitionFeeds(res.feeds);
          try {
            localStorage.setItem('persib_live_feeds_cache_v2', JSON.stringify(res.feeds));
          } catch {}
        }
      })
      .catch(() => {});

    // Trigger initial background fetch asynchronously & poll every 5s for live match updates (backed by 8s server cache)
    const timeout = setTimeout(() => {
      syncBackground();
    }, 100);

    const interval = setInterval(syncBackground, 5000);

    // 1-second fallback minute ticker ONLY when server has not provided a specific live minute (e.g. generic "LIVE")
    const liveClockInterval = setInterval(() => {
      setFixtures((prev) => {
        const hasLive = prev.some((f) => f.status === 'LIVE');
        if (!hasLive) return prev;
        const now = new Date();
        return prev.map((f) => {
          if (f.status !== 'LIVE') return f;
          const hasOfficialMinute =
            /\d+'/.test(f.time || '') || /HT|Jeda|Babak/i.test(f.time || '');
          if (hasOfficialMinute) return f;

          const origTime = VERIFIED_FIXTURES_2026_2027.find((orig) => orig.id === f.id)?.time || '19:15 WIB';
          const kickoff = parseIndonesianFixtureDate(f.date, origTime);
          if (!kickoff) return f;
          const diffMin = Math.floor((now.getTime() - kickoff.getTime()) / 60000);
          if (diffMin < 0 || diffMin > 145) return f;
          let liveMinute = `${diffMin + 1}'`;
          if (diffMin >= 45 && diffMin < 60) {
            liveMinute = 'HT (Jeda)';
          } else if (diffMin >= 60 && diffMin <= 105) {
            liveMinute = `${diffMin - 15}'`;
          } else if (diffMin > 105) {
            liveMinute = `90+${diffMin - 105}'`;
          }
          if (f.time === liveMinute) return f;
          return { ...f, time: liveMinute };
        });
      });
    }, 1000);

    return () => {
      isSubscribed = false;
      clearTimeout(timeout);
      clearInterval(interval);
      clearInterval(liveClockInterval);
    };
  }, []);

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
