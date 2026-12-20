import { localDemoOnly } from "@/lib/local-demo";
import { recommendationPhotos } from "@/lib/recommendation-photos";
import { NextRequest, NextResponse } from "next/server";

import {landmark,resolveArticle} from "@/lib/landmark";

async function fetchWikipediaImage(q:string){
  const result=await resolveArticle(q,"",false).catch(()=>null);
  return result?.photo ?? {imageUrl:null,pageUrl:null};
}

// Bound extra image searches per server process. The client calls this only
// after a missing or broken photo, never for every successfully loaded card.
let windowStart = 0;
let searches = 0;

export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 250);
  if (!q) {
    return NextResponse.json({ imageUrl: null, pageUrl: null }, { status: 400 });
  }

  const wiki = await fetchWikipediaImage(q);
  return NextResponse.json(wiki, {
    headers: { "Cache-Control": wiki.imageUrl ? "public, max-age=3600" : "no-store" },
  });
}

export async function POST(req: NextRequest) {
  const denied = localDemoOnly(req);
  if (denied) return denied;
  const q = req.nextUrl.searchParams.get("q")?.trim().slice(0, 250);
  if (!q) return NextResponse.json({ images: [] }, { status: 400 });
  const domain=req.nextUrl.searchParams.get("domain");
  const name=req.nextUrl.searchParams.get("name")?.trim()||"";
  const city=req.nextUrl.searchParams.get("city")?.trim()||"";
  if(name && (domain==="place" || domain==="trip")){
    const {photo}=await landmark(name,city);
    if(photo)return NextResponse.json({photos:[photo]});
  }
  if (Date.now() - windowStart >= 60_000) {
    windowStart = Date.now();
    searches = 0;
  }
  if (++searches <= 40) {
    try {
      const { openui } = await import("@/lib/openui");
      if(req.nextUrl.searchParams.get("domain")==="venue-details"){
        const clean=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,"");
        const name=clean(req.nextUrl.searchParams.get("name")||"");
        const city=clean(req.nextUrl.searchParams.get("city")||"");
        const signal=AbortSignal.any([req.signal,AbortSignal.timeout(12000)]);
        if(name.length<2)return NextResponse.json({});
        const [images,web]=await Promise.all([
          recommendationPhotos(openui.search,q+" food interior",signal,true).catch(()=>[]),
          openui.search.web({query:q+" reviews recommendations",numResults:8},{signal}).catch(()=>null)
        ]);
        const matches=(value:string)=>{
          const text=clean(value);
          return text.includes(name) && (city?text.includes(city):name.length>=6);
        };
        const feedback:{text:string;url:string}[]=[];
        const photos=new Map<string,{imageUrl:string;pageUrl:string}>();
        const pages=new Set<string>();
        for(const row of web?.results??[]){
          if(!URL.canParse(row.url)||!/^https?:\/\//.test(row.url) || !matches(row.title+" "+row.url+" "+(row.text||"")))continue;
          if(!clean(row.title+" "+row.url).includes(name))continue;
          pages.add(row.url);
          if(row.image?.startsWith("https://"))photos.set(row.image,{imageUrl:row.image,pageUrl:row.url});
          // Preserve publisher excerpts and attribution. Never assign an aggregate score to an individual review.
          const lines=(row.text||"").replace(/\s+/g," ").split(/(?<=[.!?])\s+/);
          for(const line of lines){
            if(line.length<40 || line.length>270 || /https?:|cookie|sign in|read more|claim this|write a review|[<>]/i.test(line))continue;
            if(!/\b(?:delicious|flavou?r|staff|service|atmosphere|ambien[ct]e|recommend|excellent|tasty|friendly|enjoyed|ordered|loved|must.try|specialty|signature|popular|beautiful|scenic)\b/i.test(line))continue;
            if(!feedback.some(r=>r.text===line))feedback.push({text:line,url:row.url});
            break;
          }
        }
        for(const photo of images){
          if(photo.pageUrl && URL.canParse(photo.pageUrl) && /^https?:\/\//.test(photo.pageUrl) &&
             (pages.has(photo.pageUrl)||matches(photo.pageUrl)))photos.set(photo.imageUrl,photo);
        }
        return NextResponse.json({feedback,photos:[...photos.values()]});
      }
      const candidates = await recommendationPhotos(openui.search, q,
        AbortSignal.any([req.signal, AbortSignal.timeout(12000)]));
      if(req.nextUrl.searchParams.get("domain")==="restaurant"){
        const key=(s:string)=>s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu,"");
        const name=key(req.nextUrl.searchParams.get("name")||"");
        const city=key(req.nextUrl.searchParams.get("city")||"");
        const photos=candidates.filter(p=>name && p.pageUrl && URL.canParse(p.pageUrl) &&
          /^https?:\/\//.test(p.pageUrl) && key(p.pageUrl).includes(name) && key(p.pageUrl).includes(city));
        return NextResponse.json({photos});
      }
      if(domain==="place" || domain==="trip"){
        return NextResponse.json({photos:candidates.filter(p=>p.pageUrl?.startsWith("https://"))});
      }
      if (candidates.length) {
        return NextResponse.json({ images: candidates.map(photo => photo.imageUrl) });
      }
    } catch {
      // A failed search must not break a recommendation card.
    }
  }
  if(domain==="place" || domain==="trip")return NextResponse.json({photos:[]});
  if (domain === "product") {
    return NextResponse.json({ images: [] });
  }
  return NextResponse.json(await fetchWikipediaImage(q));
}
