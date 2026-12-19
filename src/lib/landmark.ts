import { normalize } from "./place-geocode";

type Article = {title:string;description?:string;extract?:string;coordinates?:{lat:number;lon:number};
  thumbnail?:{source:string};originalimage?:{source:string};content_urls?:{desktop?:{page?:string}}};
type Match={photo?:{imageUrl:string;pageUrl:string};point?:{lat:number;lng:number}};
const cache=new Map<string,Promise<Match>>();

export async function resolveArticle(name:string,area:string,exact=true):Promise<Match>{
  const signal=AbortSignal.timeout(6500);
  const headers={"User-Agent":"smart-inbox-openui/1.0"};
  const url=new URL("https://en.wikipedia.org/w/api.php");
  url.search=new URLSearchParams({action:"query",list:"search",format:"json",srsearch:[name,area].join(" "),srlimit:"5"}).toString();
  const res=await fetch(url,{headers,signal});
  if(!res.ok)return {};
  const result=await res.json() as {query?:{search?:{title:string}[]}};
  const title=result.query?.search?.find(row=>!exact || normalize(row.title.replace(/\s*\([^)]*\)$/,"").split(",")[0])===normalize(name))?.title;
  if(!title)return {};
  const page=await fetch("https://en.wikipedia.org/api/rest_v1/page/summary/"+encodeURIComponent(title),{headers,signal});
  if(!page.ok)return {};
  const article=await page.json() as Article;
  const areaKey=normalize(area.split(",")[0]);
  if(areaKey && !normalize([article.title,article.description,article.extract].join(" ")).includes(areaKey))return {};
  const imageUrl=article.thumbnail?.source ?? article.originalimage?.source;
  const pageUrl=article.content_urls?.desktop?.page;
  const c=article.coordinates;
  return {
    photo:imageUrl?.startsWith("https://") && pageUrl?.startsWith("https://")?{imageUrl,pageUrl}:undefined,
    point:c && Math.abs(c.lat)<=85 && Math.abs(c.lon)<=180 && (c.lat||c.lon)?{lat:c.lat,lng:c.lon}:undefined
  };
}

export function landmark(name:string,area:string){
  const key=normalize(name)+"|"+normalize(area);
  const prior=cache.get(key);
  if(prior)return prior;
  const task=resolveArticle(name,area).catch(()=>{cache.delete(key);return {} as Match;});
  if(cache.size>=150)cache.delete(cache.keys().next().value!);
  cache.set(key,task);
  setTimeout(()=>{if(cache.get(key)===task)cache.delete(key);},300000).unref();
  return task;
}
