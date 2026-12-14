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
    // Strip Exa/Groq browser_search inline citation brackets e.g. 【2†L6-L14】
    .replace(/\u3010[^\u3011]*\u3011/g, '')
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
  enableWebSearch?: boolean;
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
    url: string;
  }

  const searchTasks: RssSearchTask[] = [];

  if (isPersibTopic) {
    const q1 = meaningfulWords ? `PERSIB Bandung ${meaningfulWords}` : 'PERSIB Bandung berita skor terkini';
    let q2 = 'PERSIB Bandung berita skor hasil terkini';
    if (cleanInput.includes('acl') || cleanInput.includes('seoul') || cleanInput.includes('viettel') || cleanInput.includes('asia')) {
      q2 = 'PERSIB Bandung ACL Two skor hasil klasemen';
    } else if (cleanInput.includes('jadwal') || cleanInput.includes('kapan') || cleanInput.includes('lawan')) {
      q2 = 'PERSIB Bandung jadwal pertandingan berikutnya';
    }
    searchTasks.push(
      { url: `https://news.google.com/rss/search?q=${encodeURIComponent(q1)}&hl=id&gl=ID&ceid=ID:id` },
      { url: `https://news.google.com/rss/search?q=${encodeURIComponent(q2)}&hl=id&gl=ID&ceid=ID:id` },
      { url: `https://www.bing.com/news/search?q=${encodeURIComponent(q1)}&format=rss` }
    );
  } else {
    // // REFACTOR: Gunakan Google News RSS (ID + EN) & Bing News RSS untuk grounding berita sepak bola dunia secara paralel & mandiri
    const idQuery = meaningfulWords
      ? `${meaningfulWords} sepak bola`
      : 'berita sepak bola internasional liga champions premier league terkini';
    const enQuery = meaningfulWords
      ? `${meaningfulWords} football OR soccer`
      : 'international football news champions league premier league';

    searchTasks.push(
      { url: `https://news.google.com/rss/search?q=${encodeURIComponent(idQuery)}&hl=id&gl=ID&ceid=ID:id` },
      { url: `https://news.google.com/rss/search?q=${encodeURIComponent(enQuery)}&hl=en&gl=US&ceid=US:en` },
      { url: `https://www.bing.com/news/search?q=${encodeURIComponent(enQuery)}&format=rss` }
    );
  }

  const collectedHeadlines: string[] = [];
  const seenHeadlines = new Set<string>();

  await Promise.all(
    searchTasks.map(async (task) => {
      try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 3500);

        const res = await fetch(task.url, {
          cache: 'no-store',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; PersibTrackerChatGrounding/4.0)',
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

interface GroqChatRequestBody {
  model: string;
  messages: ChatMessage[];
  temperature: number;
  max_tokens: number;
  tools?: Array<{ type: 'browser_search' }>;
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
  const enableWebSearch = options.enableWebSearch !== false;

  for (const model of candidateModels) {
    const supportsBrowserSearch =
      enableWebSearch && model.startsWith('openai/gpt-oss-');

    const payload: GroqChatRequestBody = {
      model,
      messages,
      temperature: options.temperature ?? 0.3,
      max_tokens: options.maxTokens ?? 2048,
    };
    if (supportsBrowserSearch) {
      // // REFACTOR: Aktifkan tool browser_search bawaan Groq GPT-OSS agar AI chat mampu mencari berita, klasemen, skor & transfer sepak bola dunia secara real-time di luar data center
      payload.tools = [{ type: 'browser_search' }];
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 22000);
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(payload),
      });
      clearTimeout(timeout);

      if (res.ok) {
        const json = await res.json();
        const rawContent = json?.choices?.[0]?.message?.content;
        if (typeof rawContent === 'string' && rawContent.trim()) {
          return {
            content: cleanAiResponseText(rawContent),
            modelUsed: supportsBrowserSearch ? `${model}-live-web` : model,
          };
        }
      }

      // Fallback call without tools if web tool invocation returned non-ok on this model
      if (supportsBrowserSearch) {
        const fallbackPayload: GroqChatRequestBody = {
          model,
          messages,
          temperature: options.temperature ?? 0.3,
          max_tokens: options.maxTokens ?? 1500,
        };
        const fbRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(fallbackPayload),
        });
        if (fbRes.ok) {
          const fbJson = await fbRes.json();
          const fbRaw = fbJson?.choices?.[0]?.message?.content;
          if (typeof fbRaw === 'string' && fbRaw.trim()) {
            return {
              content: cleanAiResponseText(fbRaw),
              modelUsed: model,
            };
          }
        }
      }
    } catch (err) {
      console.warn(`Groq chat model ${model} request failed, attempting fallback:`, err);
    }
  }

  return null;
}
