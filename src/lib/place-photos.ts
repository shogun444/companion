import type { Place } from "./turn-results.ts";

type Target = {name:string;city?:string;address?:string;category?:string};
const requests=new Map<string,Promise<Place["photos"]>>();

export function placePhotos({name,city,address,category}:Target){
  const area=city?.split(",")[0]?.trim()||"";
  const restaurant=/\b(?:restaurant|café|cafe|cuisine|grill|dining|kitchen|steakhouse|pizzeria)\b/i.test(category||"");
  const q=[name,area||address].filter(Boolean).join(" ");
  const params=new URLSearchParams({name,city:area,q,domain:restaurant?"restaurant":"place"});
  const key=params.toString();
  const cached=requests.get(key);
  if(cached)return cached;
  const lookup=fetch("/api/place-photo?"+key,{method:"POST",signal:AbortSignal.timeout(20000)})
    .then(async res=>{
      if(!res.ok)throw Error("Photo lookup failed");
      const data=await res.json() as {photos?:Place["photos"]};
      if(!data.photos?.length)requests.delete(key);
      return data.photos??[];
    }).catch(()=>{requests.delete(key);return [];});
  if(requests.size>=150)requests.delete(requests.keys().next().value!);
  requests.set(key,lookup);
  return lookup;
}
