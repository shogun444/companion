import { NextRequest, NextResponse } from "next/server";
import { localDemoOnly } from "@/lib/local-demo";
import { destination, locality, locate, publishedPoint } from "@/lib/place-geocode";
import { landmark } from "@/lib/landmark";
import { z } from "zod";

const input=z.object({
  location:z.string().trim().default(""),
  mode:z.enum(["local","destination"]).default("local"),
  places:z.array(z.object({id:z.string().optional(),name:z.string().trim().min(1),address:z.string().optional()}))
});

// Reuse fallback lookups across restored copies of the same recommendation.
const lookups=new Map<string,Promise<ReturnType<typeof publishedPoint>>>();
function findPublishedPoint(name:string,city:string,address:string,center?:{lat:number;lng:number}){
  const query=[name,address,city && !address.toLowerCase().includes(city.toLowerCase())?city:"","latitude longitude coordinates"].filter(Boolean).join(" ");
  const key=JSON.stringify([name,city,address]);
  const existing=lookups.get(key);
  if(existing)return existing;
  const task=import("@/lib/openui").then(async({openui})=>{
    const data=await openui.search.web({query,numResults:5},{signal:AbortSignal.timeout(8500)});
    return publishedPoint(name,city,address,data.results,center);
  }).catch(()=>undefined);
  if(lookups.size>=200)lookups.delete(lookups.keys().next().value!);
  lookups.set(key,task);
  setTimeout(()=>{if(lookups.get(key)===task)lookups.delete(key);},900000).unref();
  return task;
}

export async function POST(req:NextRequest){
  const denied=localDemoOnly(req);
  if(denied)return denied;
  const parsed=input.safeParse(await req.json().catch(()=>null));
  if(!parsed.success)return NextResponse.json({error:"Invalid places"},{status:400});
  const {location,places,mode}=parsed.data;
  const center=mode==="local" || !places.length?await locality(location,req.signal,mode==="destination"):undefined;
  const results=await Promise.all(places.map(async({id,name,address=""})=>{
    let match=mode==="destination"
      ? await destination(name,address,location,req.signal)
      : await locate(name,location,req.signal,address);
    if(!match && !req.signal.aborted){
      const [title,...region]=name.split(",");
      const {point}=await landmark(title.trim(),region.join(",").trim() || location);
      if(point && (!center || Math.hypot(point.lat-center.lat,(point.lng-center.lng)*Math.cos(center.lat*Math.PI/180))<.5))match=point;
    }
    if(!match && mode==="local" && !req.signal.aborted)match=await findPublishedPoint(name,location,address,center);
    return match?{id,name,...match,exact:true}:null;
  }));
  return NextResponse.json({
    center,markers:results.filter(Boolean),
    unlocated:places.filter((_,i)=>!results[i]).map(p=>p.name)
  },{headers:{"Cache-Control":"no-store"}});
}
