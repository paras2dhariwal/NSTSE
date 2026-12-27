// server.ts
import "dotenv/config";
import express from "express";
import http from "http";
import path from "path";
import { fileURLToPath } from "url";
import { GoogleGenAI } from "@google/genai";

// src/utils/plainEnglish.ts
var SUPERSCRIPTS = {
  "0": "\u2070",
  "1": "\xB9",
  "2": "\xB2",
  "3": "\xB3",
  "4": "\u2074",
  "5": "\u2075",
  "6": "\u2076",
  "7": "\u2077",
  "8": "\u2078",
  "9": "\u2079",
  "+": "\u207A",
  "-": "\u207B"
};
var SUBSCRIPTS = {
  "0": "\u2080",
  "1": "\u2081",
  "2": "\u2082",
  "3": "\u2083",
  "4": "\u2084",
  "5": "\u2085",
  "6": "\u2086",
  "7": "\u2087",
  "8": "\u2088",
  "9": "\u2089"
};
function toSuperscript(value) {
  if (/^[0-9+-]+$/.test(value)) {
    return value.split("").map((ch) => SUPERSCRIPTS[ch] ?? ch).join("");
  }
  return `^(${value})`;
}
function toSubscript(value) {
  if (/^[0-9]+$/.test(value)) {
    return value.split("").map((ch) => SUBSCRIPTS[ch] ?? ch).join("");
  }
  return value;
}
function cleanMathExpression(expr) {
  let out = expr.trim();
  for (let i = 0; i < 3; i++) {
    out = out.replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\{([^{}]*)\}/g, "$1");
  }
  for (let i = 0; i < 4; i++) {
    out = out.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_m, num, den) => {
      const n = num.trim();
      const d = den.trim();
      const simpleN = /^[a-zA-Z0-9.]+$/.test(n);
      const simpleD = /^[a-zA-Z0-9.]+$/.test(d);
      if (simpleN && simpleD) return `${n}/${d}`;
      return `${n} / ${d}`;
    });
  }
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, (_m, inner) => {
    const trimmed = inner.trim();
    return /^[a-zA-Z0-9]+$/.test(trimmed) ? `\u221A${trimmed}` : `\u221A(${trimmed})`;
  });
  out = out.replace(/\\times/g, "\xD7").replace(/\\div/g, "\xF7").replace(/\\cdot/g, "\xB7").replace(/\\pm/g, "\xB1").replace(/\\leq?/g, "\u2264").replace(/\\geq?/g, "\u2265").replace(/\\neq?/g, "\u2260").replace(/\\approx/g, "\u2248").replace(/\\infty/g, "\u221E").replace(/\\pi/g, "\u03C0").replace(/\\theta/g, "\u03B8").replace(/\\alpha/g, "\u03B1").replace(/\\beta/g, "\u03B2").replace(/\\gamma/g, "\u03B3").replace(/\\Delta/g, "\u0394").replace(/\\delta/g, "\u03B4").replace(/\\rightarrow|\\to/g, "\u2192").replace(/\\left\s*([(\[{|])/g, "$1").replace(/\\right\s*([)\]}|])/g, "$1").replace(/\\%/g, "%");
  out = out.replace(/\^\{([^{}]+)\}/g, (_m, sup) => toSuperscript(sup.trim()));
  out = out.replace(/\^([0-9])/g, (_m, digit) => SUPERSCRIPTS[digit] ?? `^${digit}`);
  out = out.replace(/_\{([^{}]+)\}/g, (_m, sub) => toSubscript(sub.trim()));
  out = out.replace(/_([0-9])/g, (_m, digit) => SUBSCRIPTS[digit] ?? `_${digit}`);
  out = out.replace(/\\([a-zA-Z]+)/g, "$1").replace(/[{}]/g, "");
  return out.replace(/\s{2,}/g, " ").trim();
}
function toPlainEnglish(raw) {
  if (!raw) return "";
  let text = raw.replace(/\r\n/g, "\n");
  text = text.replace(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g, "$1");
  text = text.replace(/\$\$([\s\S]*?)\$\$/g, (_m, expr) => cleanMathExpression(expr));
  text = text.replace(/\\\[([\s\S]*?)\\\]/g, (_m, expr) => cleanMathExpression(expr));
  text = text.replace(/\$([^$\n]+?)\$/g, (match, expr) => {
    if (/^\d+(?:[.,]\d+)?$/.test(expr.trim())) return match;
    return cleanMathExpression(expr);
  });
  text = text.replace(/\\\(([\s\S]*?)\\\)/g, (_m, expr) => cleanMathExpression(expr));
  if (/\\(?:frac|text|times|sqrt)/.test(text)) {
    text = text.replace(
      /\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g,
      (_m, n, d) => cleanMathExpression(`\\frac{${n}}{${d}}`)
    );
    text = text.replace(/\\(?:text|mathrm)\{([^{}]*)\}/g, "$1");
    text = text.replace(/\\times/g, "\xD7").replace(/\\div/g, "\xF7").replace(/\\pm/g, "\xB1");
  }
  text = text.replace(/^\s*[-*_]{3,}\s*$/gm, "");
  text = text.replace(/^\s*#{1,6}\s+/gm, "");
  text = text.replace(/^(\s*)[*-]\s+/gm, "$1\u2022 ");
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "$1").replace(/__([^_\n]+)__/g, "$1").replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s.,;:!?)]|$)/gm, "$1$2").replace(/(^|[\s(])_([^_\n]+)_(?=[\s.,;:!?)]|$)/gm, "$1$2").replace(/`([^`\n]+)`/g, "$1");
  text = text.split("\n").map((line) => line.replace(/[ \t]+$/g, "")).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return text;
}

// server.ts
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var isProduction = process.env.NODE_ENV === "production";
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
async function startServer() {
  const app = express();
  app.use(express.json({ limit: "2mb" }));
  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      aiConfigured: Boolean(getAiClient())
    });
  });
  app.post("/api/ai/tutor", async (req, res) => {
    try {
      const { prompt, context, history, persona } = req.body ?? {};
      if (!prompt || typeof prompt !== "string") {
        res.status(400).json({ error: "Prompt is required." });
        return;
      }
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured on the server.",
          offlineFallbackRecommended: true
        });
        return;
      }
      const systemInstruction = `You are a friendly, clear Class 9 NSTSE study mentor (${persona || "Gemini 4 Hydrogen"}) helping Paras prepare for the exam.
