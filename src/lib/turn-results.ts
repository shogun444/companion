import { z } from "zod";
import type { StockBatchResponse } from "./stocks/types.ts";

const link = z.url({ protocol: /^https?$/ });
const range = z.enum(["1d","5d","1mo","6mo","1y","5y"]);
const base = z.object({ symbol:z.string(), requestedSymbol:z.string() });
const batch = z.object({
  range, asOf:z.string(), source:z.string(),
  items:z.array(z.discriminatedUnion("ok",[
    base.extend({ok:z.literal(false),error:z.string()}),
    base.extend({
      ok:z.literal(true), companyName:z.string(), exchange:z.string(), currency:z.string(),
      logoUrl:link.nullable(), currentPrice:z.number(), previousClose:z.number().nullable(),
      baselinePrice:z.number(), baselineKind:z.enum(["previous_close","range_start"]),
      change:z.number(),changePercent:z.number(),marketStatus:z.enum(["live","pre","after_hours","closed","delayed","unknown"]),
      asOf:z.string(), timezone:z.string(), range, interval:z.string(),
      history:z.array(z.object({timestamp:z.number(),price:z.number()})).max(200).catch([]),
      source:z.string(),sourceUrl:link,
    })
  ])).min(1).max(12)
});

export const placeInput = z.object({
  name:z.string().trim().min(1), address:z.string(), category:z.string(), description:z.string(),
  source:link, rating:z.number().positive().max(5).optional(), reviews:z.string().optional(),
  hours:z.string().optional(), price:z.string().optional(), website:link.optional(),
  phone:z.string().regex(/^\+?[\d ()-]{6,24}$/).optional(), menu:link.optional(), reservation:link.optional(),
  highlight:z.string().optional(), dishes:z.string().optional(),
  feedback:z.array(z.object({
    text:z.string().trim().min(1),url:link,rating:z.number().positive().max(5).optional()
  })).optional().describe("Distinct verbatim review excerpts with their exact source URL and individual rating only when published"),
  highlights:z.array(z.string()).optional(),
});
const place = placeInput.extend({
  id:z.string(), city:z.string().optional(), lat:z.number().min(-90).max(90).optional(),lng:z.number().min(-180).max(180).optional(),
  photos:z.array(z.object({imageUrl:link,pageUrl:link})).max(6),
});
export type Place = z.infer<typeof place>;
export type Step = {id:string; label:string; query:string; done:boolean; failed:boolean; count?:number; sources:{title:string;url:string}[]};
export type Results = {stocks?:StockBatchResponse[]; places?:Place[]; activity?:{steps:Step[]; elapsed:number}};
type Message = {role:string; content?:unknown; toolCallId?:string; error?:unknown; toolCalls?:readonly {id:string;function:{name:string; arguments:string}}[]};
function json(value:unknown) {
  try {return typeof value==="string" ? JSON.parse(value) : value;} catch {return undefined;}
}
const labels:Record<string,string> = {
  get_stock_data:"Retrieving market prices and history", search_reviews:"Searching reviews",
  universal_lookup:"Searching the web",web_search:"Searching the web", image_search:"Finding images",
  search_entity_images:"Finding photos",lookup_booking_options:"Checking booking options",
  present_places:"Finding locations and photos", get_weather:"Checking weather"
};

export function collectResults(messages:readonly Message[], request:string) {
  const tail=messages.slice(messages.findLastIndex(m=>m.role==="user")+1);
  const outputs=new Map(tail.filter(m=>m.role==="tool").map(m=>[m.toolCallId,m]));
  const steps:Step[]=[];
  const stocks:StockBatchResponse[]=[];
  let places:Place[]|undefined;
  for(const call of tail.flatMap(m=>m.toolCalls??[])){
    const {name}=call.function;
    const args=json(call.function.arguments);
    const result=outputs.get(call.id);
    const data=json(result?.content);
    const query=args?.query??args?.city??(Array.isArray(args?.symbols)?args.symbols.join(", "):Array.isArray(args?.queries)?args.queries.join(", "):"");
    const rows=[data?.results,data?.quotes,data?.places,data?.images,data?.sources].find(Array.isArray);
    const sources=new Map<string,string>();
    for(const row of [...(rows??[]),...(Array.isArray(data?.sources)?data.sources:[])]){
      const url=link.safeParse(row?.url??row?.pageUrl??row?.source);
      if(url.success) sources.set(url.data,String(row.title??row.name??new URL(url.data).hostname));
    }
    if(name==="get_stock_data" && !/\b(table|csv|spreadsheet|tabular)\b/i.test(request)){
      const parsed=batch.safeParse(data?.snapshot);
      if(parsed.success){
        const fresh=parsed.data.items.filter((item,index,list)=>list.findIndex(x=>x.symbol===item.symbol)===index && !stocks.some(b=>b.range===parsed.data.range && b.items.some(i=>i.symbol===item.symbol)));
        if(fresh.length) stocks.push({...parsed.data,items:fresh});
        for(const i of fresh) if(i.ok) sources.set(i.sourceUrl,i.companyName);
      }
    }
    if(name==="present_places"){
      if(Array.isArray(data?.snapshot)){
        const byId=new Map((places??[]).map(p=>[p.id,p]));
        for(const raw of data.snapshot){
          const parsed=place.safeParse(raw);
          if(!parsed.success)continue;
          const item=parsed.data;
          const prior=byId.get(item.id);
          byId.set(item.id,{...prior,...item,lat:item.lat??prior?.lat,lng:item.lng??prior?.lng,
            photos:item.photos.length?item.photos:prior?.photos??[]});
        }
        if(byId.size)places=[...byId.values()];
      }
    }
    steps.push({id:call.id,label:labels[name]??"Using "+name.replaceAll("_"," "),query:typeof query==="string"?query.slice(0,180):"",
      done:!!result,failed:!!result?.error,count:rows?.length,sources:Array.from(sources,([url,title])=>({url,title}))});
  }
  return {steps,stocks:stocks.length?stocks:undefined,places};
}

export function directions(p:Place) {
  return "https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(
    p.lat!=null && p.lng!=null ? p.lat+","+p.lng : p.name+" "+p.address);
}
