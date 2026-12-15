import { NextResponse } from 'next/server';
import { supplyLiveClubData, BACKEND_DATA_AGENT_PIPELINE } from '@/lib/groq';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Backend AI Data Supplier Endpoint
 * Serves autonomous real-time verified club data to keep all frontend features up-to-date.
 * Note: Groq is an autonomous backend data supplier, NOT a chat bot.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const wantsRefresh = searchParams.get('refresh') === '1';
    const cronSecret = process.env.CRON_SECRET;
    const isAuthorizedInternal =
      (cronSecret && request.headers.get('authorization') === `Bearer ${cronSecret}`) ||
      (!cronSecret && process.env.NODE_ENV !== 'production');
    // // REFACTOR: Izinkan ?refresh=1 dari tombol refresh header maupun cron internal (dilindungi server cooldown & singleflight)
    const forceRefresh = Boolean(wantsRefresh || isAuthorizedInternal);

    const liveData = await supplyLiveClubData({ forceRefresh });
    // // REFACTOR: Kurangi Cache-Control Edge CDN saat laga LIVE (s-maxage=5s) & bypass total saat manual refresh
    const cacheHeader = wantsRefresh
      ? 'private, no-cache, no-store, max-age=0'
      : liveData.liveMatch.isLive
      ? 'public, s-maxage=5, stale-while-revalidate=8'
      : 'public, s-maxage=15, stale-while-revalidate=20';

    return NextResponse.json(
      {
        success: true,
        pipeline: BACKEND_DATA_AGENT_PIPELINE,
        data: liveData,
      },
      {
        headers: {
          'Cache-Control': cacheHeader,
        },
      }
    );
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Internal Server Error';
    return NextResponse.json(
      {
        success: false,
        error: errorMessage,
        pipeline: BACKEND_DATA_AGENT_PIPELINE,
      },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
