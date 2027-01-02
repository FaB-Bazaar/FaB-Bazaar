/**
 * "Have Volzar link the cards": the writer's texts → the same texts with card
 * names wrapped in <InlineCard>. ONE model call, behind the same limits as
 * every other one-shot Volzar call, and metered as a Volzar message.
 *
 * The model only points at words (lib/articles/tag-cards); a mention is linked
 * only when those words are in the text AND the card it names exists — nothing
 * the model invents reaches the article, and the prose itself is never
 * rewritten.
 */
import { llmUsageService, printingsService } from '@/lib/services';
import { DEFAULT_CHAT_MODEL } from '@/lib/ai/tiers';
import { checkVolzarLimits, complete, type Completion } from '@/lib/ai/translate-question';
import {
  applyCardTags,
  buildTagCardsSystemPrompt,
  parseCardMentions,
  MAX_TAG_TEXT_CHARS,
  MAX_TAG_TEXTS,
  type CardTag,
} from '@/lib/articles/tag-cards';

export type TagCardsResult =
  | { success: true; texts: string[]; linked: number }
  | { success: false; status: number; error: string };

const refuse = (status: number, error: string): TagCardsResult => ({ success: false, status, error });

interface ResolvedPrinting { printing_id: string; pitch?: number | null; language: string; image_url?: string | null }

/** The printing a link shows: English with an image first; with no pitch named, the lowest one (red). */
function pickPrinting(printings: ResolvedPrinting[]): ResolvedPrinting | undefined {
  const rank = (p: ResolvedPrinting) => (p.language === 'en' ? 0 : 2) + (p.image_url ? 0 : 1);
  return [...printings].sort((a, b) => rank(a) - rank(b) || (a.pitch ?? 0) - (b.pitch ?? 0))[0];
}

/** `userId` must already be authenticated by the caller. */
export async function tagCardsInTexts(userId: string, texts: string[]): Promise<TagCardsResult> {
  if (!process.env.OPENROUTER_API_KEY) return refuse(503, 'Volzar is not configured on this deployment');
  if (texts.length > MAX_TAG_TEXTS) return refuse(400, 'Too many text boxes at once');
  const passages = texts.filter((t) => t.trim());
  if (passages.length === 0) return refuse(400, 'Write something first');
  if (passages.reduce((n, t) => n + t.length, 0) > MAX_TAG_TEXT_CHARS) {
    return refuse(400, `Too much text at once — keep it under ${MAX_TAG_TEXT_CHARS.toLocaleString('en-US')} characters`);
  }

  const refused = await checkVolzarLimits(userId);
  if (refused) return refused;

  let answer: Completion;
  try {
    answer = await complete({ model: DEFAULT_CHAT_MODEL }, buildTagCardsSystemPrompt(), JSON.stringify(passages));
  } catch (error) {
    console.error('[volzar/tag-cards] LLM error:', error);
    return refuse(502, 'Volzar could not answer right now — try again');
  }

  void llmUsageService
    .recordTurn({ userId, model: answer.model, promptTokens: answer.usage.prompt_tokens, completionTokens: answer.usage.completion_tokens })
    .then((r) => { if (!r.success) console.error('[volzar/tag-cards] usage record failed:', r.error); })
    .catch((error) => console.error('[volzar/tag-cards] usage record failed:', error));

  const mentions = parseCardMentions(answer.reply, passages);
  if (mentions.length === 0) return { success: true, texts, linked: 0 };

  // One lookup per distinct (card, pitch).
  const keyOf = (m: { card: string; pitch?: number }) => `${m.card.toLowerCase()}|${m.pitch ?? ''}`;
  const lookups = new Map<string, { name: string; pitch?: number }>();
  for (const m of mentions) {
    if (!lookups.has(keyOf(m))) lookups.set(keyOf(m), m.pitch ? { name: m.card, pitch: m.pitch } : { name: m.card });
  }
  const resolved = await printingsService.bulkResolveByName([...lookups.values()], { frontFaceOnly: true });
  if (!resolved.success) return refuse(500, 'Could not look the cards up — try again');

  const printingByKey = new Map<string, string>();
  for (const entry of resolved.data) {
    const pick = pickPrinting(entry.printings);
    if (pick) printingByKey.set(keyOf({ card: entry.name, pitch: entry.pitch }), pick.printing_id);
  }

  const tags: CardTag[] = [];
  for (const m of mentions) {
    const printingId = printingByKey.get(keyOf(m));
    if (printingId) tags.push({ mention: m.mention, printingId });
  }

  let linked = 0;
  const out = texts.map((text) => {
    const result = applyCardTags(text, tags);
    linked += result.count;
    return result.text;
  });
  return { success: true, texts: out, linked };
}
