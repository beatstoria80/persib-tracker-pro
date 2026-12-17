import {
  ClubPlayerProfile,
  MatchEventItem,
  MatchFixture,
  MatchStatsSummary,
} from '@/types/club';

export interface PersistedFixturePatch {
  id: string;
  status: MatchFixture['status'];
  homeScore?: number;
  awayScore?: number;
  time?: string;
  scorers?: string[];
  aggregateScore?: string;
  highlights?: string[];
  events?: MatchFixture['events'];
  detailedEvents?: MatchEventItem[];
  statsSummary?: MatchStatsSummary;
  opponentSquad?: {
    startingXI: ClubPlayerProfile[];
    substitutes: ClubPlayerProfile[];
  };
  persibLineup?: {
    startingXI: ClubPlayerProfile[];
    substitutes: ClubPlayerProfile[];
  };
  persibFormation?: string;
  opponentFormation?: string;
  lineupVerified?: boolean;
  lineupStatusLabel?: string;
  youtubeHighlightId?: string;
  videoHighlightUrl?: string;
  updatedAt: number;
  source: string;
}

interface NodeFsLike {
  existsSync(p: string): boolean;
  mkdirSync(p: string, opts?: { recursive?: boolean }): void;
  readFileSync(p: string, enc: string): string;
  writeFileSync(p: string, data: string, enc?: string): void;
  unlinkSync(p: string): void;
}

interface NodePathLike {
  join(...paths: string[]): string;
}

interface NodeOsLike {
  tmpdir(): string;
}

// Browser-safe lazy server module loader so client bundles (React) never fail resolving Node's 'fs'
function getServerModules(): { fs: NodeFsLike; path: NodePathLike; os: NodeOsLike } | null {
  if (typeof window !== 'undefined') return null;
  try {
    const getBuiltin = (
      process as unknown as { getBuiltinModule?: (id: string) => unknown }
    ).getBuiltinModule;
    if (typeof getBuiltin === 'function') {
      const fsMod = getBuiltin('fs') as NodeFsLike | null;
      const pathMod = getBuiltin('path') as NodePathLike | null;
      const osMod = getBuiltin('os') as NodeOsLike | null;
      if (fsMod && pathMod && osMod) {
        return { fs: fsMod, path: pathMod, os: osMod };
      }
    }
    const req = new Function('m', 'return typeof require !== "undefined" ? require(m) : null') as (
      m: string
    ) => unknown;
    const fsMod = req('fs') as NodeFsLike | null;
    const pathMod = req('path') as NodePathLike | null;
    const osMod = req('os') as NodeOsLike | null;
    if (fsMod && pathMod && osMod) {
      return { fs: fsMod, path: pathMod, os: osMod };
    }
  } catch {
    // Fallback to in-memory Map on edge/browser runtimes
  }
  return null;
}

const memoryStore = new Map<string, PersistedFixturePatch>();
let hasLoadedDisk = false;
let cachedFilePath: string | null = null;

function resolveFilePath(): string | null {
  if (cachedFilePath) return cachedFilePath;
  const mods = getServerModules();
  if (!mods) return null;
  const { fs, path, os } = mods;

  const localDir = path.join(process.cwd(), 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const testFile = path.join(localDir, '.write-check');
    fs.writeFileSync(testFile, 'ok', 'utf-8');
    fs.unlinkSync(testFile);
    cachedFilePath = path.join(localDir, 'live-match-store.json');
    return cachedFilePath;
  } catch {
    cachedFilePath = path.join(os.tmpdir(), 'persib-live-match-store.json');
    return cachedFilePath;
  }
}

function ensureLoaded(): void {
  if (hasLoadedDisk) return;
  hasLoadedDisk = true;
  const mods = getServerModules();
  if (!mods) return;
  try {
    const filePath = resolveFilePath();
    if (filePath && mods.fs.existsSync(filePath)) {
      const raw = mods.fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Record<string, PersistedFixturePatch>;
      if (parsed && typeof parsed === 'object') {
        for (const [id, patch] of Object.entries(parsed)) {
          if (patch && patch.id) {
            memoryStore.set(id, patch);
          }
        }
      }
    }
  } catch {
    // Operate cleanly via memoryStore if disk read fails
  }
}

