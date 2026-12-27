import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { toPlainEnglish } from './src/utils/plainEnglish';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

let cachedClientKey = '';
let cachedClient: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  if (cachedClient && cachedClientKey === apiKey) {
    return cachedClient;
  }
  cachedClientKey = apiKey;
  cachedClient = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
  return cachedClient;
}

type InteractionSource = { url: string; title?: string };
type ValidSubject = 'Mathematics' | 'Physics' | 'Chemistry' | 'Biology' | 'Critical Thinking';
const VALID_SUBJECTS: readonly ValidSubject[] = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Critical Thinking',
];

const TIER_LABELS: Record<number, string> = {
  1: 'Medium',
  2: 'Hard',
  3: 'Complex',
  4: 'Critical',
  5: 'Super Critical',
};

interface SanitizedPdfSpec {
  id: string;
  title: string;
  subtitle?: string;
  filename?: string;
  sections: Array<{ heading: string; body: string }>;
}

interface SanitizedTestSpec {
  id: string;
  title: string;
  subject: ValidSubject;
  chapter?: string;
  mode: 'quiz' | 'mock';
  secondsPerQuestion: number;
  questions: Array<{
    id: string;
    signature: string;
    templateId: string;
    subject: ValidSubject;
    chapter: string;
    topicTag: string;
    difficultyTier: 1 | 2 | 3 | 4 | 5;
    difficultyLabel: string;
    difficultyScore: number;
    questionNumber: number;
    prompt: string;
    options: [string, string, string, string];
    correctIndex: 0 | 1 | 2 | 3;
    explanation: string;
    conceptHint: string;
  }>;
}

function sanitizePdfArgs(args: unknown, index: number): SanitizedPdfSpec | null {
  if (!args || typeof args !== 'object') return null;
  const raw = args as Record<string, unknown>;
  const title = toPlainEnglish(String(raw.title ?? '')).trim();
  const sectionsRaw = Array.isArray(raw.sections) ? raw.sections : [];
  const sections = sectionsRaw
    .map((s) => {
      if (!s || typeof s !== 'object') return null;
      const item = s as Record<string, unknown>;
      const heading = toPlainEnglish(String(item.heading ?? 'Section')).trim();
      const body = toPlainEnglish(String(item.body ?? '')).trim();
      if (!body) return null;
      return { heading: heading || 'Notes', body };
    })
    .filter((x): x is { heading: string; body: string } => x !== null)
    .slice(0, 20);

  if (!title || sections.length === 0) return null;
  return {
    id: `ai-pdf-${Date.now()}-${index}`,
    title,
    subtitle: raw.subtitle ? toPlainEnglish(String(raw.subtitle)).trim() : undefined,
    filename: raw.filename ? String(raw.filename).trim() : undefined,
    sections,
  };
}

function normalizeSubject(input: unknown): ValidSubject {
  const s = String(input ?? '').trim().toLowerCase();
  if (s.startsWith('math')) return 'Mathematics';
  if (s.startsWith('phy')) return 'Physics';
  if (s.startsWith('chem')) return 'Chemistry';
  if (s.startsWith('bio')) return 'Biology';
  if (s.startsWith('crit') || s.startsWith('logic') || s.startsWith('reason')) return 'Critical Thinking';
  return 'Mathematics';
}

