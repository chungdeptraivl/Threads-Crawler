import 'server-only';
import { z } from 'zod';
import { cleanHighlights, HIGHLIGHTS } from '../highlights';
import { THREADS_TEXT_LIMIT, type Post } from '../types';
import { downloadDriveFile } from './drive';
import { env } from './env';
import { HttpError, fetchWithRetry } from './google';

const API = 'https://generativelanguage.googleapis.com/v1beta/models';
const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

const analysisSchema = z.object({
  category: z.string(),
  productName: z.string(),
  tags: z.array(z.string()),
  targetAudience: z.string(),
  sellingPoints: z.array(z.string()),
  price: z.string(),
  caption: z.string(),
  topicTag: z.string(),
  cta: z.string(),
  bestTime: z.string(),
  score: z.number(),
  scoreReason: z.string(),
  tips: z.array(z.string()),
  highlights: z.array(z.string()).default([]),
});

export type Analysis = z.infer<typeof analysisSchema>;

// Gemini structured-output schema (OpenAPI subset).
const responseSchema = {
  type: 'OBJECT',
  properties: {
    category: { type: 'STRING', description: 'Danh mục sản phẩm ngắn gọn, ví dụ: Áo len, Cardigan, Chân váy, Set đồ, Phụ kiện' },
    productName: { type: 'STRING', description: 'Tên sản phẩm ngắn, hấp dẫn' },
    tags: { type: 'ARRAY', items: { type: 'STRING' }, description: '3-6 nhãn phân loại: chất liệu, phong cách, màu, dịp mặc' },
    targetAudience: { type: 'STRING', description: 'Chân dung người mua mục tiêu (1-2 câu)' },
    sellingPoints: { type: 'ARRAY', items: { type: 'STRING' }, description: '3-5 điểm bán hàng nổi bật' },
    price: { type: 'STRING', description: 'Giá nếu caption có nhắc, nếu không để chuỗi rỗng' },
    caption: { type: 'STRING', description: 'Caption mới để đăng Threads, tối đa 450 ký tự' },
    topicTag: { type: 'STRING', description: 'Một chủ đề Threads (topic tag), không có dấu #, không dấu chấm hoặc &, tối đa 50 ký tự' },
    cta: { type: 'STRING', description: 'Lời kêu gọi hành động ngắn' },
    bestTime: { type: 'STRING', description: 'Khung giờ đăng đề xuất (giờ Việt Nam) và lý do ngắn' },
    score: { type: 'NUMBER', description: 'Điểm tiềm năng bán hàng 1-10' },
    scoreReason: { type: 'STRING', description: 'Lý do chấm điểm (1 câu)' },
    tips: { type: 'ARRAY', items: { type: 'STRING' }, description: '2-4 mẹo tiếp cận người mua trên Threads cho bài này' },
    highlights: {
      type: 'ARRAY',
      items: { type: 'STRING', enum: HIGHLIGHTS.map((h) => h.id) },
      description: 'Các nhóm Tin nổi bật Instagram phù hợp (nhiều nhóm): mùa, ngày lễ, phong cách',
    },
  },
  required: [
    'category',
    'productName',
    'tags',
    'targetAudience',
    'sellingPoints',
    'price',
    'caption',
    'topicTag',
    'cta',
    'bestTime',
    'score',
    'scoreReason',
    'tips',
    'highlights',
  ],
};

const HIGHLIGHT_GUIDE = HIGHLIGHTS.map((h) => `  • ${h.id} = ${h.label}: ${h.hint}`).join('\n');

function buildPrompt(post: Post, existingCategories: string[]): string {
  return `Bạn là chuyên gia bán hàng thời trang online và marketing trên Threads tại Việt Nam.
Phân tích bài đăng dưới đây của shop @${post.pageUsername} (kèm ảnh sản phẩm nếu có) và trả về JSON theo schema.

Yêu cầu:
- category: chọn MỘT danh mục ngắn gọn bằng tiếng Việt. Nếu phù hợp, hãy dùng lại đúng một trong các danh mục đã có: ${
    existingCategories.length > 0 ? existingCategories.join(', ') : '(chưa có)'
  }.
- caption: viết lại caption để đăng lên Threads, giúp tiếp cận và chốt đơn người mua tốt hơn:
  • Dòng đầu là "hook" gây tò mò hoặc nêu lợi ích chính (không giật tít sai sự thật).
  • Giữ nguyên các thông tin quan trọng của bài gốc: giá, size, chất liệu, ưu đãi, cách đặt hàng. KHÔNG bịa giá, khuyến mãi hay thông tin không có trong bài gốc/ảnh.
  • Giọng văn tự nhiên, thân thiện như người bán hàng thật, phù hợp Threads; xuống dòng cho dễ đọc; emoji vừa phải.
  • Kết thúc bằng lời kêu gọi hành động (ví dụ: comment/inbox để được tư vấn size).
  • Không dùng quá 1 hashtag; TỐI ĐA 450 ký tự.
- topicTag: một chủ đề Threads giúp người quan tâm tìm thấy bài (ví dụ: Thời trang nữ, Áo len), không có dấu #.
- bestTime: khung giờ đăng phù hợp với người mua mục tiêu, theo giờ Việt Nam.
- score: tiềm năng bán hàng của bài (1-10) dựa trên sản phẩm, ảnh và nội dung.
- tips: mẹo cụ thể để bài này tiếp cận người mua tốt hơn trên Threads (trả lời comment, đăng lại, ghép bài, …).
- highlights: chọn các nhóm Tin nổi bật trên Instagram mà sản phẩm phù hợp – thường 1-2 mùa, 0-3 ngày lễ, 1-3 phong cách. Chỉ chọn khi thật sự hợp. Danh sách:
${HIGHLIGHT_GUIDE}

Bài đăng gốc (loại media: ${post.mediaType}, ${post.mediaCount} ảnh/video):
"""
${post.caption || '(không có caption)'}
"""`;
}