function flushToDisk(): void {
  const mods = getServerModules();
  if (!mods) return;
  try {
    const filePath = resolveFilePath();
    if (!filePath) return;
    const obj: Record<string, PersistedFixturePatch> = {};
    for (const [id, patch] of memoryStore.entries()) {
      obj[id] = patch;
    }
    mods.fs.writeFileSync(filePath, JSON.stringify(obj, null, 2), 'utf-8');
  } catch {
    // Ignore disk write failure in locked/read-only runtimes
  }
}

const MONTHS_MAP: Record<string, number> = {
  januari: 0, februari: 1, maret: 2, april: 3, mei: 4, juni: 5,
  juli: 6, agustus: 7, september: 8, oktober: 9, november: 10, desember: 11,
};

function isStillBeforeKickoffWib(dateStr?: string, timeStr?: string): boolean {
  if (!dateStr) return false;
  const cleaned = dateStr.replace(/^[A-Za-z]+,\s*/, '').trim();
  const parts = cleaned.split(/\s+/);
  if (parts.length < 3) return false;
  const day = parseInt(parts[0], 10);
  const month = MONTHS_MAP[parts[1].toLowerCase()];
  const year = parseInt(parts[2], 10);
  if (isNaN(day) || month === undefined || isNaN(year)) return false;

  let hour = 19;
  let minute = 0;
  if (timeStr) {
    const m = timeStr.match(/(\d{1,2})[:.](\d{2})/);
    if (m) {
      hour = parseInt(m[1], 10);
      minute = parseInt(m[2], 10);
    } else if (/full time|\bft\b|selesai/i.test(timeStr)) {
      return false;
    }
  }
  const kickoffUtcMs = Date.UTC(year, month, day, hour - 7, minute);
  return kickoffUtcMs - Date.now() > 10 * 60 * 1000;
}

export function clearPersistedFixturePatch(fixtureId: string): void {
  ensureLoaded();
  if (memoryStore.delete(fixtureId)) {
    flushToDisk();
  }
}

export function getPersistedFixturePatch(fixtureId: string): PersistedFixturePatch | null {
  ensureLoaded();
  return memoryStore.get(fixtureId) || null;
}

export function getAllPersistedFixturePatches(): Record<string, PersistedFixturePatch> {
  ensureLoaded();
  const out: Record<string, PersistedFixturePatch> = {};
  for (const [id, patch] of memoryStore.entries()) {
    out[id] = patch;
  }
  return out;
}

/**
 * Persists dynamic match state so LIVE & FINISHED results collected by Free APIs
 * (Google News RSS + Groq LPU) are never lost across server refreshes or expirations.
 */
