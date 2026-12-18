import "server-only";
import { createOpenAI } from "@ai-sdk/openai";
import { generateText } from "ai";
import { loadGmailConfig } from "@/lib/gmail/config";
import { handleDraftReply, type DraftPrompt } from "@/lib/gmail/draft-reply-core";
import { refreshAccessToken } from "@/lib/gmail/google";
import { applyCookies, requestCookieJar } from "@/lib/gmail/oauth-flow";
import { localDemoOnly } from "@/lib/local-demo";
import { resolveRequestedModel } from "@/lib/models";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TIMEOUT_MS = 20_000;
const MAX_OUTPUT_TOKENS = 400;

export async function POST(request: Request): Promise<Response> {
  const denied = localDemoOnly(request);
  if (denied) return denied;

  const apiKey = process.env.THESYS_API_KEY;
  const generate = apiKey
    ? async ({ model, system, prompt }: DraftPrompt): Promise<string> => {
        const openai = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey });
        const result = await generateText({
          model: openai.chat(model),
          system,
          prompt,
          maxOutputTokens: MAX_OUTPUT_TOKENS,
          reasoning: "low",
          abortSignal: AbortSignal.any([request.signal, AbortSignal.timeout(TIMEOUT_MS)]),
        });
        return result.text;
      }
    : null;

  const jar = requestCookieJar(request);
  const res = await handleDraftReply(request, jar, {
    cfg: loadGmailConfig(),
    refresh: refreshAccessToken,
    generate,
    resolveModel: resolveRequestedModel,
  });
  return applyCookies(res, jar);
}