Write in normal, everyday, easy-to-understand English\u2014like a helpful school teacher explaining things clearly in person.
Follow these formatting and tone rules strictly:
1. Plain readable text only: NEVER use Markdown symbols (#, ##, ###, **, *, backticks, or --- divider lines) and NEVER use LaTeX or dollar signs ($...$, \\frac, \\text).
2. Write math and science formulas in plain readable text with normal symbols (examples: s = ut + (1/2)at\xB2, v\xB2 - u\xB2 = 2as, n = given mass / molar mass, x\xB3 + y\xB3 + z\xB3 - 3xyz, 6.022 \xD7 10\xB2\xB3).
3. Avoid robotic words like "telemetry", "baseline diagnostic session", or "high-yield concept review". Say things simply (for example, "You haven't taken any practice tests yet" instead of "Based on your current telemetry, you have not logged any practice sessions").
4. Keep paragraphs short and use simple numbered steps (1., 2., 3.) or plain dashes (-) when listing points.
5. Remember that every quiz or mock in Paras's app has at least 25 questions\u2014never suggest fewer than 25 questions.
6. When giving feedback on performance, weave in the real numbers from Paras's practice history naturally.`;
      const historyText = Array.isArray(history) ? history.slice(-6).map((m) => `${m.role === "user" ? "Student" : "Tutor"}: ${m.text ?? ""}`).join("\n") : "";
      const fullInput = [
        context ? `Student Progress Summary:
${JSON.stringify(context)}` : "",
        historyText ? `Recent Conversation:
${historyText}` : "",
        `Current Question / Request:
${prompt}`
      ].filter(Boolean).join("\n\n");
      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: fullInput,
        system_instruction: systemInstruction,
        store: false
      });
      const cleanReply = toPlainEnglish(interaction.output_text ?? "No response generated.");
      res.json({
        reply: cleanReply || "No response generated.",
        model: "Gemini 4 Hydrogen"
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "AI tutor request failed.";
      res.status(500).json({ error: message, offlineFallbackRecommended: true });
    }
  });
  app.post("/api/ai/report", async (req, res) => {
    try {
      const { timelineLabel, summaryStats } = req.body ?? {};
      if (!summaryStats) {
        res.status(400).json({ error: "summaryStats payload is required." });
        return;
      }
      const ai = getAiClient();
      if (!ai) {
        res.status(503).json({
          error: "GEMINI_API_KEY is not configured on the server.",
          offlineFallbackRecommended: true
        });
        return;
      }
      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        system_instruction: "You are a friendly, supportive Class 9 NSTSE study coach helping Paras review his progress. Write in simple, natural everyday English with zero Markdown symbols (#, **, backticks), zero LaTeX ($...$, \\frac), and no robotic jargon.",
        input: `Review this Class 9 NSTSE student's practice history over the "${timelineLabel || "1 Month"}" period in normal, clear English and return JSON with:
- executiveSummary (2-3 plain-English sentences)
- weakPointsAnalysis (array of { topic, diagnosis, actionPlan })
- strongPointsAnalysis (array of { topic, edge, nextChallenge })
- behavioralInsights (plain-English notes on pause/stop reasons, question speed, and consistency)
- sevenDaySprintPlan (array of 3-5 clear daily study goals with minimum 25 questions per quiz/mock)

Practice Stats:
${JSON.stringify(summaryStats)}`,
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              executiveSummary: { type: "string" },
              weakPointsAnalysis: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    topic: { type: "string" },
                    diagnosis: { type: "string" },
                    actionPlan: { type: "string" }
                  },
                  required: ["topic", "diagnosis", "actionPlan"]
                }
              },
              strongPointsAnalysis: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    topic: { type: "string" },
                    edge: { type: "string" },
                    nextChallenge: { type: "string" }
                  },
                  required: ["topic", "edge", "nextChallenge"]
                }
              },
              behavioralInsights: { type: "string" },
              sevenDaySprintPlan: {
                type: "array",
                items: { type: "string" }
              }
            },
            required: [
              "executiveSummary",
              "weakPointsAnalysis",
              "strongPointsAnalysis",
              "behavioralInsights",
              "sevenDaySprintPlan"
            ]
          }
        }
      });
      const raw = interaction.output_text?.trim() || "{}";
      const parsed = JSON.parse(raw);
      const cleanReport = {
        executiveSummary: toPlainEnglish(String(parsed.executiveSummary ?? "")),
        weakPointsAnalysis: Array.isArray(parsed.weakPointsAnalysis) ? parsed.weakPointsAnalysis.map((w) => ({
          topic: toPlainEnglish(String(w.topic ?? "")),
          diagnosis: toPlainEnglish(String(w.diagnosis ?? "")),
          actionPlan: toPlainEnglish(String(w.actionPlan ?? ""))
        })) : [],
        strongPointsAnalysis: Array.isArray(parsed.strongPointsAnalysis) ? parsed.strongPointsAnalysis.map((s) => ({
          topic: toPlainEnglish(String(s.topic ?? "")),
          edge: toPlainEnglish(String(s.edge ?? "")),
          nextChallenge: toPlainEnglish(String(s.nextChallenge ?? ""))
        })) : [],
        behavioralInsights: toPlainEnglish(String(parsed.behavioralInsights ?? "")),
        sevenDaySprintPlan: Array.isArray(parsed.sevenDaySprintPlan) ? parsed.sevenDaySprintPlan.map((step) => toPlainEnglish(String(step ?? ""))) : []
      };
      res.json({ report: cleanReport, model: "Gemini 4 Hydrogen" });
    } catch (err) {
      const message = err instanceof Error ? err.message : "AI report request failed.";
      res.status(500).json({ error: message, offlineFallbackRecommended: true });
    }
  });
  const httpServer = http.createServer(app);
  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === "true";
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : { server: httpServer },
        ws: disableHmr ? false : { server: httpServer },
        watch: disableHmr ? null : {}
      },
      appType: "spa"
    });
    if (disableHmr) {
      app.get("/@vite/client", async (_req, res, next) => {
        try {
          const result = await vite.transformRequest("/@vite/client");
          if (!result) {
            next();
            return;
          }
          const patched = result.code.replace(
            /let wsTransport = createWebSocketModuleRunnerTransport\(\{[\s\S]*?\}\);/,
            "let wsTransport = { async connect() {}, disconnect() {}, send() {} };"
          );
          res.type("application/javascript").send(patched);
        } catch (err) {
          next(err);
        }
      });
    }
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("/{*path}", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`NSTSE Class 9 Prep server running on http://localhost:${PORT}`);
  });
}
startServer();
