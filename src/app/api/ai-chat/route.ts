import { NextRequest, NextResponse } from 'next/server';
import {
  cleanAiResponseText,
  collectLiveGroundingForChat,
  isPersibFocusedQuery,
  requestGroqChatCompletion,
  ChatMessage,
} from '@/lib/groq-chat';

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

    // 1. DYNAMIC GROUNDING COLLECTION (Global & PERSIB Google News RSS)
    const liveGoogleHeadlines = await collectLiveGroundingForChat(userMessage);

    const groundingContext =
      liveGoogleHeadlines.length > 0
        ? `BERITA & HASIL TERKINI DARI GOOGLE NEWS RSS REAL-TIME (${isPersibTopic ? 'PERSIB & KOMPETISI TERKAIT' : 'SEPAK BOLA INTERNASIONAL & GLOBAL'}):\n` +
          liveGoogleHeadlines.map((h, i) => `${i + 1}. ${h}`).join('\n')
        : 'Tidak ada berita RSS tambahan untuk kueri ini. Gunakan pengetahuan luas LLM sepak bola internasional dan informasi umum yang akurat.';

    // Inject internal PERSIB reference ONLY when the user asks about PERSIB
    const persibReferenceContext = isPersibTopic
      ? `\nREFERENSI KONTEKS KLUB PERSIB BANDUNG (2026/2027):\n` +
        `- Pelatih Kepala (Head Coach Resmi): Igor Tolić (Kroasia, resmi menjabat Pelatih Kepala PERSIB Bandung sejak Mei 2026).\n` +
        `- ACL Two Matchday 5 & 6: PERSIB 3 - 1 FC Seoul (MD5), The Cong-Viettel 0 - 1 PERSIB (MD6, gol Uilliam Barros 30' | Juara Grup E, 18 poin) — Lolos ke Babak 16 Besar ACL Two.\n` +
        `- Agenda Terkini Shopee Cup MD3 & Super League: Lion City Sailors vs PERSIB (Kamis, 10 Des 2026, 18:30 WIB • Shopee Cup MD3), PERSIB vs PSS Sleman (Senin, 14 Des 2026, 19:30 WIB • Super League P13).\n` +
        `- Status Disiplin Skuad: Mariano Peralta (#10) menjalani skorsing 3 laga Super League dari Komdis PSSI + denda Rp 10 Juta (absen vs Persita P11, vs Persebaya P12, dan vs PSS Sleman P13; sah bermain kembali di Pekan 14 vs Arema FC serta sah di ACL Two & Shopee Cup).\n` +
        `- Pilar Inti & Statistik Musim 2026/2027: Balša Sekulić #99 (10G/3A), Mariano Peralta #10 (9G/5A), Luka Menalo #9 (8G/4A), Thom Haye #33 (1G/10A), Luciano Guaycochea #8 (3G/5A), Beckham Putra #7 (3G/5A), Ragnar Oratmangoen #77 (0G/5A), Marc Klok #23 (1G/4A).\n`
      : '';

    // 2. GENERAL LLM INTELLIGENCE + GLOBAL FOOTBALL NEWS SYSTEM PROMPT
    const systemPrompt = `Kamu adalah Asisten AI Sepak Bola Global & PERSIB Bandung berbasis kecerdasan LLM umum yang dilengkapi berita Google News RSS real-time (Indonesia & Internasional).
WAKTU SERVER SAAT INI: ${nowWibDateStr}, pukul ${nowWibTimeStr}.

${groundingContext}${persibReferenceContext}

PRINSIP MENJAWAB (KECERDASAN LLM UMUM + BERITA SEPAK BOLA INTERNASIONAL):
1. CAKUPAN GLOBAL & BEBAS BATAS INTERNAL:
   - Jawab pertanyaan apa pun tentang sepak bola internasional (Premier League, UEFA Champions League, La Liga, Serie A, Bundesliga, Ligue 1, Piala Dunia, Euro, Copa America, AFC, FIFA, Timnas Indonesia, transfer pemain dunia, profil pemain/pelatih, regulasi VAR/IFAB, analisis taktik, hingga pertanyaan umum di luar data internal PERSIB) secara luas, cerdas, objektif, dan mendalam menggunakan kapabilitas penuh LLM umum.
   - Jika pengguna TIDAK bertanya tentang PERSIB, JANGAN memaksakan topik PERSIB atau menyisipkan jadwal/statistik internal PERSIB ke dalam jawaban. Fokus penuh menjawab topik internasional/umum yang ditanyakan pengguna.
2. INTEGRASI BERITA REAL-TIME & ANTI-HALUSINASI:
   - Gabungkan pengetahuan mendalam LLM dengan headline Google News RSS di atas untuk berita, hasil laga, dan isu transfer terbaru.
   - DILARANG mengarang skor pertandingan atau fakta terbaru yang belum terjadi; jika informasi live detik ini belum terkonfirmasi di berita RSS dan di luar data pengetahuan model, sampaikan dengan jujur dan jelaskan konteks terkininya.
3. GAYA & FORMAT JAWABAN:
   - Gunakan bahasa Indonesia yang luwes, informatif, netral-analitis (atau hangat khas Bobotoh jika topik memang seputar PERSIB).
   - DILARANG menggunakan simbol markdown ** (bold), _ (italic), # (heading), atau tag HTML <br>. Gunakan poin bernomor atau bullet sederhana (• atau -) agar bersih dan mudah dibaca di layar mobile.`;

    const messagesToSend: ChatMessage[] = [
      { role: 'system', content: systemPrompt },
      ...conversationHistory.slice(-6).map((item) => ({
        role: item.role,
        content: item.content,
      })),
      { role: 'user', content: userMessage },
    ];

    // 3. EXECUTE GROQ CHAT COMPLETION
    const groqResult = await requestGroqChatCompletion(messagesToSend, {
      temperature: 0.35,
      maxTokens: 1200,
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
