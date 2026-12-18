import "@openuidev/react-ui/styles/index.css";

import CloudChat from "@/components/cloud-chat";

export const dynamic = "force-dynamic";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ chat?: string | string[]; search?: string | string[] }>;
}) {
  const params = await searchParams;
  const rawChat = Array.isArray(params.chat) ? params.chat[0] : params.chat;
  const rawSearch = Array.isArray(params.search) ? params.search[0] : params.search;
  const initialChat = typeof rawChat === "string" && rawChat.trim() ? rawChat.trim() : undefined;
  const initialSearch = rawSearch === "1" || rawSearch === "true";

  return <CloudChat initialChat={initialChat} initialSearch={initialSearch} />;
}
