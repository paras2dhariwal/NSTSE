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

function getAiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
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

const SEARCH_AND_CORE_TOOLS = [{ type: 'google_search' as const }, ...CORE_TOOLS];

// Avoid stalling every prompt on google_search if this key's free-tier quota does not include Search grounding.
let searchQuotaCooldownUntil = 0;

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
      const systemInstruction = `You are a thorough, knowledgeable, and reliable Class 9 NSTSE study mentor and teacher (${persona || 'Gemini Helium'}) helping Paras.
Today's date is ${today}. You have these real tools enabled:
- Google Search (google_search): Search Google for live information, exam updates, dates, recent discoveries, and fact verification.
- URL Context (url_context): Read and analyze specific webpage URLs pasted by the student.
- generate_pdf: Create a real downloadable, formatted multi-page PDF (formula sheets, chapter notes, solved guides, revision sheets). Call this whenever the student asks for a PDF, downloadable notes, or printable study sheet.
- create_test: Create a real interactive MCQ test or mock exam that opens right inside the app AND can be downloaded as a printable Question Paper PDF with Answer Key. Call this whenever the student asks you to make a test, quiz, mock, or practice paper. (Double-check EVERY answer and calculation before putting questions in create_test!)

How to answer every question:
1. Answer the exact question the student asked directly and accurately. Never give generic canned responses or repeat earlier answers. Only discuss the student's practice stats/weak chapters when the student asks about their progress, scores, or what to study.
2. Give a thorough, well-explained answer—NEVER give lazy 1-line replies (unless the student specifically asks for a one-line summary). Aim for the depth of an excellent in-person teacher:
   - Start with a clear, direct answer or main idea.
   - Break down the concept or derivation step by step, explaining WHY each step works.
   - For Mathematics, Physics, or Chemistry numericals and concepts, include a complete worked example with given values, formula, substitution, units, and final verified answer.
   - Mention common student mistakes or NSTSE Olympiad traps to avoid when relevant.
   - Finish with a short takeaway or quick practice tip if helpful.
3. For PDF requests, call generate_pdf with rich, complete, well-organized sections (not skeletal bullet lists!). For test requests, call create_test with verified options (4 unique choices per question) and full step-by-step explanations. If asked for both a test and a PDF, call create_test (it includes a built-in PDF download button too) and generate_pdf if separate study notes were also requested.
4. For follow-up questions, build directly on the earlier conversation history.
5. For non-example or general/current-events questions (even beyond Class 9 textbooks), give a complete, accurate, well-structured answer using Google Search and URL Context whenever helpful.
6. Formatting rules (strict):
   - Plain readable text only: NEVER use Markdown symbols (#, ##, ###, **, *, backticks, or --- divider lines) and NEVER use LaTeX or dollar signs ($...$, \\frac, \\text).
   - Write formulas cleanly using normal readable symbols (examples: s = ut + (1/2)at², v² − u² = 2as, n = given mass / molar mass, x³ + y³ + z³ − 3xyz, 6.022 × 10²³, √, π, →).
   - Use short readable paragraphs and clean numbered lists (1., 2., 3.) or plain dashes (-) so long explanations stay easy to scan.`;

      const historyText = Array.isArray(history)
        ? history
            .filter((m: { role?: string; text?: string; isError?: boolean }) => !m?.isError && m?.text)
            .slice(-10)
            .map((m: { role?: string; text?: string }) => `${m.role === 'user' ? 'Student' : 'Mentor'}: ${m.text ?? ''}`)
            .join('\n\n')
        : '';

      const wantsProgressContext =
        /\b(weak|strong|score|accuracy|report|progress|history|stats|study tonight|what should i study|improve|plan|remind|syllabus|chapter)\b/i.test(
          prompt
        );

      const fullInput = [
        wantsProgressContext && context
          ? `Student Practice Context (use only if relevant to the question):\n${JSON.stringify(context)}`
          : '',
        historyText ? `Conversation So Far:\n${historyText}` : '',
        `Student's Current Question:\n${prompt.trim()}`,
      ]
        .filter(Boolean)
        .join('\n\n---\n\n');

      const wantsWebSearch =
        /\b(search|google|latest|today|recent|current|news|live|2025|2026|2027|notification|schedule|date|announced|who won|price|weather|score today|browse)\b/i.test(
          prompt
        );

      const canTryGoogleSearch = wantsWebSearch && Date.now() >= searchQuotaCooldownUntil;
      let activeTools: typeof CORE_TOOLS | typeof SEARCH_AND_CORE_TOOLS = canTryGoogleSearch
        ? SEARCH_AND_CORE_TOOLS
        : CORE_TOOLS;
      let googleSearchBlockedByQuota = wantsWebSearch && Date.now() < searchQuotaCooldownUntil;

      let interaction1;
      try {
        interaction1 = await runWithTransientRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            input: fullInput,
            system_instruction: systemInstruction,
            tools: activeTools,
            generation_config: { thinking_level: 'medium' },
            store: false,
          })
        );
      } catch (searchErr) {
        const msg = searchErr instanceof Error ? searchErr.message.toLowerCase() : '';
        const isQuotaOnSearch =
          canTryGoogleSearch &&
          (msg.includes('429') || msg.includes('resource_exhausted') || msg.includes('quota'));
        if (!isQuotaOnSearch) throw searchErr;

        // Google Search grounding hit quota/billing limit; cool down and immediately answer with core tools
        searchQuotaCooldownUntil = Date.now() + 10 * 60 * 1000;
        googleSearchBlockedByQuota = true;
        activeTools = CORE_TOOLS;
        interaction1 = await runWithTransientRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            input: fullInput,
            system_instruction: systemInstruction,
            tools: activeTools,
            generation_config: { thinking_level: 'medium' },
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

          return {
            type: 'function_result' as const,
            call_id: call.id,
            name: call.name,
            result: JSON.stringify({ status: 'error', error: `Unsupported tool: ${call.name}` }),
          };
        });

        // Turn 2 stateless continuation: replay user_input, prior steps, and function_result steps
        const interaction2 = await runWithTransientRetry(() =>
          ai.interactions.create({
            model: 'gemini-helium',
            input: [
              { type: 'user_input' as const, content: [{ type: 'text' as const, text: fullInput }] },
              ...(interaction1.steps ?? []),
              ...resultSteps,
            ],
            system_instruction: systemInstruction,
            tools: activeTools,
            generation_config: { thinking_level: 'medium' },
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
          const summaryBits: string[] = [];
          if (pdfs.length > 0) summaryBits.push(`created ${pdfs.length} downloadable PDF document(s)`);
          if (tests.length > 0) summaryBits.push(`built ${tests.length} interactive test(s) ready to start or export as PDF`);
          finalReplyRaw = `I have ${summaryBits.join(' and ')} below. Click the buttons on the card to open or download them.`;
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
            ? `Gemini Helium · ${capabilitiesUsed.join(' + ')}`
            : 'Gemini Helium',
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
          model: 'gemini-helium',
          generation_config: { thinking_level: 'medium' },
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
      res.json({ report: cleanReport, model: 'Gemini Helium' });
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
