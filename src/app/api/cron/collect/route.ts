import { NextResponse } from 'next/server';
import { supplyLiveClubData, BACKEND_DATA_AGENT_PIPELINE } from '@/lib/groq';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

/**
 * Centralized Server Collector Endpoint (Vercel Cron / Scheduled Worker)
 * Executes SerpApi, RSS, article extraction & Groq LPU strictly server-side
 * so thousands of client browsers only consume pre-collected Edge CDN data.
 */
export async function GET(request: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = request.headers.get('authorization');
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized collector trigger' },
        { status: 401 }
      );
    }
  }

  try {
    const liveData = await supplyLiveClubData({ forceRefresh: true });
    return NextResponse.json(
      {
        success: true,
        centralized: true,
        pipeline: BACKEND_DATA_AGENT_PIPELINE,
        lastUpdated: liveData.lastUpdated,
        currentStageName: liveData.currentStageName,
        inferenceTimeMs: liveData.inferenceTimeMs,
      },
      {
        headers: {
          'Cache-Control': 'private, no-cache, no-store, max-age=0',
        },
      }
    );
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : 'Collector error';
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  return GET(request);
}
