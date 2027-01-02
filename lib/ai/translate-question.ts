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
import { createLlm, type ReasoningEffort } from '@/lib/ai/openrouter';
import { DEFAULT_CHAT_MODEL, FREE_TRANSLATE_MODEL, dailyLimitFor, globalDailyLimit } from '@/lib/ai/tiers';
import { buildTranslateSystemPrompt, parseTranslation, translationToOptState, type FacetTagVocab, type Translation } from '@/lib/search/volzar-translate';
import type { OptUiState } from '@/lib/search/opt-url-state';

const RATE_LIMIT = { limit: 30, windowMs: 3_600_000 }; // shares the chat's shape: 30/hour/user
export const MAX_QUESTION_CHARS = 300;
const FREE_MODEL_TIMEOUT_MS = 5_000; // usually ~1 s at low effort, with rare 8 s outliers

export type TranslateQuestionResult =
  | { success: true; state: Partial<OptUiState>; filters: Translation }
  | { success: false; status: number; error: string };

const refuse = (status: number, error: string): TranslateQuestionResult => ({ success: false, status, error });

export interface Completion { model: string; reply: string; usage: { prompt_tokens: number; completion_tokens: number } }

/** One completion, no tools: collect the text and the usage frame. */
export async function complete(
  llm: { model: string; reasoningEffort?: ReasoningEffort },
  system: string,
  question: string,
  signal?: AbortSignal,
): Promise<Completion> {
  let reply = '';
  let usage = { prompt_tokens: 0, completion_tokens: 0 };
  for await (const delta of createLlm(llm)({
    messages: [{ role: 'system', content: system }, { role: 'user', content: question }],
    tools: [],
    signal,
  })) {
    if (delta.kind === 'text') reply += delta.text;
    else if (delta.kind === 'usage') usage = delta.usage;
  }
  return { model: llm.model, reply, usage };
}

/**
 * The limits every one-shot Volzar call sits behind: the per-user burst and
 * the daily quotas — identical policy to the chat route (superadmins exempt,
 * fails open on read errors). Null = go ahead.
 */
export async function checkVolzarLimits(userId: string): Promise<{ success: false; status: number; error: string } | null> {
  const limitResult = await rateLimit({ key: `volzar:${userId}`, limit: RATE_LIMIT.limit, window: RATE_LIMIT.windowMs });
  if (!limitResult.success) return { success: false, status: 429, error: 'Rate limit exceeded' };

  const access = await userService.getVolzarAccess(userId);
  const isSuperAdmin = access.success && !!access.data?.isSuperAdmin;
  if (!isSuperAdmin) {
    const dailyLimit = dailyLimitFor(access.success ? access.data : undefined);
    const [usedToday, usedGlobally] = await Promise.all([
      llmUsageService.getTodayRequestCount(userId),
      llmUsageService.getTodayGlobalRequestCount(),
    ]);
    if (usedToday.success && usedToday.data >= dailyLimit) {
      return { success: false, status: 429, error: `Daily Volzar limit reached (${dailyLimit}/day) — resets at midnight UTC.` };
    }
    if (usedGlobally.success && usedGlobally.data >= globalDailyLimit()) {
      return { success: false, status: 429, error: 'Volzar is at capacity today — try again after midnight UTC' };
    }
  }
  return null;
}

/**
 * `userId` must already be authenticated by the caller; `question` trimmed.
 * `freeFirst` tries the free model before the paid one: cheaper, but slower.
 */
export async function translateQuestion(
  userId: string,
  question: string,
  opts: { freeFirst?: boolean } = {},
): Promise<TranslateQuestionResult> {
  if (!process.env.OPENROUTER_API_KEY) return refuse(503, 'Volzar is not configured on this deployment');
  if (question.length > MAX_QUESTION_CHARS) return refuse(400, `Keep it under ${MAX_QUESTION_CHARS} characters`);

  const refused = await checkVolzarLimits(userId);
  if (refused) return refused;

  // Live curated facet tags (non-draft) — listed in the prompt and used to
  // validate what comes back. A failed read just means no tags this turn.
  let facetTags: FacetTagVocab[] = [];
  try {
    const tags = await facetService.getTagUsageCounts();
    if (tags.success) facetTags = tags.data.filter((t) => !t.draft).map((t) => ({ id: t.id, label: t.label, def: t.def ?? null }));
  } catch (error) {
    console.error('[volzar/translate] facet tag read failed:', error);
  }

  // Any failure of the free model (429, withdrawn, outage, too slow) falls
  // through to the paid one.
  const system = buildTranslateSystemPrompt({ facetTags });
  let answer: Completion | undefined;
  if (opts.freeFirst) {
    try {
      answer = await complete({ model: FREE_TRANSLATE_MODEL, reasoningEffort: 'low' }, system, question, AbortSignal.timeout(FREE_MODEL_TIMEOUT_MS));
    } catch (error) {
      console.warn('[volzar/translate] free model failed, using the paid one:', error instanceof Error ? error.message : error);
    }
  }
  try {
    answer ??= await complete({ model: DEFAULT_CHAT_MODEL }, system, question);
  } catch (error) {
    console.error('[volzar/translate] LLM error:', error);
    return refuse(502, 'Volzar could not answer right now — try again');
  }
  const { model, reply, usage } = answer;

  void llmUsageService
    .recordTurn({ userId, model, promptTokens: usage.prompt_tokens, completionTokens: usage.completion_tokens })
    .then((r) => { if (!r.success) console.error('[volzar/translate] usage record failed:', r.error); })
    .catch((error) => console.error('[volzar/translate] usage record failed:', error));

  const filters = parseTranslation(reply, { facetTagIds: new Set(facetTags.map((t) => t.id)), question });
  if (!filters) return refuse(422, 'Volzar could not turn that into a search — try rephrasing');
  return { success: true, state: translationToOptState(filters), filters };
}