function sanitizeTestArgs(args: unknown, index: number): SanitizedTestSpec | null {
  if (!args || typeof args !== 'object') return null;
  const raw = args as Record<string, unknown>;
  const title = toPlainEnglish(String(raw.title ?? 'Custom NSTSE Practice Test')).trim();
  const defaultSubject = normalizeSubject(raw.subject);
  const defaultChapter = raw.chapter ? toPlainEnglish(String(raw.chapter)).trim() : defaultSubject;
  const mode: 'quiz' | 'mock' = raw.mode === 'mock' ? 'mock' : 'quiz';
  const spq = Math.min(180, Math.max(20, Math.round(Number(raw.secondsPerQuestion) || 45)));
  const rawQuestions = Array.isArray(raw.questions) ? raw.questions : [];
  const total = rawQuestions.length;

  const questions: SanitizedTestSpec['questions'] = [];
  for (let i = 0; i < rawQuestions.length && questions.length < 30; i++) {
    const q = rawQuestions[i] as Record<string, unknown>;
    if (!q || typeof q !== 'object') continue;
    const prompt = toPlainEnglish(String(q.prompt ?? '')).trim();
    const optsRaw = Array.isArray(q.options) ? q.options.map((o) => toPlainEnglish(String(o ?? '')).trim()) : [];
    if (!prompt || optsRaw.length !== 4 || new Set(optsRaw).size !== 4) continue;
    const rawIdx = Number(q.correctIndex);
    const correctIndex = (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx <= 3 ? rawIdx : 0) as 0 | 1 | 2 | 3;
    const tierNum = Math.min(5, Math.max(1, Math.round(Number(q.difficultyTier) || Math.ceil(((i + 1) / Math.max(1, total)) * 5)))) as
      | 1
      | 2
      | 3
      | 4
      | 5;
    const qSubject = q.subject ? normalizeSubject(q.subject) : defaultSubject;
    const qChapter = q.chapter ? toPlainEnglish(String(q.chapter)).trim() : defaultChapter;
    const explanation =
      toPlainEnglish(String(q.explanation ?? '')).trim() ||
      `The correct option is ${optsRaw[correctIndex]}.`;
    const conceptHint =
      toPlainEnglish(String(q.conceptHint ?? '')).trim() ||
      `Review the key concept in ${qChapter}.`;

    questions.push({
      id: `ai-q-${Date.now()}-${index}-${questions.length + 1}`,
      signature: `ai:${prompt.toLowerCase().replace(/\s+/g, ' ')}`,
      templateId: `ai-mentor-${qSubject.toLowerCase().replace(/\s+/g, '-')}`,
      subject: qSubject,
      chapter: qChapter,
      topicTag: qChapter,
      difficultyTier: tierNum,
      difficultyLabel: TIER_LABELS[tierNum] || 'Medium',
      difficultyScore: Math.min(100, Math.max(10, Math.round(10 + ((questions.length) / Math.max(1, total - 1)) * 90))),
      questionNumber: questions.length + 1,
      prompt,
      options: [optsRaw[0], optsRaw[1], optsRaw[2], optsRaw[3]],
      correctIndex,
      explanation,
      conceptHint,
    });
  }

  if (questions.length < 1) return null;
  return {
    id: `ai-test-${Date.now()}-${index}`,
    title: title || 'Custom NSTSE Practice Test',
    subject: defaultSubject,
    chapter: defaultChapter,
    mode,
    secondsPerQuestion: spq,
    questions,
  };
}

function extractInteractionTextAndSources(interaction: {
  output_text?: string;
  steps?: Array<{
    type?: string;
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<{ type?: string; url?: string; title?: string }>;
    }>;
  }>;
}): { text: string; sources: InteractionSource[] } {
  const parts: string[] = [];
  const sourceMap = new Map<string, InteractionSource>();

  for (const step of interaction.steps ?? []) {
    if (step.type !== 'model_output') continue;
    for (const block of step.content ?? []) {
      if (block.type === 'text') {
        if (block.text) {
          parts.push(block.text);
        }
        for (const ann of block.annotations ?? []) {
          if (ann.type === 'url_citation' && ann.url && !sourceMap.has(ann.url)) {
            sourceMap.set(ann.url, { url: ann.url, title: ann.title });
          }
        }
      }
    }
  }

  const combined = parts.join('\n').trim() || interaction.output_text?.trim() || '';
  return { text: combined, sources: Array.from(sourceMap.values()).slice(0, 8) };
}