export function savePersistedFixturePatch(
  fixture: MatchFixture,
  source: string = 'Groq + Google News RSS'
): void {
  ensureLoaded();
  if (fixture.status !== 'LIVE' && fixture.status !== 'FINISHED') return;
  // // REFACTOR: Blokir permanen penyimpanan status LIVE/FINISHED ke store jika jadwal kick-off belum tiba (>10 menit ke depan)
  if (isStillBeforeKickoffWib(fixture.date, fixture.time)) {
    clearPersistedFixturePatch(fixture.id);
    return;
  }

  const existing = memoryStore.get(fixture.id);

  // Never downgrade an already FINISHED match with events/scores to an empty LIVE/0-0 record
  if (existing && existing.status === 'FINISHED' && fixture.status === 'LIVE') {
    return;
  }

  const nextEvents =
    fixture.events && fixture.events.length >= (existing?.events?.length ?? 0) && fixture.events.length > 0
      ? fixture.events
      : existing?.events;
  const incomingHasVideoMedia = Boolean(
    fixture.detailedEvents?.some((e) => e.youtubeShortsId || e.youtubeId)
  );
  const nextDetailed =
    fixture.detailedEvents &&
    fixture.detailedEvents.length > 0 &&
    (fixture.detailedEvents.length >= (existing?.detailedEvents?.length ?? 0) || incomingHasVideoMedia)
      ? fixture.detailedEvents.map((ev) => {
          const prevEv = existing?.detailedEvents?.find(
            (pe) =>
              pe.type === ev.type &&
              pe.player.toLowerCase() === ev.player.toLowerCase()
          );
          if (!prevEv) return ev;
          return {
            ...ev,
            youtubeShortsId: ev.youtubeShortsId || prevEv.youtubeShortsId,
            youtubeShortsUrl: ev.youtubeShortsUrl || prevEv.youtubeShortsUrl,
            youtubeId: ev.youtubeId || prevEv.youtubeId,
            youtubeUrl: ev.youtubeUrl || prevEv.youtubeUrl,
            assistBy: ev.assistBy || prevEv.assistBy,
          };
        })
      : existing?.detailedEvents;
  const nextHighlights =
    fixture.highlights &&
    fixture.highlights.length >= (existing?.highlights?.length ?? 0) &&
    fixture.highlights.length > 0
      ? fixture.highlights
      : existing?.highlights;
  const isFakeStats = (s?: MatchStatsSummary): boolean =>
    Boolean(
      s &&
        s.possession[0] === 50 &&
        s.possession[1] === 50 &&
        s.passAccuracy[0] === 82 &&
        s.passAccuracy[1] === 82 &&
        s.corners[0] === 4 &&
        s.corners[1] === 4 &&
        s.fouls[0] === 11 &&
        s.fouls[1] === 11
    );
  const nextStats = fixture.statsSummary || (!isFakeStats(existing?.statsSummary) ? existing?.statsSummary : undefined);
  const nextScorers =
    fixture.scorers &&
    fixture.scorers.length >= (existing?.scorers?.length ?? 0) &&
    fixture.scorers.length > 0
      ? fixture.scorers
      : existing?.scorers;

  const existingHasGoals = (existing?.homeScore ?? 0) + (existing?.awayScore ?? 0) > 0;
  const incomingHasScores =
    typeof fixture.homeScore === 'number' && typeof fixture.awayScore === 'number';
  const incomingHasGoals = (fixture.homeScore ?? 0) + (fixture.awayScore ?? 0) > 0;
  const incomingHasDetailed = Boolean(fixture.detailedEvents && fixture.detailedEvents.length > 0);

  // Guard against unverified 0-0 overwriting verified non-zero match score unless backed by detailedEvents
  const keepExistingScores =
    existingHasGoals && (!incomingHasScores || (!incomingHasGoals && !incomingHasDetailed));

  const homeScore = keepExistingScores
    ? existing?.homeScore
    : incomingHasScores
    ? fixture.homeScore
    : existing?.homeScore;
  const awayScore = keepExistingScores
    ? existing?.awayScore
    : incomingHasScores
    ? fixture.awayScore
    : existing?.awayScore;

  const cleanVideoUrl = (u?: string): string | undefined =>
    u && !u.includes('/results?search_query=') ? u : undefined;

  const patch: PersistedFixturePatch = {
    id: fixture.id,
    status: fixture.status,
    homeScore,
    awayScore,
    time: fixture.time || existing?.time,
    scorers: nextScorers,
    aggregateScore: fixture.aggregateScore || existing?.aggregateScore,
    highlights: nextHighlights,
    events: nextEvents,
    detailedEvents: nextDetailed,
    statsSummary: nextStats,
    // // REFACTOR: Persist line-up resmi, formasi & rating real-time saat laga berlangsung atau selesai
    opponentSquad:
      fixture.lineupVerified && fixture.opponentSquad?.startingXI?.length
        ? fixture.opponentSquad
        : existing?.opponentSquad,
    persibLineup:
      fixture.persibLineup?.startingXI?.length
        ? fixture.persibLineup
        : existing?.persibLineup,
    persibFormation: fixture.persibFormation || existing?.persibFormation,
    opponentFormation: fixture.opponentFormation || existing?.opponentFormation,
    lineupVerified: Boolean(fixture.lineupVerified || existing?.lineupVerified),
    lineupStatusLabel: fixture.lineupStatusLabel || existing?.lineupStatusLabel,
    youtubeHighlightId: fixture.youtubeHighlightId || existing?.youtubeHighlightId,
    videoHighlightUrl: cleanVideoUrl(fixture.videoHighlightUrl) || cleanVideoUrl(existing?.videoHighlightUrl),
    updatedAt: Date.now(),
    source,
  };

  memoryStore.set(fixture.id, patch);
  flushToDisk();
}
