type Hit = {
  lat:string; lon:string; name?:string; display_name:string;
  namedetails?:Record<string,string>; addresstype?:string; extratags?:Record<string,string>;
};
export const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}\p{M}]/gu,"");
const cache=new Map<string,Promise<Hit[]>>();
let pending=Promise.resolve();

// Serialize Nominatim lookups across the tool and restored cards.
function search(query:string,signal?:AbortSignal,near?:{lat:number;lng:number}){
  const key=query.trim().toLowerCase()+JSON.stringify(near??null);
  const known=cache.get(key);
  if(known)return known;
  const task:Promise<Hit[]>=pending.then(async():Promise<Hit[]>=>{
    if(signal?.aborted)throw new Error("Cancelled");
    const url=new URL("https://nominatim.openstreetmap.org/search");
    url.search=new URLSearchParams({format:"jsonv2",q:query,extratags:"1",namedetails:"1","accept-language":"en"}).toString();
    if(near){
      const {lat,lng}=near;
      url.searchParams.set("viewbox",[lng-.5,lat+.5,lng+.5,lat-.5].join(","));
      url.searchParams.set("bounded","1");
    }
    const res=await fetch(url,{headers:{"User-Agent":"smart-inbox-openui/1.0 (https://openui.com)"},
      signal:AbortSignal.timeout(5500)});
    if(!res.ok)throw new Error("Geocoding unavailable");
    const rows=await res.json() as Hit[];
    if(!rows.length)setTimeout(()=>{if(cache.get(key)===task)cache.delete(key);},300000).unref();
    return rows;
  }).catch(()=>{cache.delete(key);return [] as Hit[];});
  pending=task.then(()=>new Promise<void>(resolve=>setTimeout(resolve,1050)));
  cache.set(key,task);
  if(cache.size>256)cache.delete(cache.keys().next().value!);
  return task;
}

function point(h:Hit){
  if(!h.lat || !h.lon || Math.abs(+h.lat)>85 || Math.abs(+h.lon)>180 || !Number.isFinite(+h.lat+ +h.lon))return;
  return {lat:+h.lat,lng:+h.lon};
}

export async function locality(city:string,signal?:AbortSignal,regional=false){
  if(!city.trim())return;
  const hits=await search(city,signal);
  const match=hits.find(h=>((regional && /^(country|state|province|region|county)$/.test(h.addresstype||"")) || /^(city|town|village|municipality|borough|suburb|neighbourhood|hamlet|administrative)$/.test(h.addresstype||"")) &&
    [h.name,h.display_name.split(",")[0],...Object.values(h.namedetails??{})].some(a=>a && normalize(a)===normalize(city.split(",")[0])));
  return match && point(match);
}

export async function locate(name:string,city:string,signal?:AbortSignal,address=""){
  const area=normalize(city.split(",")[0]);
  const business=normalize(name);
  if(!business || (!area && !address))return;
  const center=await locality(city,signal);
  const full=[address,area && normalize(address).includes(area)?"":city].filter(Boolean).join(", ");
  const queries=new Set([[name,city.split(",")[0]||full].filter(Boolean).join(", "),[name,full].filter(Boolean).join(", ")]);

  if(address && /(?:^|\s)\d{1,4}\b/.test(address))queries.add(full);
  if(center)queries.add(name);
  for(const query of queries){
    if(signal?.aborted)return;
    for(const h of await search(query,signal,query===name?center:undefined)){
      const coords=point(h);
      if(!coords)continue;
      const label=normalize(h.name||h.display_name.split(",")[0]);
      const display=normalize(h.display_name);
      const postal=address.match(/\b\d{5,6}\b/)?.[0];
      if(area && !display.includes(area) && !(postal && display.includes(postal)) && !center)continue;
      if(center && Math.hypot(coords.lat-center.lat,(coords.lng-center.lng)*Math.cos(center.lat*Math.PI/180))>0.5)continue;
      const aliases=[label,...Object.values(h.namedetails??{}).filter(v=>typeof v==="string").map(normalize)];
      const named=aliases.some(v=>v===business || (business.length>=5 && (v.startsWith(business) || v.endsWith(business))));
      const building=/^(house|building)$/.test(h.addresstype||"") && normalize(address).length>=8 &&
        display.includes(normalize(address));
      if(!named && !building)continue;
      const tags=named?h.extratags:undefined;
      const web=tags?.website||tags?.["contact:website"];
      const phone=tags?.phone||tags?.["contact:phone"];
      return {...coords,
        website:web && /^https?:\/\//.test(web) && URL.canParse(web)?web:undefined,
        phone:phone && /^\+?[\d ()-]{6,24}$/.test(phone)?phone:undefined,
        hours:tags?.opening_hours};
    }
  }
}

