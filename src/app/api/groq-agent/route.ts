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
    const forceRefresh = searchParams.get('refresh') === '1';
    const liveData = await supplyLiveClubData({ forceRefresh });
    return NextResponse.json(
      {
        success: true,
        pipeline: BACKEND_DATA_AGENT_PIPELINE,
        data: liveData,
      },
      {
        headers: {
          'Cache-Control': forceRefresh
            ? 'private, no-cache, no-store, max-age=0'
            : 'public, s-maxage=12, stale-while-revalidate=24',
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