interface GeminiResponse {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  modelVersion?: string;
  promptFeedback?: { blockReason?: string };
}

async function generate(model: string, parts: unknown[], schema: object = responseSchema, temperature = 0.7): Promise<{ text: string; model: string }> {
  const apiKey = env().gemini.apiKey;
  if (!apiKey) throw new Error('GEMINI_API_KEY chưa được cấu hình');
  const res = await fetchWithRetry(
    `${API}/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { responseMimeType: 'application/json', responseSchema: schema, temperature },
      }),
    },
    2,
  );
  const data = (await res.json()) as GeminiResponse;
  if (data.promptFeedback?.blockReason) throw new Error(`Gemini từ chối nội dung: ${data.promptFeedback.blockReason}`);
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) throw new Error(`Gemini không trả về nội dung (${data.candidates?.[0]?.finishReason ?? 'unknown'})`);
  return { text, model: data.modelVersion ?? model };
}

export async function analyzePost(post: Post, existingCategories: string[]): Promise<Analysis & { model: string }> {
  const parts: unknown[] = [{ text: buildPrompt(post, existingCategories) }];
  const images = post.media.filter((m) => m.kind === 'image' && m.driveId).slice(0, MAX_IMAGES);
  for (const m of images) {
    try {
      const file = await downloadDriveFile(m.driveId as string, MAX_IMAGE_BYTES);
      if (file) parts.push({ inlineData: { mimeType: file.mimeType, data: file.data.toString('base64') } });
    } catch {
      // A missing image only lowers analysis quality; continue with the text.
    }
  }

  const result = await generateWithFallback(parts);

  const parsed = analysisSchema.parse(JSON.parse(result.text));
  return {
    ...parsed,
    tags: parsed.tags.map((t) => t.trim()).filter(Boolean).slice(0, 8),
    topicTag: parsed.topicTag.replace(/^#/, '').replace(/[.&]/g, '').trim().slice(0, 50),
    score: Math.min(10, Math.max(1, Math.round(parsed.score))),
    caption: parsed.caption.trim().slice(0, THREADS_TEXT_LIMIT * 2),
    highlights: cleanHighlights(parsed.highlights),
    model: result.model,
  };
}

async function generateWithFallback(parts: unknown[], schema?: object, temperature?: number): Promise<{ text: string; model: string }> {
  const { model, fallbackModel } = env().gemini;
  try {
    return await generate(model, parts, schema, temperature);
  } catch (err) {
    const overloaded = err instanceof HttpError && (err.status === 429 || err.status >= 500 || err.status === 404);
    if (!overloaded || fallbackModel === model) throw err;
    return generate(fallbackModel, parts, schema, temperature);
  }
}

export interface HighlightInput {
  id: string;
  name: string;
  category: string;
  tags: string[];
  text: string;
}

const highlightBatchSchema = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          highlights: { type: 'ARRAY', items: { type: 'STRING', enum: HIGHLIGHTS.map((h) => h.id) } },
        },
        required: ['id', 'highlights'],
      },
    },
  },
  required: ['items'],
};

/** Assigns Instagram highlight groups to many products in one text-only request. */
export async function classifyHighlights(items: HighlightInput[]): Promise<Map<string, string[]>> {
  const list = items
    .map((p) => `- id: ${p.id}\n  tên: ${p.name}\n  danh mục: ${p.category}\n  nhãn: ${p.tags.join(', ')}\n  mô tả: ${p.text.replace(/\s+/g, ' ').slice(0, 400)}`)
    .join('\n');
  const prompt = `Bạn là stylist kiêm người bán hàng thời trang nữ trên Instagram tại Việt Nam.
Xếp mỗi sản phẩm dưới đây vào các nhóm "Tin nổi bật" phù hợp (một sản phẩm có thể thuộc nhiều nhóm): thường 1-2 mùa, 0-3 ngày lễ (chỉ khi thật sự hợp để mặc/tặng dịp đó), 1-3 phong cách.
Các nhóm:
${HIGHLIGHT_GUIDE}

Sản phẩm:
${list}

Trả về JSON: items = [{ id, highlights: [mã nhóm] }] cho TẤT CẢ sản phẩm, giữ nguyên id.`;
  const result = await generateWithFallback([{ text: prompt }], highlightBatchSchema, 0.3);
  const parsed = z.object({ items: z.array(z.object({ id: z.string(), highlights: z.array(z.string()) })) }).parse(JSON.parse(result.text));
  return new Map(parsed.items.map((i) => [i.id, cleanHighlights(i.highlights)]));
}
