import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { translationsCache } from '../db/schema.ts';

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export async function translateWithBridge(params: {
  text: string;
  targetLocale: 'en' | 'bn' | 'es' | 'ar' | 'hi';
  sourceLocale?: string;
}): Promise<{ translatedText: string; detectedSourceLocale: string; cached: boolean }> {
  const trimmed = params.text.trim();
  if (!trimmed) {
    return {
      translatedText: '',
      detectedSourceLocale: params.sourceLocale ?? 'en',
      cached: true,
    };
  }

  const hash = crypto
    .createHash('sha256')
    .update(`${params.targetLocale}:${trimmed}`)
    .digest('hex');

  try {
    const existing = await db
      .select()
      .from(translationsCache)
      .where(and(eq(translationsCache.cacheKey, hash)))
      .limit(1);

    if (existing.length > 0) {
      return {
        translatedText: existing[0].translatedText,
        detectedSourceLocale: existing[0].sourceLocale,
        cached: true,
      };
    }
  } catch (err) {
    console.warn('Translation cache read skipped:', err);
  }

  const localeNames: Record<string, string> = {
    en: 'English',
    bn: 'Bengali (বাংলা)',
    es: 'Spanish',
    ar: 'Arabic',
    hi: 'Hindi',
  };

  const ai = getGeminiClient();
  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `Translate the following social/collaborative ecosystem text into ${localeNames[params.targetLocale] || params.targetLocale}. Preserve domain terminology, proper nouns, and tone accurately.\n\nText:\n${trimmed}`,
    config: {
      systemInstruction:
        'You are the SOMAJ Global Language Bridge translator. Return structured JSON with detectedSourceLocale (ISO 639-1 code like en, bn, es) and translatedText.',
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          detectedSourceLocale: { type: Type.STRING },
          translatedText: { type: Type.STRING },
        },
        required: ['detectedSourceLocale', 'translatedText'],
      },
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  const raw = (response.text ?? '{}').trim();
  const parsed = JSON.parse(raw) as {
    detectedSourceLocale?: string;
    translatedText?: string;
  };

  const detectedSourceLocale = parsed.detectedSourceLocale || params.sourceLocale || 'en';
  const translatedText = parsed.translatedText || trimmed;

  try {
    await db
      .insert(translationsCache)
      .values({
        cacheKey: hash,
        sourceLocale: detectedSourceLocale,
        targetLocale: params.targetLocale,
        sourceText: trimmed,
        translatedText,
      })
      .onConflictDoNothing();
  } catch (err) {
    console.warn('Translation cache write skipped:', err);
  }

  return { translatedText, detectedSourceLocale, cached: false };
}

export async function runPersonalSocialAI(params: {
  mode: 'structure_idea' | 'draft_post' | 'project_plan' | 'summarize';
  actorLabel: string;
  actorType: string;
  locale: 'en' | 'bn';
  prompt: string;
  contextData?: string;
}): Promise<string> {
  const ai = getGeminiClient();

  const modeInstructions: Record<string, string> = {
    structure_idea:
      'Convert the user thought into a clear SOMAJ Idea-to-Impact Canvas with: 1) Title, 2) Problem Statement, 3) Proposed Solution, 4) Target Measurable Impact, and 5) First 3 Roles/Skills Needed.',
    draft_post:
      'Draft an engaging, constructive, high-signal SOMAJ ecosystem post (no clickbait or fluff) tailored to the active identity.',
    project_plan:
      'Break the goal into 3 concrete Collaborative Project Milestones with clear deliverables and required skills.',
    summarize:
      'Provide a crisp, actionable executive summary highlighting decisions, open roles, and impact outcomes.',
  };

  const languageDirective =
    params.locale === 'bn'
      ? 'Respond primarily in natural, clear Bengali (বাংলা), keeping technical terms readable.'
      : 'Respond in crisp, clear English.';

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: `${modeInstructions[params.mode]}\n\nActive Identity: ${params.actorLabel} (${params.actorType})\n${
      params.contextData ? `Context:\n${params.contextData}\n` : ''
    }\nUser Input:\n${params.prompt}`,
    config: {
      systemInstruction: `You are SOMAJ Personal Social AI, a practical co-pilot inside the SOMAJ ("Ideas Into Impact") ecosystem. ${languageDirective} Be concise, concrete, and structured.`,
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
    },
  });

  return (response.text ?? 'Unable to generate response right now.').trim();
}
