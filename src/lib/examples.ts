import type { InboxItem, ThreadTurn } from "./inbox-store";
import type { Place } from "./turn-results";

type Message = string | Pick<ThreadTurn, "content" | "places" | "localOnly" | "stocks">;
function example(id: string, subject: string, ...messages: Message[]): InboxItem {
  const timestamp = "Example";
  return {
    id, slug: id, channel: "telegram", sender: "OpenUI", handleOrEmail: "",
    subject, timestamp, status: "needs_reply",
    messages: messages.map((message, i) => ({
      id: id + "-" + i, timestamp, role: i % 2 ? "assistant" : "user",
      ...(typeof message === "string" ? { content: message } : message),
    })),
  };
}

function stop(name: string, address: string, category: string, description: string, lat: number, lng: number): Place {
  return {
    id: name, name, address, category, description, lat, lng, photos: [],
    source: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(name + ", " + address),
  };
}

export const examples = [
  example("practice-example", "Guitar Studio · Two ways to play D",
    "Show me the same note on different strings. Can I loop it at half speed?",
    { content: 'root = GuitarStudio("dea00001")', localOnly: true },
    "Why do they sound alike?",
    "In standard tuning, the open D string and the A string at fret five both play D3. Try switching between them. Listen for the difference in tone."),
  example("winter-example", "Winter trip · Goa or Kerala?",
    "Compare Goa and Kerala for a warm December family trip.",
    { content: "Pick Goa for beach days with short outings. For a slower trip on the water, try the Kerala backwaters.",
      places: [
        stop("Colva Beach", "South Goa", "Beach", "Watch the sunset after a walk on the sand.", 15.279, 73.913),
        stop("Alappuzha", "Kerala", "Backwaters", "Spend a morning exploring canals by boat.", 9.498, 76.338),
      ] },
    "Let's do Goa. Plan three days.",
    "Day 1 · Settle in at Colva and walk along the beach at sunset.\n\nDay 2 · Explore Old Goa in the morning and spend the afternoon in Fontainhas.\n\nDay 3 · Leave time for a swim at Benaulim and a long lunch before heading home."),
  example("person-example", "Sam Altman · Founder profile",
    "Who is Sam Altman and what did he do before OpenAI?",
    `root = Col([EntityDeepDiveCard("Sam Altman", "From location sharing to AI", "Founder profile", null, "Sam Altman co-founded Loopt, a mobile app that let friends share their locations. He went on to lead the startup accelerator Y Combinator before co-founding OpenAI.", [{label:"Early startup", value:"Loopt"}, {label:"Accelerator", value:"Y Combinator"}, {label:"AI research", value:"OpenAI"}])])`,
    "Where can I read his own writing?", "Start with his essay How to Be Successful at https://blog.samaltman.com/how-to-be-successful"),
  example("markets-example", "Apple, NVIDIA & Meta",
    "How are Apple, NVIDIA and Meta doing today?",
    `root = Col([Text("December 18 · Saved example, not live quotes"), Table(["Company", "Close (USD)", "Change"], [["Apple", "337.76", "+2.75%"], ["NVIDIA", "141.22", "+2.50%"], ["Meta", "712.46", "+1.23%"]])])`,
    "And Google and gold?", "In the same saved snapshot, Alphabet rose 0.92% to $282.49 and gold futures fell 1.52% to $3,677.90."),
  example("outing-example", "My Assistant · A day in Siliguri",
    "What arrived in my inbox?",
    `root = Col([Text("Example inbox", "lg"), Table(["From", "Subject"], [["Guitar Studio", "Your practice score"], ["My Assistant", "Goa trip ideas"], ["Calendar", "Practice reminder"]])])`,
    "My sister is upset with me. What should I do?",
    "Give her room to tell you what hurt. Apologize for your part and ask what would help. If she feels like meeting, suggest something easy to leave open-ended.",
    "Where could we spend December 24 together in Siliguri?",
    { content: "Start with a walk and choose one more stop together. Here are six options.",
      places: [
        stop("City Centre", "Uttorayon, Siliguri", "Walk", "Meet for coffee and a stroll.", 26.727, 88.395),
        stop("Coronation Bridge", "Sevoke, West Bengal", "Viewpoint", "Take a scenic drive along the Teesta.", 26.897, 88.474),
        stop("Salugara Monastery", "Salugara, Siliguri", "Monastery", "Spend a quiet morning by the stupa.", 26.762, 88.454),
        stop("Hong Kong Market", "Siliguri", "Market", "Pick out a small gift together.", 26.713, 88.43),
        stop("Savin Kingdom", "Dagapur, Siliguri", "Amusement park", "Try a few rides.", 26.75, 88.411),
        stop("Bengal Safari", "Salugara, Siliguri", "Wildlife", "Plan a forest safari.", 26.797, 88.456),
      ] },
    "Draft an invitation with these places, photos and an RSVP.",
    `root = Col([EmailComposerCard(["sister@example.com"], "A day together in Siliguri · December 24 (RSVP)", "Hey, I’m sorry I hurt you. I’d love to listen if you feel like talking. Would you like to meet for coffee at City Centre on December 24? We could visit Salugara Monastery or browse Hong Kong Market. If you feel like an adventure, there’s also Coronation Bridge, Savin Kingdom or Bengal Safari. No pressure. Let me know what feels right.", "When", "December 24", "Location", "Siliguri", "Review the date and recipient before sending.", "Warm")])`),
];