// A trip item names a geographic feature, not a business near the first stop.
// Search it with its own region, keeping disambiguating country/state terms.
export async function destination(name:string,address:string,region:string,signal?:AbortSignal){
  const parts=name.split(",").map(s=>s.trim()).filter(Boolean);
  const title=parts.shift()??"";
  const primary=title.split(/\s+(?:&|and|\+|\/)\s+/i)[0].trim();
  if(!primary)return;
  const suffix=parts.join(", ");
  const context=[suffix,region,address].filter(Boolean);
  const queries=new Set<string>();
  if(suffix)queries.add(name);
  for(const c of context){
    if(normalize(c)!==normalize(primary))queries.add(primary+", "+c);
  }
  queries.add(primary);
  const terms=context.flatMap(c=>c.split(/[,·]/)).map(normalize)
    .filter(t=>t.length>=3 && t!==normalize(primary));
  for(const query of queries){
    if(signal?.aborted)return;
    const candidates=(await search(query,signal)).flatMap(h=>{
      const coords=point(h);
      if(!coords || /house|building|road|shop|restaurant|cafe|hotel|postcode/.test(h.addresstype||""))return [];
      const aliases=[h.name,h.display_name.split(",")[0],...Object.values(h.namedetails??{})];
      const exact=aliases.some(a=>a && normalize(a)===normalize(title));
      if(!exact && !aliases.some(a=>a && normalize(a)===normalize(primary)))return [];
      const display=normalize(h.display_name);
      const score=terms.filter(t=>display.includes(t)).length;
      if(terms.length && !score && (suffix || region) && normalize(region)!==normalize(primary))return [];
      return [{coords,score:score+(exact?2:0)}];
    });
    if(candidates.length)return candidates.sort((a,b)=>b.score-a.score)[0].coords;
  }
}

// Match only explicit point coordinates published for this venue. Map viewport
// centers, approximate neighborhood coordinates and unrelated lists are excluded.
export function publishedPoint(name:string,city:string,address:string,
  rows:readonly {url:string;title?:string|null;text?:string|null}[],center?:{lat:number;lng:number}){
  const business=normalize(name);
  const area=normalize(city.split(",")[0]);
  const postal=address.match(/\b\d{5,6}\b/)?.[0];
  if(!business || (!area && !postal))return;
  for(const row of rows){
    const text=(row.text||"").replace(/\s+/g," ");
    const identity=normalize((row.title||"")+" "+row.url);
    if(!normalize(row.url).includes(business) && !normalize(row.title||"").startsWith(business))continue;
    const location=identity+normalize(text);
    if((text.match(/\b(?:latitude|coordinates|gps)\b/gi)?.length??0)>1)continue;
    if((!area || !location.includes(area)) && (!postal || !location.includes(postal)))continue;
    if(/\b(?:best|top)\s+\d+\b|\/Restaurants-/i.test(row.title+" "+row.url))continue;
    const pair=/!3d(-?\d{1,2}\.\d{4,})!4d(-?\d{1,3}\.\d{4,})/i.exec(row.url) ??
      /\b(?:coordinates|gps|latitude|lat)\b[\s:=(]*(-?\d{1,2}\.\d{4,})[°,\s;/]+(?:longitude|lng|lon)?[\s:=]*(-?\d{1,3}\.\d{4,})/i.exec(text);
    if(!pair)continue;
    const lat=Number(pair[1]),lng=Number(pair[2]);
    if(Math.abs(lat)>85 || Math.abs(lng)>180 || !(lat||lng))continue;
    if(center && Math.hypot(lat-center.lat,(lng-center.lng)*Math.cos(center.lat*Math.PI/180))>.5)continue;
    return {lat,lng};
  }
}
