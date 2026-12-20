import type { OpenUIClient } from "@openuidev/server";
import { tool } from "ai";
import { z } from "zod";
import { placeInput, type Place } from "./turn-results";
import { recommendationPhotos } from "./recommendation-photos";

import { locality, locate, normalize, publishedPoint } from "./place-geocode";
export { locate } from "./place-geocode";

export function placesTool(client:OpenUIClient,evidence:Map<string,string>,save:(id:string,data:Place[])=>void){
  return tool({
    description:"After universal_lookup for local recommendations call once with ALL recommended businesses, including those with no coordinates or photos. Supply complete street addresses, city and region, and source URLs from its web results. Include several distinct short review excerpts and source URLs in feedback, signature dishes, specific highlights and an informative description when supported. Use exact business names, only sourced details, omit unknowns. The app supplies images, coordinates, cards and map.",
    inputSchema:z.object({city:z.string().trim().min(1),places:z.array(placeInput).min(1)}),
    execute:async({city,places},{toolCallId,abortSignal})=>{
      const unique=new Map(places.map(p=>[normalize(p.name)+"|"+normalize(p.address||city)+"|"+normalize(city),p]));
      const items:Place[]=await Promise.all([...unique].map(async([id,p])=>{
        const matched=[...evidence].filter(([,body])=>normalize(body).includes(normalize(p.name)));
        const source=matched.find(([url])=>url===p.source)?.[0] || matched[0]?.[0];
        const text=matched.map(([,body])=>body).join("\n");
        const [venue,candidates]=await Promise.all([
          locate(p.name,city,abortSignal,p.address),
          recommendationPhotos(client.search,p.name+" "+city,abortSignal,true).catch(()=>[])
        ]);
        const coords=venue ?? publishedPoint(p.name,city,p.address,
          matched.filter(([url])=>normalize(url).includes(normalize(p.name)) &&
            places.every(other=>other===p || other.source!==url)).map(([url,text])=>({url,text})),
          await locality(city,abortSignal));
        const photos=candidates.filter(({pageUrl},i,all)=>{
          const path=normalize(pageUrl||"");
          return URL.canParse(pageUrl) && /^https?:\/\//.test(pageUrl) && (path.includes(normalize(p.name)) || (pageUrl===source && matched.length && places.filter(v=>v.source===source).length===1)) &&
            (pageUrl===source||path.includes(normalize(city.split(",")[0]))) &&
            all.findIndex(v=>v.imageUrl===all[i].imageUrl)===i;
        }).slice(0,6);
        const supported=(v?:string)=>v && text.toLowerCase().includes(v.toLowerCase())?v:undefined;
        const verified=(v?:string)=>v && (matched.some(([url])=>url===v)||text.includes(v))?v:undefined;
        return {...p,id,city,source:source||"https://www.google.com/maps/search/?api=1&query="+encodeURIComponent(p.name+" "+p.address+" "+city),...coords,photos,website:venue?.website||verified(p.website),menu:verified(p.menu),reservation:verified(p.reservation),
          phone:venue?.phone || (p.phone && p.phone.replace(/\D/g,"").length>=6 && text.replace(/\D/g,"").includes(p.phone.replace(/\D/g,""))?p.phone:undefined),
          rating:p.rating && new RegExp("\\b"+String(p.rating).replace(".","\\.")+"\\b").test(text)?p.rating:undefined,
          reviews:supported(p.reviews),hours:venue?.hours||supported(p.hours),price:supported(p.price),
          feedback:p.feedback?.flatMap(review=>{
            const body=evidence.get(review.url);
            if(!body || !normalize(body).includes(normalize(p.name)) || !body.includes(review.text))return [];
            return [{text:review.text,url:review.url}];
          }),
          highlights:p.highlights?.filter(v=>supported(v)),
          highlight:supported(p.highlight),dishes:supported(p.dishes)};
      }));
      save(toolCallId,items);
      return {places:items.map(({name,source,rating})=>({name,source,rating})), rendered:items.length>0};
    }
  });
}