const CORE_TOOLS = [
  { type: 'url_context' as const },
  {
    type: 'function' as const,
    name: 'generate_pdf',
    description:
      'Generate a real downloadable, formatted multi-page PDF document (such as study notes, formula sheets, chapter summaries, revision guides, or solved question sheets). Use this whenever the user asks to create, generate, make, or export a PDF.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Clear document title (e.g., "Class 9 Algebraic Identities Formula Sheet").',
        },
        subtitle: {
          type: 'string',
          description: 'Short subtitle describing the scope or purpose of the PDF.',
        },
        filename: {
          type: 'string',
          description: 'Short slug filename without extension (e.g., "algebraic-identities-notes").',
        },
        sections: {
          type: 'array',
          description: 'Ordered sections of thorough, well-structured content in plain readable English.',
          items: {
            type: 'object',
            properties: {
              heading: { type: 'string', description: 'Section heading.' },
              body: {
                type: 'string',
                description:
                  'Detailed section text with explanations, formulas using readable symbols, worked examples, and key points. No Markdown or LaTeX.',
              },
            },
            required: ['heading', 'body'],
          },
        },
      },
      required: ['title', 'sections'],
    },
  },
  {
    type: 'function' as const,
    name: 'create_test',
    description:
      'Create a real interactive MCQ test or mock exam that the student can launch directly inside the app AND download as a printable Question Paper PDF with Answer Key. Use this whenever the user asks to make, build, create, or give them a test, quiz, mock paper, or practice set.',
    parameters: {
      type: 'object',
      properties: {
        title: {
          type: 'string',
          description: 'Title of the test (e.g., "Force & Laws of Motion Practice Test").',
        },
        subject: {
          type: 'string',
          enum: [...VALID_SUBJECTS],
          description: 'Primary subject of the test.',
        },
        chapter: {
          type: 'string',
          description: 'Chapter name or topic covered.',
        },
        mode: {
          type: 'string',
          enum: ['quiz', 'mock'],
          description: 'quiz for instant feedback, mock for exam-style submission.',
        },
        secondsPerQuestion: {
          type: 'integer',
          description: 'Recommended seconds per question (typically 45 to 90).',
        },
        questions: {
          type: 'array',
          description:
            'Array of carefully verified multiple-choice questions (honor the requested count, defaulting to 10 when unspecified, max 25). Every question must have 4 distinct options and a double-checked correctIndex.',
          items: {
            type: 'object',
            properties: {
              prompt: { type: 'string', description: 'Full question text.' },
              options: {
                type: 'array',
                items: { type: 'string' },
                description: 'Exactly 4 distinct answer choices.',
              },
              correctIndex: {
                type: 'integer',
                description: '0-based index (0, 1, 2, or 3) of the verified correct option.',
              },
              explanation: {
                type: 'string',
                description: 'Step-by-step plain-English solution explaining why the answer is right.',
              },
              conceptHint: {
                type: 'string',
                description: 'Short hint pointing to the key formula or idea.',
              },
              difficultyTier: {
                type: 'integer',
                description: 'Difficulty from 1 (Medium) to 5 (Super Critical).',
              },
              subject: {
                type: 'string',
                enum: [...VALID_SUBJECTS],
              },
              chapter: { type: 'string' },
            },
            required: ['prompt', 'options', 'correctIndex', 'explanation'],
          },
        },
      },
      required: ['title', 'subject', 'questions'],
    },
  },
];

const URL_CONTEXT_TOOL = CORE_TOOLS[0];
const PDF_TOOL = CORE_TOOLS[1];
const TEST_TOOL = CORE_TOOLS[2];
const GOOGLE_SEARCH_TOOL = { type: 'google_search' as const };

// Avoid stalling every prompt on google_search if this key's free-tier quota does not include Search grounding.
let searchQuotaCooldownUntil = 0;

function buildToolSummaryText(pdfs: SanitizedPdfSpec[], tests: SanitizedTestSpec[]): string {
  const lines: string[] = [];

  if (pdfs.length > 0) {
    for (const pdf of pdfs) {
      const headings = pdf.sections.map((s, i) => `${i + 1}. ${s.heading}`).join('\n');
      lines.push(
        `I have created your downloadable PDF titled "${pdf.title}" with ${pdf.sections.length} section${pdf.sections.length === 1 ? '' : 's'}:\n${headings}\n\nClick Download PDF on the card below to save or print it.`
      );
    }
  }

  if (tests.length > 0) {
    for (const test of tests) {
      lines.push(
        `I have built your ${test.questions.length}-question practice test titled "${test.title}" (${test.subject}${test.chapter ? ` - ${test.chapter}` : ''}).\n\nClick Start Test on the card below to take it with instant feedback, or click Download Paper PDF for a printable question paper and answer key.`
      );
    }
  }

  return lines.join('\n\n');
}

