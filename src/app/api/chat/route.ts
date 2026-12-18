import librarySpec from "@/generated/spec.json";
import {
  smartInboxAdditionalRules,
  smartInboxExamples,
} from "@/lib/prompt-options";
import { createOpenAI } from "@ai-sdk/openai";
import { generateSystemPrompt } from "@openuidev/lang-core";
import {
  convertToModelMessages,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  toUIMessageStream,
  type UIMessage,
} from "ai";

import { storeTurn } from "@/lib/history";
import { localDemoOnly } from "@/lib/local-demo";
import { resolveRequestedModel } from "@/lib/models";
import { openui, ownsThread } from "@/lib/openui";
import { createAppTools } from "@/lib/tools";

// Merge generated spec promptOptions with Smart Inbox rules/examples so prompt updates take effect immediately.
const { promptOptions: specPromptOptions, ...library } = librarySpec;
const promptOptions = {
  ...specPromptOptions,
  additionalRules: Array.from(
    new Set([
      ...(specPromptOptions?.additionalRules ?? []),
      ...smartInboxAdditionalRules,
    ]),
  ),
  examples: Array.from(
    new Set([
      ...smartInboxExamples,
      ...(specPromptOptions?.examples ?? []),
    ]),
  ),
};

export const runtime = "nodejs";

export async function POST(req: Request) {
  const denied = localDemoOnly(req);
  if (denied) return denied;
  const apiKey = process.env.THESYS_API_KEY;
  if (!apiKey) {
    return Response.json({ error: { message: "Set THESYS_API_KEY in the local server environment." } }, { status: 503 });
  }
  const openai = createOpenAI({ baseURL: "https://api.thesys.dev/v1", apiKey });
  const {
    messages,
    threadId,
    model: requestedModel,
  } = (await req.json()) as {
    messages?: UIMessage[];
    threadId?: string;
    model?: unknown;
  };

  if (!Array.isArray(messages) || messages.length === 0) {
    return badRequest("messages must be a non-empty UIMessage[]");
  }

  if (typeof threadId !== "string" || !threadId.trim()) {
    return badRequest("threadId is required");
  }

  if (!(await ownsThread(threadId, req.signal))) {
    return Response.json({ error: { message: "Thread not found" } }, { status: 404 });
  }

  const model = resolveRequestedModel(requestedModel);
  if (!model) {
    return badRequest("model is not available in this agent");
  }

  const modelMessages = await convertToModelMessages(messages);
  const question = modelMessages.at(-1);
  if (question?.role !== "user") {
    return badRequest("messages must end with a user message");
  }

  const result = streamText({
    model: openai.chat(model),
    // The date lets the model default GitHub components to the current year.
    system: `${generateSystemPrompt({ cloud: true, library, promptOptions })}\n\nCurrent date (UTC): ${new Date().toISOString().slice(0, 10)}`,
    messages: modelMessages,
    tools: createAppTools(openui),
    stopWhen: stepCountIs(5),
    reasoning: "low",
    abortSignal: req.signal,
    // Save the completed turn so OpenUI Cloud storage can reload the thread.
    // Only the new user message and this turn's replies; never the replayed history.
    onEnd: async ({ responseMessages }) => {
      try {
        await storeTurn(threadId, [question, ...responseMessages]);
      } catch (error) {
        console.error("Failed to save the turn to OpenUI Cloud:", error);
      }
    },
  });

  return createUIMessageStreamResponse({
    stream: toUIMessageStream({ stream: result.stream }),
  });
}

function badRequest(message: string): Response {
  return Response.json({ error: { message } }, { status: 400 });
}
