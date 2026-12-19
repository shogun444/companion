"use client";

import {useEffect,useMemo,useState} from "react";
import {placePhotos} from "../place-photos";
import type {Place} from "../turn-results";

export type Point={lat:number;lng:number};
export type Pin=Place & Point;

export function located(p:Partial<Point>):p is Point {
  return typeof p.lat==="number" && typeof p.lng==="number" &&
    Math.abs(p.lat)<=85 && Math.abs(p.lng)<=180 && !!(p.lat||p.lng);
}

function near(a:Point,b:Point){
  return Math.hypot(a.lat-b.lat,(a.lng-b.lng)*Math.cos(b.lat*Math.PI/180))<0.5;
}

function localPoints(rows:Place[],destinations:boolean,center?:Point){
  if(destinations)return rows;
  const valid=rows.filter((p):p is Pin=>located(p));
  // For older threads with no city metadata use the densest local group.
  const groups=valid.map(p=>valid.filter(q=>near(p,q))).sort((a,b)=>b.length-a.length);
  const anchor=center || (groups[0]?.length>1?groups[0][0]:undefined);

  return rows.map(p=>{
    if(located(p) && (!anchor || near(p,anchor)))return p;
    return {...p,lat:undefined,lng:undefined};
  });
}

type Enrichment=Partial<Place> & {lookupDone?:boolean};
type Match=Point & Pick<Place,"hours"|"phone"|"website"> & {id:string};
type Extra={feedback?:Place["feedback"];center?:Point;markers?:Match[];photos?:Place["photos"]};
const requests=new Map<string,Promise<Extra>>();
function lookup(path:string,body?:string){
  const key=path+(body??"");
  const existing=requests.get(key);
  if(existing)return existing;
  const promise=fetch(path,{method:"POST",body,headers:{"Content-Type":"application/json"}})
    .then(async res=>{
      if(!res.ok)throw new Error("Lookup unavailable");
      const data=await res.json() as Extra;
      if(data.markers && !data.markers.length)requests.delete(key);
      return data;
    }).catch(()=>{requests.delete(key);return {} as Extra;});
  if(requests.size>=200)requests.delete(requests.keys().next().value!);
  requests.set(key,promise);
  return promise;
}

export function useVenueDetails(place:Place){
  const [extra,setExtra]=useState<Extra>();
  const {name,city,address}=place;
  useEffect(()=>{
    let stale=false;
    const params=new URLSearchParams({domain:"venue-details",name,city:city?.split(",")[0]||"",
      q:[name,city||address].filter(Boolean).join(" ")});
    void lookup("/api/place-photo?"+params).then(data=>{if(!stale)setExtra(data);});
    return ()=>{stale=true;};
  },[name,city,address]);
  const photos=[...new Map([...place.photos,...(extra?.photos||[])].map(p=>[p.imageUrl,p])).values()];
  const feedback=[...new Map([...(place.feedback||[]),...(extra?.feedback||[])].map(r=>[r.text,r])).values()];
  return {...place,photos,feedback};
}

export function usePlaces(input:Place[],destinations:boolean){
  // Renderer and stream reconciliation may supply new objects for identical data.
  const key=JSON.stringify({input,destinations});
  const rows=useMemo(()=>(JSON.parse(key).input as Place[]).map(p=>({
    ...p,photos:p.photos.filter(photo=>!/^https?:\/\/(?:images\.)?(?:unsplash|pexels)\.com\//i.test(photo.imageUrl))
  })),[key]);
  
  const candidates=useMemo(()=>localPoints(rows,destinations),[rows,destinations]);
  const [resolved,setResolved]=useState<{key:string;extras:Map<string,Enrichment>;center?:Point}>();
  useEffect(()=>{
    let cancelled=false;
    const city=rows.find(p=>p.city)?.city||"";
    const apply=(id:string,extra:Enrichment,center?:Point)=>{
      if(cancelled)return;
      setResolved(prev=>{
        const current=prev?.key===key?prev:undefined;
        const extras=new Map(current?.extras);
        extras.set(id,{...extras.get(id),...extra});
        return {key,extras,center:center??current?.center};
      });
    };
    const timer=setTimeout(()=>{
      if(city && (destinations?!rows.some(located):candidates.some(p=>!located(p)))){
        void lookup("/api/geocode",JSON.stringify({mode:destinations?"destination":"local",location:city,places:[]})).then(data=>{
          if(data.center)apply(rows[0].id,{},data.center);
        });
      }
      for(const p of candidates){
        // Retry unresolved snapshots too, including those that already have a city.
        if(!located(p)){
          const body=JSON.stringify({mode:destinations?"destination":"local",location:p.city||city,places:[{id:p.id,name:p.name,address:p.address}]});
          void lookup("/api/geocode",body).then(data=>{
            const hit=data.markers?.find(m=>m.id===p.id);
            const extra:Enrichment={lookupDone:true};
            if(hit && located(hit)){
              extra.lat=hit.lat;extra.lng=hit.lng;
              if(hit.website)extra.website=hit.website;
              if(hit.phone)extra.phone=hit.phone;
              if(hit.hours)extra.hours=hit.hours;
            }
            apply(p.id,extra,data.center);
          });
        }
        if(!p.photos.length){
          void placePhotos(p).then(photos=>{if(photos.length)apply(p.id,{photos});});
        }
      }
    },300);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[key,rows,candidates,destinations]);

  return useMemo(()=>{
    const current=resolved?.key===key?resolved:undefined;
    const places=localPoints(rows.map(p=>({...p,...current?.extras.get(p.id)})),destinations,current?.center);
    const pending=new Set(candidates.filter(p=>!located(p) && !current?.extras.get(p.id)?.lookupDone).map(p=>p.id));
    return {places,center:destinations && places.some(located)?undefined:current?.center,pending};
  },[key,rows,candidates,resolved,destinations]);
}
