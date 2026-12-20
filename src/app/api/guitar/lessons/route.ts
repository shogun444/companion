import { localDemoOnly } from "@/lib/local-demo";
import { z } from "zod";

const requestSchema = z.object({
  action: z.enum(["preview", "run"]),
  chord: z.string().regex(/^[A-G]#?(?: [A-G]#?){0,11}$/),
  provider: z.string().optional(),
  endpoint: z.string().optional(),
  price: z.unknown().optional(),
  query: z.string().optional(),
});
export async function POST(req: Request) {
  const fail = (error: string, status = 400) =>
    Response.json({ error }, { status });
  const denied = localDemoOnly(req);
  if (denied) return denied;
  const key = process.env.MONID_API_KEY;
  if (!key)
    return fail("Set MONID_API_KEY in .env.local and restart Companion.", 503);
  const parsed = requestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Invalid lesson request.");
  const r = parsed.data;
  const query =
    "fingerstyle guitar " + r.chord + " triad arpeggio rhythm practice lesson";
  async function call(path: string, body?: object) {
    const res = await fetch("https://api.monid.ai/v1/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw Error("Monid HTTP " + res.status);
    return res.json();
  }
  try {
    const { results } = await call("discover", {
      query: "general web search engine search by query return organic links",
      limit: 6,
    });
    for (const { provider, endpoint, description } of results) {
      if (
        !/search/i.test(description + " " + endpoint) ||
        /scrape|people|email|social|contact/i.test(endpoint)
      )
        continue;
      const { inputSchema, price } = await call("inspect", {
        provider,
        endpoint,
      });
      const field = ["query", "q", "search_query"].find(
        (k) => inputSchema?.properties?.[k]?.type === "string",
      );
      if (
        !field ||
        inputSchema.required?.some((k: string) => k !== field) ||
        price?.type !== "PER_CALL" ||
        price.currency !== "USD" ||
        typeof price.amount !== "number" ||
        !(price.amount >= 0 && price.amount <= 0.1)
      )
        continue;
      if (r.action === "preview")
        return Response.json({ query, provider, endpoint, price });
      if (
        r.query !== query ||
        r.provider !== provider ||
        r.endpoint !== endpoint ||
        JSON.stringify(r.price) !== JSON.stringify(price)
      )
        return fail("Search terms or quote changed. Preview again.", 409);
      let data = await call("run", {
        provider,
        endpoint,
        input: { [field]: query },
      });
      const runId = data.runId;
      for (let i = 0; runId && data.output == null && i < 10; i++) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        data = await call("runs/" + encodeURIComponent(runId));
      }
      if (data.output == null || data.providerResponse?.httpStatus >= 400)
        return fail(
          "No completed results. Check Monid run history before retrying.",
          502,
        );
      const links: { url: string; title: string }[] = [];
      function visit(v: unknown, depth = 0) {
        if (!v || typeof v !== "object" || depth > 7 || links.length >= 5)
          return;
        const obj = v as Record<string, unknown>,
          url = obj.url ?? obj.link;
        if (
          typeof url === "string" &&
          /^https:\/\//.test(url) &&
          !links.some((l) => l.url === url)
        )
          links.push({ url, title: String(obj.title || url).slice(0, 110) });
        Object.values(obj).forEach((child) => visit(child, depth + 1));
      }
      visit(data.output);
      return Response.json({ links });
    }
    return fail(
      "No compatible web search tool found within the $0.10 per-call limit.",
      404,
    );
  } catch {
    return fail(
      "Monid request failed. Check your key and run history before retrying.",
      502,
    );
  }
}
