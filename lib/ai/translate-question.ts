/**
 * One plain-English card question → an /opt state patch, through Volzar. Shared
 * by the /opt Volzar scope (POST /api/volzar/translate) and Discord's /search,
 * so both sit behind the same limits: per-user burst, the daily quotas (this IS
 * a Volzar message and is metered as one) and the server-side key.
 *
 * The reply is sanitised against the real vocabulary (lib/search/volzar-translate)
 * — nothing the model invents reaches the search.
 */
import { userService, llmUsageService, facetService } from '@/lib/services';
import { rateLimit } from '@/lib/rate-limit';
import { createLlm } from '@/lib/ai/openrouter';
import { DEFAULT_CHAT_MODEL, dailyLimitFor, globalDailyLimit } from '@/lib/ai/tiers';
import { buildTranslateSystemPrompt, parseTranslation, translationToOptState, type FacetTagVocab, type Translation } from '@/lib/search/volzar-translate';
import type { OptUiState } from '@/lib/search/opt-url-state';

const RATE_LIMIT = { limit: 30, windowMs: 3_600_000 }; // shares the chat's shape: 30/hour/user
export const MAX_QUESTION_CHARS = 300;

export type TranslateQuestionResult =
  | { success: true; state: Partial<OptUiState>; filters: Translation }
  | { success: false; status: number; error: string };

const refuse = (status: number, error: string): TranslateQuestionResult => ({ success: false, status, error });

/** `userId` must already be authenticated by the caller; `question` trimmed. */
export async function translateQuestion(userId: string, question: string): Promise<TranslateQuestionResult> {
  if (!process.env.OPENROUTER_API_KEY) return refuse(503, 'Volzar is not configured on this deployment');
  if (question.length > MAX_QUESTION_CHARS) return refuse(400, `Keep it under ${MAX_QUESTION_CHARS} characters`);

  const limitResult = await rateLimit({ key: `volzar:${userId}`, limit: RATE_LIMIT.limit, window: RATE_LIMIT.windowMs });
  if (!limitResult.success) return refuse(429, 'Rate limit exceeded');

  // Daily quotas — identical policy to the chat route (superadmins exempt,
  // fails open on read errors).
  const access = await userService.getVolzarAccess(userId);
  const isSuperAdmin = access.success && !!access.data?.isSuperAdmin;
  if (!isSuperAdmin) {
    const dailyLimit = dailyLimitFor(access.success ? access.data : undefined);
    const [usedToday, usedGlobally] = await Promise.all([
      llmUsageService.getTodayRequestCount(userId),
      llmUsageService.getTodayGlobalRequestCount(),
    ]);
    if (usedToday.success && usedToday.data >= dailyLimit) {
      return refuse(429, `Daily Volzar limit reached (${dailyLimit}/day) — resets at midnight UTC.`);
    }
    if (usedGlobally.success && usedGlobally.data >= globalDailyLimit()) {
      return refuse(429, 'Volzar is at capacity today — try again after midnight UTC');
    }
  }

  // Live curated facet tags (non-draft) — listed in the prompt and used to
  // validate what comes back. A failed read just means no tags this turn.
  let facetTags: FacetTagVocab[] = [];
  try {
    const tags = await facetService.getTagUsageCounts();
    if (tags.success) facetTags = tags.data.filter((t) => !t.draft).map((t) => ({ id: t.id, label: t.label, def: t.def ?? null }));
  } catch (error) {
    console.error('[volzar/translate] facet tag read failed:', error);
  }

  // One completion, no tools: collect the text and the usage frame.
  const model = DEFAULT_CHAT_MODEL;
  const llm = createLlm({ model });
  let reply = '';
  let usage = { prompt_tokens: 0, completion_tokens: 0 };
  try {
    for await (const delta of llm({
      messages: [
        { role: 'system', content: buildTranslateSystemPrompt({ facetTags }) },
        { role: 'user', content: question },
      ],
      tools: [],
    })) {
      if (delta.kind === 'text') reply += delta.text;
      else if (delta.kind === 'usage') usage = delta.usage;
    }
  } catch (error) {
    console.error('[volzar/translate] LLM error:', error);
    return refuse(502, 'Volzar could not answer right now — try again');
  }

  void llmUsageService
    .recordTurn({ userId, model, promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens })
    .then((r) => { if (!r.success) console.error('[volzar/translate] usage record failed:', r.error); })
    .catch((error) => console.error('[volzar/translate] usage record failed:', error));

  const filters = parseTranslation(reply, { facetTagIds: new Set(facetTags.map((t) => t.id)), question });
  if (!filters) return refuse(422, 'Volzar could not turn that into a search — try rephrasing');
  return { success: true, state: translationToOptState(filters), filters };
}
