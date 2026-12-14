import { NextRequest, NextResponse } from 'next/server';
import {
  cleanAiResponseText,
  collectLiveGroundingForChat,
  isPersibFocusedQuery,
  requestGroqChatCompletion,
  ChatMessage,
} from '@/lib/groq-chat';
import { supplyLiveClubData } from '@/lib/groq-collector';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

interface ChatHistoryItem {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

type ChatCategory = 'match' | 'standing' | 'shopee' | 'acl' | 'tactical' | 'squad' | 'general';

function detectCategory(message: string, isPersibTopic: boolean): ChatCategory {
  const lower = message.toLowerCase();
  if (lower.includes('acl') || lower.includes('seoul') || lower.includes('viettel') || lower.includes('asia') || lower.includes('champions league')) {
    return 'acl';
  }
  if (lower.includes('shopee') || lower.includes('asean') || lower.includes('club championship')) {
    return 'shopee';
  }
  if (lower.includes('klasemen') || lower.includes('posisi') || lower.includes('peringkat') || lower.includes('poin') || lower.includes('standings')) {
    return 'standing';
  }
  if (lower.includes('taktik') || lower.includes('formasi') || lower.includes('tolic') || lower.includes('tolić') || lower.includes('pelatih') || lower.includes('strategi') || lower.includes('pressing')) {
    return 'tactical';
  }
  if (lower.includes('pemain') || lower.includes('skuad') || lower.includes('kiper') || lower.includes('transfer') || lower.includes('cedera')) {
    return 'squad';
  }
  if (lower.includes('skor') || lower.includes('laga') || lower.includes('jadwal') || lower.includes('tanding') || lower.includes('vs')) {
    return 'match';
  }
  return isPersibTopic ? 'match' : 'general';
}

function generateActionableTips(category: ChatCategory, isPersibTopic: boolean): string[] {
  if (!isPersibTopic) {
    switch (category) {
      case 'acl':
        return [
          'Update hasil & klasemen Liga Champions Eropa terbaru',
          'Perkembangan klub Asia di kompetisi AFC musim ini',
          'Bandingkan format fase liga UCL vs ACL Two',
        ];
      case 'standing':
        return [
          'Cek klasemen Premier League, La Liga & Serie A terkini',
          'Update ranking FIFA & performa Timnas Indonesia',
          'Persaingan gelar juara liga top Eropa musim ini',
        ];
      case 'tactical':
        return [
          'Analisis sistem pressing modern & build-up 3-2-5',
          'Peran inverted fullback dalam sepak bola modern',
          'Perbandingan gaya main manajer top Eropa',
        ];
      case 'squad':
        return [
          'Rumor & berita transfer resmi liga top Eropa',
          'Performa bintang dunia (Mbappe, Haaland, Yamal, Salah)',
          'Kabar skuad Timnas Indonesia & pemain diaspora',
        ];
      default:
        return [
          'Tanya berita & skor sepak bola internasional terbaru',
          'Tanya analisis taktik, transfer, atau sejarah Piala Dunia',
          'Tanya info terbaru PERSIB di ACL Two, Super League & Shopee Cup',
        ];
    }
  }

  switch (category) {
    case 'acl':
      return [
        'Update laga PERSIB di ACL Two Grup E',
        'Lihat klasemen & jadwal babak 16 besar Asia',
        'Rekap hasil PERSIB vs FC Seoul (3-1)',
      ];
    case 'shopee':
      return [
        'Cek jadwal Shopee Cup kontra Lion City Sailors',
        'Klasemen Grup B Shopee Cup ASEAN',
        'Daftar top skor turnamen ASEAN',
      ];
    case 'standing':
      return [
        'Lihat klasemen Super League terbaru',
        'Update poin Grup E ACL Two',
        'Perbandingan selisih gol klub papan atas',
      ];
    case 'tactical':
      return [
        'Analisis formasi 4-2-3-1 Igor Tolić',
        'Peran transisi cepat sayap Menalo & Peralta',
        'Statistik duel lini tengah dan umpan kunci',
      ];
    case 'squad':
      return [
        'Daftar pemain asing resmi 2026/2027',
        'Status ketersediaan dan disiplin kartu',
        'Kebugaran skuad pasca jadwal padat',
      ];
    case 'match':
      return [
        'Update laga hari ini The Cong-Viettel vs PERSIB',
        'Jadwal Super League vs Persebaya Surabaya',
        'Rekap pencetak gol laga terakhir',
      ];
    default:
      return [
        'Tanya hasil laga terkini PERSIB',
        'Tanya berita sepak bola internasional & Eropa',
        'Tanya info pemain & taktik sepak bola',
      ];
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const userMessage: string = body.message || '';
    const conversationHistory: ChatHistoryItem[] = Array.isArray(body.history) ? body.history : [];

    if (!userMessage.trim()) {
      return NextResponse.json(
        { success: false, error: 'Pesan pertanyaan tidak boleh kosong.' },
        { status: 400 }
      );
    }

    const isPersibTopic = isPersibFocusedQuery(userMessage);
    const category = detectCategory(userMessage, isPersibTopic);
    const actionableTips = generateActionableTips(category, isPersibTopic);

    // Compute dynamic current date and time in WIB
    const now = new Date();
    const nowWibDate = new Date(now.getTime() + 7 * 3600 * 1000);
    const nowWibDateStr = nowWibDate.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    });
    const nowWibTimeStr =
      nowWibDate.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'UTC',
      }) + ' WIB';

    // 1. DYNAMIC GROUNDING COLLECTION (Global Web RSS + Live Club Data if PERSIB-focused)
    const [liveGoogleHeadlines, liveClubData] = await Promise.all([
      collectLiveGroundingForChat(userMessage),
      isPersibTopic ? supplyLiveClubData().catch(() => null) : Promise.resolve(null),
    ]);

    const groundingContext =
      liveGoogleHeadlines.length > 0
        ? `BERITA & HEADLINE TERKINI REAL-TIME (${isPersibTopic ? 'PERSIB & KOMPETISI TERKAIT' : 'SEPAK BOLA DUNIA & INTERNASIONAL'}):\n` +
          liveGoogleHeadlines.map((h, i) => `${i + 1}. ${h}`).join('\n')
        : 'Gunakan tool pencarian web browser_search secara aktif untuk mengambil data sepak bola terkini langsung dari internet.';

    // Inject dynamic live PERSIB telemetry ONLY when the user asks about PERSIB (never static/stale snapshots)
    let persibReferenceContext = '';
    if (isPersibTopic) {
      if (liveClubData) {
        const topLiga1 = (liveClubData.leagueStandings?.allClubs || []).slice(0, 6)
          .map((c) => `#${c.rank} ${c.team} (${c.points} poin, ${c.played} main)`)
          .join(' | ');
        const shopeeRows = (liveClubData.shopeeCupStandings || [])
          .map((t, i) => `#${i + 1} ${t.name} (${t.points} poin, ${t.played} main)`)
          .join(' | ');
        const recentOrNextFixtures = (liveClubData.fixtures || [])
          .filter((f) => f.status === 'LIVE' || f.status === 'SCHEDULED' || f.id === 'shopee-26-md3-upcoming' || f.id === 'l1-p12')
          .slice(0, 6)
          .map((f) => `${f.roundOrWeek}: ${f.homeTeam} vs ${f.awayTeam} (${f.date} ${f.time}) [${f.status}${typeof f.homeScore === 'number' ? ` ${f.homeScore}-${f.awayScore}` : ''}]`)
          .join('\n  ');
        persibReferenceContext =
          `\nKONTEKS REAL-TIME KLUB PERSIB BANDUNG (TERVERIFIKASI SERVER PER ${nowWibDateStr}):\n` +
          `- Pelatih Kepala (Head Coach Resmi): Igor Tolić (Kroasia, memimpin penuh skuad utama PERSIB sejak Mei 2026).\n` +
          `- Agenda / Status Terkini: ${liveClubData.currentStageName}\n` +
          `- Klasemen Super League (Top 6): ${topLiga1 || `Peringkat #${liveClubData.leagueStandings?.persibRank || '-'}`}\n` +
          `- Klasemen Shopee Cup Grup B: ${shopeeRows}\n` +
          `- Jadwal & Hasil Kunci:\n  ${recentOrNextFixtures}\n` +
          `- Pilar Inti Skuad: Teja Paku Alam (#14), Eliano Reijnders (#2), Gabriel Mutombo (#3), Sandy Walsh (#6), Patricio Matricardi (#48), Luciano Guaycochea (#8), Marc Klok (#23), Thom Haye (#33), Luka Menalo (#9), Mariano Peralta (#10), Balša Sekulić (#99), Beckham Putra (#7), Adam Alis (#18), Ragnar Oratmangoen (#77).\n`;
      } else {
        persibReferenceContext =
          `\nREFERENSI DASAR KLUB PERSIB BANDUNG:\n` +
          `- Pelatih Kepala Resmi: Igor Tolić (Kroasia, menjabat sejak Mei 2026).\n` +
          `- Gunakan tool browser_search untuk mengambil skor, klasemen, jadwal, dan berita terbaru PERSIB Bandung per ${nowWibDateStr}.\n`;
      }
    }

    // 2. INDEPENDENT REAL-TIME GLOBAL FOOTBALL LLM SYSTEM PROMPT + WEB SEARCH GROUNDING
    const systemPrompt = `Kamu adalah Asisten Kecerdasan Buatan (AI) Pengetahuan Sepak Bola Dunia yang Independen, Real-Time, dan Up-to-Date hingga detik ini (${nowWibDateStr}, ${nowWibTimeStr}).
PERAN UTAMA: Menjawab pertanyaan tentang seluruh ekosistem sepak bola dunia maupun PERSIB Bandung dengan bebas tanpa terkekang oleh database statis internal aplikasi.

${groundingContext}${persibReferenceContext}

PRINSIP KERJA WAJIB (INDEPENDENT WORLD FOOTBALL REAL-TIME INTELLIGENCE):
1. AKSES INTERNET & PENGETAHUAN DUNIA REAL-TIME (WAJIB AKTIF):
   - Kamu dibekali tool pencarian internet langsung (browser_search). UNTUK SETIAP pertanyaan tentang skor terkini, klasemen liga Eropa/dunia (Premier League, UEFA Champions League, La Liga, Serie A, Bundesliga, Ligue 1, Saudi Pro League, J-League, ACL Elite/Two, AFF), rumor/kesepakatan transfer pemain, cedera, statistik pemain terbaru, ranking FIFA, Piala Dunia 2026, hingga jadwal/kabar Timnas Indonesia, WAJIB jalankan browser_search agar datamu benar-benar up-to-date sesuai tanggal hari ini (${nowWibDateStr})!
   - JANGAN PERNAH berkata "pengetahuan saya hanya sampai 2024/2025" atau "saya hanya memiliki data PERSIB" — gunakan browser_search untuk mendapatkan fakta terbaru dari web publik!
2. PEMISAHAN KETAT TOPIK GLOBAL vs TOPIK PERSIB:
   - Jika pengguna bertanya tentang sepak bola dunia, liga top Eropa, pemain/manajer internasional, transfer dunia, Piala Dunia, atau Timnas Indonesia (TIDAK menyebut PERSIB), JANGAN memaksakan menyebut atau menyelipkan info PERSIB ke dalam jawaban. Fokus 100% menjawab topik yang ditanyakan secara mendalam dan faktual!
3. AKURASI FAKTA & ANTI-HALUSINASI:
   - Gabungkan hasil pencarian internet langsung (browser_search) dan headline RSS terkini. Jika ada perbedaan antara memori lama dan hasil pencarian internet terbaru per ${nowWibDateStr}, PRIORITASKAN hasil web terbaru!
4. GAYA & FORMAT JAWABAN BERSIH:
   - Jawab dalam Bahasa Indonesia yang cerdas, analitis, rapi, dan enak dibaca di layar HP.
   - DILARANG menggunakan simbol markdown ** (bold), _ (italic), # (heading), <br>, atau tanda sitasi kurung 【...】. Gunakan poin bernomor atau bullet sederhana (• atau -).`;

    const messagesToSend: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory.slice(-6).map((item) => ({
        role: item.role,
        content: item.content,
      })),
      { role: 'user', content: userMessage },
    ];

    // 3. EXECUTE GROQ CHAT COMPLETION WITH LIVE WEB SEARCH
    const groqResult = await requestGroqChatCompletion(messagesToSend, {
      temperature: 0.3,
      maxTokens: 2048,
      enableWebSearch: true,
    });

    if (groqResult && groqResult.content) {
      return NextResponse.json({
        success: true,
        reply: groqResult.content,
        category,
        actionableTips,
        metricsContext: {
          groundingSources: liveGoogleHeadlines.length,
          timestamp: nowWibTimeStr,
        },
        provider: `groq-${groqResult.modelUsed}-global-llm-rss`,
      });
    }

    // 4. INTELLIGENT DYNAMIC FALLBACK (If Groq API is temporarily unavailable)
    if (liveGoogleHeadlines.length > 0) {
      const summaryHeadlines = liveGoogleHeadlines.slice(0, 5).join('\n• ');
      const fallbackReply = isPersibTopic
        ? `Halo Bobotoh! Berikut rangkuman informasi PERSIB terkini dari Google News per ${nowWibDateStr} (${nowWibTimeStr}):\n\n• ${summaryHeadlines}\n\nAda topik PERSIB atau sepak bola lain yang ingin ditanyakan?`
        : `Berikut rangkuman berita sepak bola terkini dari pantauan Google News per ${nowWibDateStr} (${nowWibTimeStr}):\n\n• ${summaryHeadlines}\n\nSilakan ajukan pertanyaan lanjutan seputar liga Eropa, kompetisi internasional, atau klub mana pun.`;

      return NextResponse.json({
        success: true,
        reply: cleanAiResponseText(fallbackReply),
        category,
        actionableTips,
        metricsContext: {
          groundingSources: liveGoogleHeadlines.length,
          timestamp: nowWibTimeStr,
        },
        provider: 'dynamic-rss-collector-fallback',
      });
    }

    return NextResponse.json({
      success: true,
      reply: `Halo! Sistem AI Sepak Bola Global & PERSIB siap membantu (${nowWibTimeStr}). Anda dapat menanyakan berita liga Eropa (Premier League, La Liga, UCL, Serie A), Piala Dunia, Timnas Indonesia, analisis taktik, maupun perkembangan PERSIB Bandung.`,
      category,
      actionableTips,
      provider: 'global-football-assistant-default',
    });
  } catch (error) {
    console.error('Error in /api/ai-chat route:', error);
    return NextResponse.json(
      { success: false, error: 'Gagal memproses pesan chat. Silakan coba kembali.' },
      { status: 500 }
    );
  }
}