function getApiErrorDetails(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : 'AI request failed.';
  const lower = rawMessage.toLowerCase();

  if (lower.includes('api_key_invalid') || lower.includes('api key not valid') || lower.includes('401')) {
    return {
      status: 403,
      message: 'Your Gemini API key appears invalid or expired. Please update GEMINI_API_KEY in Settings > Secrets (or your hosting environment variables).',
    };
  }
  if (lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'The Gemini API denied access for this key. Please check that GEMINI_API_KEY is valid and enabled in Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: 'The AI service reached its rate limit or quota. Please wait a moment and try again, or check your Gemini API billing quota.',
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 502,
      message: 'The configured AI model is temporarily unavailable. Please try again in a moment.',
    };
  }
  return { status: 500, message: rawMessage };
}

async function runWithTransientRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message.toLowerCase() : '';
    const isTransient =
      msg.includes('503') ||
      msg.includes('500') ||
      msg.includes('overloaded') ||
      msg.includes('unavailable') ||
      msg.includes('fetch failed') ||
      msg.includes('timeout');
    if (!isTransient) throw err;
    await new Promise((resolve) => setTimeout(resolve, 650));
    return await fn();
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(getAiClient()),
    });
  });

  app.post('/api/ai/tutor', async (req, res) => {
    try {
      const { prompt, context, history, persona } = req.body ?? {};
      if (!prompt || typeof prompt !== 'string' || !prompt.trim()) {
        res.status(400).json({ error: 'Please enter a question.' });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Live AI is not configured on this server yet because GEMINI_API_KEY is missing. Please add GEMINI_API_KEY in Settings > Secrets (or your hosting environment settings) so I can answer real-time questions, search the web, make tests, and generate PDFs.',
        });
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const trimmedPrompt = prompt.trim();
      const wantsUrlContext = /https?:\/\/\S+/i.test(trimmedPrompt);
      const wantsPdf = /\b(pdf|downloadable|printable|notes sheet|formula sheet|revision sheet|export|save as|document|worksheet)\b/i.test(
        trimmedPrompt
      );
      const wantsTest = /\b(test|quiz|mock|practice set|practice paper|question paper|mcq|mcqs|assessment|exam paper|questions on)\b/i.test(
        trimmedPrompt
      );
      const wantsWebSearch =
        /\b(search|google|latest|today|recent|current|news|live|2025|2026|2027|notification|schedule|date|announced|who won|price|weather|score today|browse)\b/i.test(
          trimmedPrompt
        );

      const wordLimitMatch = trimmedPrompt.match(
        /\b(?:in|within|under|max(?:imum)?|about|around|no more than|less than|up to)?\s*(\d{1,4})\s*words?\b/i
      );
      const unitLimitMatch = trimmedPrompt.match(
        /\b(?:in|within|under|max(?:imum)?|about|around|no more than|less than|up to)?\s*(\d{1,2})\s*(lines?|sentences?|bullets?|points?)\b/i
      );
      const explicitWordLimit = wordLimitMatch ? Math.min(1500, Math.max(5, Number(wordLimitMatch[1]))) : null;
      const explicitUnitLimit = unitLimitMatch
        ? { count: Math.min(20, Math.max(1, Number(unitLimitMatch[1]))), unit: unitLimitMatch[2].toLowerCase() }
        : null;
      const wantsOneLine = /\b(one line|1 line|single line|one sentence|1 sentence|tldr|tl;dr|yes or no|one word|1 word)\b/i.test(
        trimmedPrompt
      );
      const wantsShort = /\b(short|brief|briefly|concise|quick|simple|simply|compact|just the answer|only answer|direct answer|to the point|summary|summarize|in short)\b/i.test(
        trimmedPrompt
      );
      const wantsDetailed = /\b(in detail|detailed|elaborate|thorough|deep dive|full explanation|essay|step by step|complete guide|worked example|comprehensive|explain fully|long answer|all details)\b/i.test(
        trimmedPrompt
      );

      const isSimpleQuestion =
        !wantsUrlContext &&
        !wantsPdf &&
        !wantsTest &&
        !wantsWebSearch &&
        !wantsDetailed &&
        (Boolean(explicitWordLimit && explicitWordLimit <= 100) ||
          Boolean(explicitUnitLimit && explicitUnitLimit.count <= 5) ||
          wantsOneLine ||
          wantsShort ||
          (trimmedPrompt.length <= 120 &&
            !/\b(derive|derivation|proof|prove|solve|calculate|numerical|compare|difference)\b/i.test(
              trimmedPrompt
            )));

      let lengthDirective =
        'Default length: keep it crisp, focused, and easy to scan (roughly 50 to 130 words). Give the direct answer first, then only the essential steps or one short example if it truly helps. Skip extra tips, exam traps, or filler.';
      if (explicitWordLimit) {
        lengthDirective = `STRICT LENGTH LIMIT: The user explicitly asked for about/under ${explicitWordLimit} words. Stay strictly within ${explicitWordLimit} words—do not exceed it.`;
      } else if (explicitUnitLimit) {
        lengthDirective = `STRICT LENGTH LIMIT: The user explicitly asked for ${explicitUnitLimit.count} ${explicitUnitLimit.unit}. Return exactly/at most ${explicitUnitLimit.count} ${explicitUnitLimit.unit} with no extra intro or outro.`;
      } else if (wantsOneLine) {
        lengthDirective =
          'STRICT LENGTH LIMIT: Answer in a single crisp sentence (or single word/number if asked for a yes/no or one-word answer). Zero extra explanation.';
      } else if (wantsShort) {
        lengthDirective =
          'STRICT LENGTH LIMIT: Keep the answer very brief—1 to 3 short sentences (under 60 words). Straight to the point, no fluff.';
      } else if (wantsDetailed) {
        lengthDirective =
          'The user asked for detail: give a well-structured, thorough explanation with clear steps and a worked example where helpful, staying tight and readable without repeating yourself.';
      } else if (isSimpleQuestion) {
        lengthDirective =
          'Keep it short and direct: answer in 1 to 3 clear sentences (around 20 to 60 words). Do not pad with unrequested examples, traps, or long background.';
      }

      const canTryGoogleSearch = wantsWebSearch && Date.now() >= searchQuotaCooldownUntil;
      const requestTools = [
        ...(canTryGoogleSearch ? [GOOGLE_SEARCH_TOOL] : []),
        ...(wantsUrlContext ? [URL_CONTEXT_TOOL] : []),
        ...(wantsPdf ? [PDF_TOOL] : []),
        ...(wantsTest ? [TEST_TOOL] : []),
      ];
      const coreRequestTools = requestTools.filter((t) => t.type !== 'google_search');
      let googleSearchBlockedByQuota = wantsWebSearch && Date.now() < searchQuotaCooldownUntil;

      const selectedModel = 'gemini-3.5-flash-lite';
      const thinkingLevel = isSimpleQuestion ? 'minimal' : 'low';
      const isToolArtifactRequest = wantsPdf || wantsTest;
      const maxOutputTokens = isToolArtifactRequest
        ? undefined
        : explicitWordLimit
          ? Math.max(120, Math.min(2000, Math.round(explicitWordLimit * 2.4)))
          : wantsOneLine
            ? 120
            : explicitUnitLimit
              ? Math.max(160, Math.min(1200, explicitUnitLimit.count * 90))
              : wantsShort
                ? 220
                : wantsDetailed
                  ? 1200
                  : isSimpleQuestion
                    ? 240
                    : 480;

      const systemInstruction = `You are a sharp, helpful Class 9 NSTSE study mentor (${persona || 'Gemini Flash Lite'}) helping Paras. Today is ${today}.

Core rules:
1. Understand exactly what the user needs and adapt strictly to their prompt, tone, and constraints.
2. ${lengthDirective}
3. Never start with greetings or filler ("Hello Paras!", "Sure!", "Great question!", "Here is a clear explanation:"). Start immediately with the answer.
4. Only include worked examples, common mistakes, or extra sections if the user asks for them or they are strictly needed to solve a numerical problem. Only mention the student's practice stats when they ask about progress, scores, or what to study.
5. Tools (only when provided):
   - generate_pdf: call with complete, well-organized sections when the user wants a PDF/notes/sheet.
   - create_test: call with verified answers, 4 distinct options per question, and clear explanations (default 10 questions if unspecified, max 25).
   - url_context / google_search: use to ground your answer accurately.
6. Follow-up questions: build directly on conversation history.
7. Formatting: plain readable text only (no Markdown like #, **, *, backticks, or ---; no LaTeX like $...$ or \\frac). Use clean symbols (², ×, √, π, →).`;

      const historyText = Array.isArray(history)
        ? history
            .filter((m: { role?: string; text?: string; isError?: boolean }) => !m?.isError && m?.text)
            .slice(isSimpleQuestion ? -4 : -8)
            .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'Student' : 'Mentor'}: ${m.text ?? ''}`)
            .join('\n\n')
        : '';

      const wantsProgressContext =
        /\b(weak|strong|score|accuracy|report|progress|history|stats|study tonight|what should i study|improve|plan|remind|syllabus|chapter)\b/i.test(
          trimmedPrompt
        );

      const fullInput = [
        wantsProgressContext && context
          ? `Student Practice Context (use only if relevant to the question):\n${JSON.stringify(context)}`
          : '',
        historyText ? `Conversation So Far:\n${historyText}` : '',
        `Student's Current Question:\n${trimmedPrompt}`,
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');

      const generationConfig = {
        thinking_level: thinkingLevel,
        ...(maxOutputTokens ? { max_output_tokens: maxOutputTokens } : {}),
      };

      let interaction1;
      try {
        interaction1 = await runWithTransientRetry(() =>
          ai.interactions.create({
            model: selectedModel,
            input: fullInput,
            system_instruction: systemInstruction,
            ...(requestTools.length > 0 ? { tools: requestTools } : {}),
            generation_config: generationConfig,
            store: false,
          })
        );
      } catch (searchErr) {
        const msg = searchErr instanceof Error ? searchErr.message.toLowerCase() : '';
        const isQuotaOnSearch =
          canTryGoogleSearch &&
          (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota'));
        if (!isQuotaOnSearch) throw searchErr;

        // Google Search grounding hit quota/billing limit; cool down and immediately answer without it
        searchQuotaCooldownUntil = Date.now() + 10 * 60 * 1000;
        googleSearchBlockedByQuota = true;
        interaction1 = await runWithTransientRetry(() =>
          ai.interactions.create({
            model: selectedModel,
            input: fullInput,
            system_instruction: systemInstruction,
            ...(coreRequestTools.length > 0 ? { tools: coreRequestTools } : {}),
            generation_config: generationConfig,
            store: false,
          })
        );
      }

      const pdfs: SanitizedPdfSpec[] = [];
      const tests: SanitizedTestSpec[] = [];
      const allSourcesMap = new Map<string, InteractionSource>();
      const turn1Extracted = extractInteractionTextAndSources(interaction1);
      for (const s of turn1Extracted.sources) {
        allSourcesMap.set(s.url, s);
      }

      const functionCalls = (interaction1.steps ?? []).filter(
        (step): step is Extract<typeof step, { type: 'function_call' }> =>
          step.type === 'function_call'
      );

      let finalReplyRaw = turn1Extracted.text;
      let hadInvalidToolCall = false;

      if (functionCalls.length > 0) {
        const resultSteps = functionCalls.map((call, idx) => {
          if (call.name === 'generate_pdf') {
            const pdf = sanitizePdfArgs(call.arguments, idx);
            if (pdf) {
              pdfs.push(pdf);
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({
                  status: 'created',
                  title: pdf.title,
                  sectionCount: pdf.sections.length,
                }),
              };
            }
            hadInvalidToolCall = true;
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({ status: 'error', error: 'Invalid PDF fields; provide a title and non-empty sections.' }),
            };
          }

          if (call.name === 'create_test') {
            const testSpec = sanitizeTestArgs(call.arguments, idx);
            if (testSpec) {
              tests.push(testSpec);
              return {
                type: 'function_result' as const,
                call_id: call.id,
                name: call.name,
                result: JSON.stringify({
                  status: 'created',
                  title: testSpec.title,
                  questionCount: testSpec.questions.length,
                }),
              };
            }
            hadInvalidToolCall = true;
            return {
              type: 'function_result' as const,
              call_id: call.id,
              name: call.name,
              result: JSON.stringify({
                status: 'error',
                error: 'Could not create test; ensure each question has a prompt, 4 distinct options, and a valid correctIndex (0-3).',
              }),
            };
          }

          hadInvalidToolCall = true;
          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ status: 'error', error: `Unsupported tool: ${call.name}` }),
          };
        });

        // Skip the extra Turn 2 round-trip whenever PDF/test creation succeeded cleanly.
        if (!hadInvalidToolCall && (pdfs.length > 0 || tests.length > 0)) {
          const summaryText = buildToolSummaryText(pdfs, tests);
          finalReplyRaw = finalReplyRaw ? `${finalReplyRaw}\n\n${summaryText}` : summaryText;
        } else {
          // Turn 2 stateless continuation only when a tool call needed correction or returned no artifact.
          const interaction2 = await runWithTransientRetry(() =>
            ai.interactions.create({
              model: selectedModel,
              input: [
                { type: 'user_input' as const, content: [{ type: 'text' as const, text: fullInput }] },
                ...(interaction1.steps ?? []),
                ...resultSteps,
              ],
              system_instruction: systemInstruction,
              ...(coreRequestTools.length > 0 ? { tools: coreRequestTools } : {}),
              generation_config: { thinking_level: 'minimal' },
              store: false,
            })
          );

          const turn2Extracted = extractInteractionTextAndSources(interaction2);
          for (const s of turn2Extracted.sources) {
            allSourcesMap.set(s.url, s);
          }
          if (turn2Extracted.text) {
            finalReplyRaw = turn2Extracted.text;
          } else if (pdfs.length > 0 || tests.length > 0) {
            finalReplyRaw = buildToolSummaryText(pdfs, tests);
          }
        }
      }

      const sources = Array.from(allSourcesMap.values()).slice(0, 8);
      let cleanReply = toPlainEnglish(
        finalReplyRaw || 'I could not generate an answer for that question. Please try rephrasing it.'
      );
      if (googleSearchBlockedByQuota && sources.length === 0) {
        cleanReply +=
          '\n\nNote: Live Google Search requires a billing-enabled Gemini API key quota on your account. You can still paste any specific webpage URL for me to read, ask detailed questions, generate PDFs, and create interactive tests anytime.';
      }

      const capabilitiesUsed: string[] = [];
      if (sources.length > 0) capabilitiesUsed.push('Web');
      if (pdfs.length > 0) capabilitiesUsed.push('PDF');
      if (tests.length > 0) capabilitiesUsed.push('Test');

      res.json({
        reply: cleanReply || 'I could not generate an answer for that question. Please try rephrasing it.',
        model:
          capabilitiesUsed.length > 0
            ? `Gemini Flash Lite · ${capabilitiesUsed.join(' + ')}`
            : 'Gemini Flash Lite',
        sources,
        pdfs,
        tests,
      });
    } catch (err: unknown) {
      const { status, message } = getApiErrorDetails(err);
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/report', async (req, res) => {
    try {
      const { timelineLabel, summaryStats } = req.body ?? {};
      if (!summaryStats) {
        res.status(400).json({ error: 'summaryStats payload is required.' });
        return;
      }

      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
          offlineFallbackRecommended: true,
        });
        return;
      }

      const interaction = await runWithTransientRetry(() =>
        ai.interactions.create({
          model: 'gemini-3.5-flash-lite',
          generation_config: { thinking_level: 'low' },
          system_instruction:
          'You are a friendly, supportive Class 9 NSTSE study coach helping Paras review his progress. Write in simple, natural everyday English with zero Markdown symbols (#, **, backticks), zero LaTeX ($...$, \\frac), and no robotic jargon.',
        input: `Review this Class 9 NSTSE student's practice history over the "${timelineLabel || '1 Month'}" period in normal, clear English and return JSON with:
- executiveSummary (2-3 plain-English sentences)
- weakPointsAnalysis (array of { topic, diagnosis, actionPlan })
- strongPointsAnalysis (array of { topic, edge, nextChallenge })
- behavioralInsights (plain-English notes on pause/stop reasons, question speed, and consistency)
- sevenDaySprintPlan (array of 3-5 clear daily study goals with minimum 25 questions per quiz/mock)

Practice Stats:
${JSON.stringify(summaryStats)}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              executiveSummary: { type: 'string' },
              weakPointsAnalysis: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    diagnosis: { type: 'string' },
                    actionPlan: { type: 'string' },
                  },
                  required: ['topic', 'diagnosis', 'actionPlan'],
                },
              },
              strongPointsAnalysis: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    topic: { type: 'string' },
                    edge: { type: 'string' },
                    nextChallenge: { type: 'string' },
                  },
                  required: ['topic', 'edge', 'nextChallenge'],
                },
              },
              behavioralInsights: { type: 'string' },
              sevenDaySprintPlan: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: [
              'executiveSummary',
              'weakPointsAnalysis',
              'strongPointsAnalysis',
              'behavioralInsights',
              'sevenDaySprintPlan',
            ],
          },
        },
        }),
      );

      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      const cleanReport = {
        executiveSummary: toPlainEnglish(String(parsed.executiveSummary ?? '')),
        weakPointsAnalysis: Array.isArray(parsed.weakPointsAnalysis)
          ? parsed.weakPointsAnalysis.map((w: { topic?: string; diagnosis?: string; actionPlan?: string }) => ({
              topic: toPlainEnglish(String(w.topic ?? '')),
              diagnosis: toPlainEnglish(String(w.diagnosis ?? '')),
              actionPlan: toPlainEnglish(String(w.actionPlan ?? '')),
            }))
          : [],
        strongPointsAnalysis: Array.isArray(parsed.strongPointsAnalysis)
          ? parsed.strongPointsAnalysis.map((s: { topic?: string; edge?: string; nextChallenge?: string }) => ({
              topic: toPlainEnglish(String(s.topic ?? '')),
              edge: toPlainEnglish(String(s.edge ?? '')),
              nextChallenge: toPlainEnglish(String(s.nextChallenge ?? '')),
            }))
          : [],
        behavioralInsights: toPlainEnglish(String(parsed.behavioralInsights ?? '')),
        sevenDaySprintPlan: Array.isArray(parsed.sevenDaySprintPlan)
          ? parsed.sevenDaySprintPlan.map((step: unknown) => toPlainEnglish(String(step ?? '')))
          : [],
      };
      res.json({ report: cleanReport, model: 'Gemini Flash Lite' });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'AI report request failed.';
      res.status(500).json({ error: message, offlineFallbackRecommended: true });
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {},
      },
      appType: 'spa',
    });

    if (disableHmr) {
      app.get('/@vite/client', async (_req, res, next) => {
        try {
          const result = await vite.transformRequest('/@vite/client');
          if (!result) {
            next();
            return;
          }
          const patched = result.code.replace(
            /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
            'let wsTransport = { async connect() {}, disconnect() {}, send() {} };'
          );
          res.type('application/javascript').send(patched);
        } catch (err) {
          next(err);
        }
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('/{*path}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`NSTSE Class 9 Prep server running on http://localhost:${PORT}`);
  });
}

startServer();
