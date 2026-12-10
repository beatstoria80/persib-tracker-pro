/**
 * GROQ CHAT AI ENGINE (Interactive Conversational Agent with Dynamic Grounding)
 * Role: Handles Bobotoh conversational Q&A, tactical discussions, historical club facts, and squad status.
 * Data Collection: Dynamically fetches real-time Google News RSS search headlines to eliminate
 *                  stale hardcoded .ts database dependencies and stop hallucinations.
 */

export function cleanAiResponseText(rawText: string): string {
  if (!rawText) return '';
  return rawText
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/\*\*/g, '')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?:;])/g, '$1$2')
    .replace(/(^|\s)_([^_]+)_(?=\s|$|[.,!?:;])/g, '$1$2')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/(^|\s)_(?=\S)|(?<=\S)_(?=\s|$)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

export interface ChatCompletionOptions {
  model?: string;
  temperature?: number;
  maxTokens?: number;
}

const PERSIB_TOPIC_KEYWORDS = [
  'persib',
  'bobotoh',
  'maung',
  'pangeran biru',
  'igor tolic',
  'tolic',
  'tolić',
  'guaycochea',
  'luciano',
  'gbla',
  'acl two',
  'acl 2',
  'shopee cup',
  'super league',
  'liga 1',
  'peralta',
  'menalo',
  'sekulic',
  'sekulić',
  'thom haye',
  'marc klok',
  'beckham putra',
  'ragnar',
  'teja paku alam',
  'sandy walsh',
  'viettel',
  'persita',
  'persebaya',
  'bali united',
];

export function isPersibFocusedQuery(userMessage: string): boolean {
  const lower = userMessage.toLowerCase();
  return PERSIB_TOPIC_KEYWORDS.some((kw) => lower.includes(kw));
}

/**
 * Dynamic Live Grounding Collector for AI Groq Chat
 * Collects real-time Google News RSS headlines (Indonesian & International Football)
 * tailored to the user's question without forcing PERSIB-only constraints on global queries.
 */
export async function collectLiveGroundingForChat(userMessage: string): Promise<string[]> {
  const cleanInput = userMessage
    .toLowerCase()
    .replace(/[^\w\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const stopWords = new Set([
    'apa', 'siapa', 'bagaimana', 'kapan', 'dimana', 'mengapa', 'kenapa', 'di', 'ke', 'dari',
    'yang', 'ini', 'itu', 'apakah', 'berapa', 'tolong', 'jelaskan', 'dong', 'min', 'bot',
    'tentang', 'soal', 'ada', 'pada', 'untuk', 'dengan', 'dan', 'atau', 'laga', 'info',
    'update', 'terbaru', 'terkini', 'sekarang', 'hari', 'bisa', 'kamu', 'tolong',
  ]);
  const meaningfulWords = cleanInput
    .split(' ')
    .filter((w) => w.length > 2 && !stopWords.has(w))
    .slice(0, 6)
    .join(' ');

  const isPersibTopic = isPersibFocusedQuery(userMessage);

  interface RssSearchTask {
    query: string;
    hl: string;
    gl: string;
    ceid: string;
  }

  const searchTasks: RssSearchTask[] = [];

  if (isPersibTopic) {
    if (meaningfulWords) {
      searchTasks.push({
        query: `PERSIB Bandung ${meaningfulWords}`,
        hl: 'id',
        gl: 'ID',
        ceid: 'ID:id',
      });
    }
    if (cleanInput.includes('acl') || cleanInput.includes('seoul') || cleanInput.includes('viettel') || cleanInput.includes('asia')) {
      searchTasks.push({
        query: 'PERSIB Bandung ACL Two skor hasil klasemen',
        hl: 'id',
        gl: 'ID',
        ceid: 'ID:id',
      });
    } else if (cleanInput.includes('jadwal') || cleanInput.includes('kapan') || cleanInput.includes('lawan')) {
      searchTasks.push({
        query: 'PERSIB Bandung jadwal pertandingan berikutnya',
        hl: 'id',
        gl: 'ID',
        ceid: 'ID:id',
      });
    } else {
      searchTasks.push({
        query: 'PERSIB Bandung berita skor hasil terkini',
        hl: 'id',
        gl: 'ID',
        ceid: 'ID:id',
      });
    }
  } else {
    // Global & International Football + General Topic Grounding (ID + EN Google News RSS)
    const idQuery = meaningfulWords
      ? `${meaningfulWords} sepak bola`
      : 'berita sepak bola internasional liga champions premier league terkini';
    const enQuery = meaningfulWords
      ? `${meaningfulWords} football OR soccer`
      : 'international football news champions league premier league';

    searchTasks.push(
      { query: idQuery, hl: 'id', gl: 'ID', ceid: 'ID:id' },
      { query: enQuery, hl: 'en', gl: 'US', ceid: 'US:en' }
    );
  }

  const collectedHeadlines: string[] = [];
  const seenHeadlines = new Set<string>();

  await Promise.all(
    searchTasks.slice(0, 2).map(async (task) => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(
          task.query
        )}&hl=${task.hl}&gl=${task.gl}&ceid=${task.ceid}`;

        const res = await fetch(rssUrl, {
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; PersibTrackerChatGrounding/3.0)',
          },
        });
        clearTimeout(timeout);

        if (res.ok) {
          const xml = await res.text();
          const itemRegex = /<item>[\s\S]*?<title>([\s\S]*?)<\/title>[\s\S]*?<pubDate>([\s\S]*?)<\/pubDate>[\s\S]*?<\/item>/g;
          let match: RegExpExecArray | null;
          while ((match = itemRegex.exec(xml)) !== null && collectedHeadlines.length < 10) {
            const rawTitle = match[1]
              .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
              .replace(/&amp;/g, '&')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .trim();
            const pubDate = match[2].trim();
            if (rawTitle && !seenHeadlines.has(rawTitle.toLowerCase())) {
              seenHeadlines.add(rawTitle.toLowerCase());
              collectedHeadlines.push(`${rawTitle} (${pubDate})`);
            }
          }
        }
      } catch {
        // Silently skip on network timeout
      }
    })
  );

  return collectedHeadlines;
}

export async function requestGroqChatCompletion(
  messages: ChatMessage[],
  options: ChatCompletionOptions = {}
): Promise<{ content: string; modelUsed: string } | null> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey || apiKey.length < 20 || apiKey.includes('placeholder')) {
    return null;
  }

  const primaryModel = options.model || process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
  const candidateModels = Array.from(
    new Set([primaryModel, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'])
  );

  for (const model of candidateModels) {
    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: options.temperature ?? 0.25,
          max_tokens: options.maxTokens ?? 1024,
        }),
      });

      if (res.ok) {
        const json = await res.json();
        const rawContent = json?.choices?.[0]?.message?.content;
        if (typeof rawContent === 'string' && rawContent.trim()) {
          return {
            content: cleanAiResponseText(rawContent),
            modelUsed: model,
          };
        }
      }
    } catch (err) {
      console.warn(`Groq chat model ${model} request failed, attempting fallback:`, err);
    }
  }

  return null;
}
