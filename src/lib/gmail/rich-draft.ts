import { buildResultsEmail, type ExportItem, type ResultsEmail } from "./export-email.ts";

export type RichDraftEdit = { recipient?: string; subject?: string; intro?: string; count?: number };
export type RichDraft = {
  id: string;
  revision: number;
  chatId: string;
  account: string;
  sourceTurnIds: string[];
  title: string;
  items: ExportItem[];
  count?: number;
  recipient: string;
  subject: string;
  intro: string;
  content: ResultsEmail;
  status: "editing" | "sending" | "uncertain";
};

export function richDraftInScope(draft: RichDraft | null, chatId: string | null, account: string): draft is RichDraft {
  return Boolean(draft && chatId && account && draft.chatId === chatId && draft.account === account);
}

export function createRichDraft(
  draft: Pick<RichDraft, "id" | "chatId" | "account" | "sourceTurnIds" | "title" | "items" | "count">,
): RichDraft {
  const content = buildResultsEmail(draft.items.slice(0, draft.count), { title: draft.title });
  return { ...draft, revision: 0, recipient: draft.account, subject: content.subject, intro: "", content, status: "editing" };
}

export function editRichDraft(draft: RichDraft, edit: RichDraftEdit): RichDraft {
  if (draft.status !== "editing") return draft;
  const updated = { ...draft, ...edit, revision: draft.revision + 1 };
  const content = buildResultsEmail(updated.items.slice(0, updated.count), { title: updated.title, subject: updated.subject, intro: updated.intro });
  return { ...updated, content };
}

export function validRichRecipient(value: string): boolean {
  return value.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value.trim());
}

export function richDraftPreview(draft: RichDraft) {
  return {
    mode: "export" as const,
    from: draft.account,
    to: [draft.recipient.trim()],
    subject: draft.content.subject,
    body: draft.content.text,
    html: draft.content.html,
  };
}
