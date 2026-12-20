"use client";

import { ReviewMark } from "./review-mark";
import {memo,useRef,useState,useEffect,useMemo,useLayoutEffect} from "react";
import type {Map as GLMap} from "maplibre-gl";
import {directions,type Place} from "../turn-results";
import {placePhotos} from "../place-photos";
import {located,useVenueDetails,usePlaces,type Point,type Pin} from "./use-restaurant-places";
import {arrangePlaces,labelSize} from "./place-layout";
import "./inline-map.css";

const motion=()=>matchMedia("(prefers-reduced-motion: reduce)").matches?0:460;

function Photo({place,index=0}:{place:Place;index?:number}){
  const [skip,setSkip]=useState(0);
  const [backup,setBackup]=useState<Place["photos"]>([]);
  const photo=[...place.photos,...backup.filter(b=>!place.photos.some(p=>p.imageUrl===b.imageUrl))][index+skip];
  useEffect(()=>{
    if(photo || index || !skip || backup.length)return;
    let stale=false;
    void placePhotos(place).then(images=>{if(!stale && images.length)setBackup(images);});
    return ()=>{stale=true;};
  },[place,photo,index,skip,backup.length]);
  return <div className="geo-photo">
    {!photo && <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><path d="M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Z"/><circle cx="12" cy="9" r="3"/></svg>}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {photo && <img key={photo.imageUrl} loading="lazy" src={photo.imageUrl} alt={place.name} referrerPolicy="no-referrer"
      onLoad={e=>e.currentTarget.style.opacity="1"} onError={()=>setSkip(n=>n+1)}/>}
  </div>;
}

function Info({place:p}:{place:Place}){
  return <span className="geo-info"><strong>{p.name}</strong>
    <span>{p.rating && <><b style={{color:"#ffb400"}}>★</b> {p.rating} · </>}{[p.category,p.price].filter(Boolean).join(" · ")}</span>
    {p.address && <span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Z"/><circle cx="12" cy="9" r="3"/></svg> {p.address}</span>}</span>;
}

const icons={
  Route:"M12 2 22 12 12 22 2 12Z M8 15v-4h8m-3-3 3 3-3 3",
  Call:"M4 3h4l2 5-3 2q2 5 7 7l2-3 5 2v4C11 24 0 13 4 3Z",
  Web:"M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20 9-10 0-20",
  Share:"M12 15V2m-5 5 5-5 5 5M5 11H3v10h18V11h-2"
};
function Actions({place:p}:{place:Place}){
  const [label,setLabel]=useState("Share");
  async function share(){
    const url=p.website||directions(p);
    try{
      if(navigator.share) await navigator.share({title:p.name,url});
      else {await navigator.clipboard.writeText(url);setLabel("Copied");}
    }catch(e){if(!(e instanceof DOMException && e.name==="AbortError")) window.prompt("Copy link",url);}
  }
  return <div className="geo-actions">{(Object.keys(icons) as (keyof typeof icons)[]).map(name=>{
    const href={Route:directions(p),Call:p.phone?"tel:"+p.phone:null,Web:p.website || (!/\/Restaurants-|zomato\.com\/[^/]+\/?$|google\.com\/maps\/search/i.test(p.source)?p.source:null),Share:null}[name];
    const content=<><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d={icons[name]}/></svg>{name==="Share"?label:name}</>;
    return name==="Share"?<button key={name} onClick={share}>{content}</button>:href?
      <a key={name} href={href} target="_blank" rel="noreferrer">{content}</a>:null;
  })}</div>;
}

function publisher(url:string){
  const domain=URL.parse(url)?.hostname.replace(/^www\./,"")||"Source";
  const known:Record<string,string>={tripadvisor:"Tripadvisor",opentable:"OpenTable",zomato:"Zomato",
    google:"Google",yelp:"Yelp",restaurantguru:"Restaurant Guru",timeout:"Time Out",theinfatuation:"The Infatuation"};
  return known[domain.split(".")[0]]||domain;
}

function Stars({rating}:{rating:number}){
  return <span className="geo-stars" aria-label={rating+" out of 5"}>
    <span aria-hidden="true" style={{width:Math.min(100,rating*20)+"%"}}>★★★★★</span>
  </span>;
}

function Reviews({place:p,compact=false}:{place:Place;compact?:boolean}){
  const notes=p.feedback?.length?p.feedback:p.highlight?[{text:p.highlight,url:p.source,rating:undefined}]:[];
  const [all,setAll]=useState(false);
  if(!notes.length)return null;
  return <section className="geo-reviews">
    {!compact && <header><h4>What people say</h4>
      {notes.length>1 && <button aria-expanded={all} onClick={()=>setAll(!all)}>{all?"Show less":"See all reviews"}</button>}
    </header>}
    <div className="geo-notes" data-all={all}>
      {(compact?notes.slice(0,2):notes).map(note=><div key={note.text} className="geo-note">
        <p><ReviewMark/>{note.text}</p>
        <footer>{note.rating && <Stars rating={note.rating}/>}
          <a target="_blank" rel="noreferrer" href={note.url}>{publisher(note.url)} ↗</a>
        </footer>
      </div>)}
    </div>
  </section>;
}

const tileIcons={
  hours:"M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M12 6v6h5",
  price:"M2 5h20v14H2zM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0M2 9q4 0 4-4m12 0q0 4 4 4M2 15q4 0 4 4m12 0q0-4 4-4",
  menu:"M3 3v6q3 5 6 0V3M6 3v18M18 21V3q-5 2-5 11h5",
  reservation:"M3 5h18v16H3zM7 3v4m10-4v4M3 10h18"
};
function Tile({kind,title,detail,href}:{kind:keyof typeof tileIcons;title:string;detail:string;href?:string}){
  const content=<><svg width="21" height="21" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d={tileIcons[kind]}/></svg>
    <strong>{title}</strong><span>{detail}</span></>;
  return href?<a className={kind==="reservation"?"geo-book":undefined} href={href} target="_blank" rel="noreferrer">{content}</a>:<div>{content}</div>;
}

function Recommendation({place:p,rank,active,hover,choose}:{
  place:Place;rank:number;active:boolean;hover:Props["hover"];choose:()=>void
}){
  const tags=[...new Set(p.highlights?.filter(v=>v!==p.category && v.length<=60))];
  return <article className="geo-recommendation" data-active={active}
    onMouseEnter={()=>hover(p.id)} onMouseLeave={()=>hover()}
    onClick={event=>{if(!(event.target as Element).closest("button,a") && !window.getSelection()?.toString())choose();}}>
    <div className="geo-heading">
      <Photo place={p}/>
      <div>
        <div className="geo-rank">#{rank}{p.category && " · "+p.category}</div>
        <button className="geo-name" onClick={choose}>{p.name}</button>
        <div className="geo-facts">
          {p.rating && <strong><span>★</span> {p.rating.toFixed(1)}</strong>}
          {p.reviews && <span>{/^\d[\d,]*$/.test(p.reviews)?p.reviews+" reviews":p.reviews}</span>}
          {p.price && <strong>{p.price}</strong>}
        </div>
        {p.address && <div className="geo-address">{p.address}</div>}
        {p.description && <p className="geo-summary">{p.description}</p>}
        <Actions place={p}/>
      </div>
    </div>
    {!!tags.length && <div className="geo-tags">{tags.slice(0,3).map(tag=><span key={tag}>{tag}</span>)}</div>}
    <Reviews place={p} compact/>
  </article>;
}

function Details({place,close,pending}:{place:Place;close:()=>void;pending:boolean}){
  const p=useVenueDetails(place);
  const gallery=useRef<HTMLDivElement>(null);
  const [index,setIndex]=useState(0);
  const [tall,setTall]=useState(false);
  const origin=useRef(0);
  function go(i:number){
    const node=gallery.current;
    if(node) node.scrollTo({left:node.clientWidth*i,behavior:motion()?"smooth":"instant"});
  }
  return <aside className="geo-details" data-tall={tall}>
    <button aria-label="Close details" className="geo-close" onClick={close}>×</button>
    <button className="geo-handle" aria-label="Resize details" onClick={()=>setTall(!tall)}
      onPointerDown={e=>{origin.current=e.clientY;e.currentTarget.setPointerCapture(e.pointerId);}}
      onPointerMove={e=>{if(e.currentTarget.hasPointerCapture(e.pointerId)&&Math.abs(e.clientY-origin.current)>20)setTall(e.clientY<origin.current);}}/>
    {!!p.photos.length && <>
      <div ref={gallery} className="geo-gallery" tabIndex={0} aria-label="Place photographs"
        onKeyDown={e=>{if(["ArrowLeft","ArrowRight"].includes(e.key)){e.preventDefault();go(index+(e.key==="ArrowLeft"?-1:1));}}}
        onScroll={e=>setIndex(Math.round(e.currentTarget.scrollLeft/e.currentTarget.clientWidth))}>
        {p.photos.map((photo,i)=><Photo key={photo.imageUrl} place={p} index={i}/>)}
      </div>
      {p.photos.length>1 && <div className="geo-pages">{p.photos.map((photo,i)=><button key={photo.imageUrl} aria-label={"Photo "+(i+1)} aria-pressed={index===i} onClick={()=>go(i)}>●</button>)}</div>}
    </>}
    <div className="geo-sheet-body">
      <h3>{p.name}</h3>
      {!located(p) && <div className="geo-pin-status" role="status">{pending?"Finding this location…":"Exact location unavailable. Route searches by name and address."}</div>}
      <div className="geo-score">
        {p.rating && <strong>{p.rating.toFixed(1)}</strong>}
        {p.reviews && <span>({p.reviews.replace(/\s+reviews?$/i,"")})</span>}
        {p.rating && <Stars rating={p.rating}/>}
      </div>
      {p.address && <div className="geo-address"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 22S4 14 4 9a8 8 0 1 1 16 0c0 5-8 13-8 13Z"/><circle cx="12" cy="9" r="3"/></svg>{p.address}</div>}
      <Actions place={p}/>
      {p.description && <p>{p.description}</p>}
      {(p.hours||p.price||p.menu||p.reservation) && <div className="geo-tiles">
        {p.hours && <Tile kind="hours" title="Hours" detail={p.hours}/>}
        {p.price && <Tile kind="price" title="Price range" detail={p.price}/>}
        {p.menu && <Tile kind="menu" title="Menu" detail={publisher(p.menu)} href={p.menu}/>}
        {p.reservation && <Tile kind="reservation" title="Make a reservation" detail={publisher(p.reservation)} href={p.reservation}/>}
      </div>}
      <Reviews place={p}/>
      {p.dishes && <section><h4>What to order</h4><p>{p.dishes}</p></section>}
      {p.photos.length>1 && <section><h4>More photos</h4>
        <div className="geo-thumbnails">
          {p.photos.slice(1).map((photo,i)=><button key={photo.imageUrl} aria-label={"View photo "+(i+2)} onClick={()=>{
            go(i+1); gallery.current?.closest("aside")?.scrollTo({top:0,behavior:motion()?"smooth":"instant"});
          }}><Photo place={p} index={i+1}/></button>)}
        </div>
      </section>}
      <footer className="geo-credit"><a href={p.source} target="_blank" rel="noreferrer">{publisher(p.source)} ↗</a>
        {p.photos[index] && <a href={p.photos[index].pageUrl} target="_blank" rel="noreferrer">Photo credit ↗</a>}
      </footer>
    </div>
  </aside>;
}

type Props={
  places:Place[]; active?:string; hover:(id?:string)=>void; focus?:{id:string};
  destinations?:boolean; pending?:Set<string>; center?:Point; selected?:string; onSelect?:(id:string)=>void;
};

function Card({place:p,active,hover,choose,preview=false,pending}:{
  place:Place;active:boolean;hover:Props["hover"];choose:()=>void;preview?:boolean;pending?:boolean
}){
  return <article data-active={active} data-place={p.id}
    onMouseEnter={()=>hover(p.id)} onMouseLeave={()=>hover()}
    onClick={e=>{if(!(e.target as Element).closest("button,a"))choose();}}>
    <button aria-label={"Open "+p.name} onClick={choose}>
      <Photo place={p}/><Info place={p}/>
    </button>
    <Actions place={p}/>
    {preview && !located(p) && <small>{pending?"Finding location…":"No verified pin"}</small>}
  </article>;
}

function padding(el:HTMLElement,full:boolean,details:boolean){
  const mobile=el.clientWidth<620;
  const overlay=full?(details?el.parentElement?.querySelector(".geo-details"):null):el.parentElement?.querySelector(".geo-list");
  const right=mobile || !full?36:Math.min(el.clientWidth-148,(overlay?.clientWidth??0)+(full?100:54));
  const bottom=mobile && full && !details?Math.min(208,el.clientHeight*.48):mobile && overlay?Math.min(el.clientHeight*.56,overlay.clientHeight+46):full && el.parentElement?.querySelector(".geo-unlocated")?126:50;
  return {left:full&&!mobile?100:36,right,top:Math.min(full&&!mobile?192:68,el.clientHeight*.35),bottom};
}

function theme(m:GLMap){
  for(const layer of m.getStyle()?.layers??[]){
    const id=layer.id.toLowerCase();
    if(layer.type==="background")m.setPaintProperty(layer.id,"background-color","#faf7f6");
    if(layer.type==="fill"){
      const color=/water/.test(id)?"#95dbfb":/park|wood|grass|forest|garden/.test(id)?"#b6eeb1":
        /building/.test(id)?"#f1e8e4":/residential/.test(id)?"#f7f3f3":null;
      if(color)m.setPaintProperty(layer.id,"fill-color",color);
    }
    if(layer.type==="line" && /road|transport|highway|bridge/.test(id) && !/rail|path|tunnel|case|casing/.test(id)){
      m.setPaintProperty(layer.id,"line-color",/major|primary|trunk|motorway|secondary/.test(id)?"#abaaCA":"#d6daea");
    }
  }
}

export function InlineMap({places,active,hover,focus,center,pending,destinations,selected:external,onSelect}:Props){
  const pins=useMemo(()=>places.filter((p):p is Pin=>located(p)),[places]);
  const canvas=useRef<HTMLDivElement>(null);
  const frame=useRef<HTMLDivElement>(null);
  const dialog=useRef<HTMLDialogElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const toggle=useRef<HTMLButtonElement>(null);
  const map=useRef<GLMap|null>(null);
  const [full,expand]=useState(false);
  const [local,select]=useState("");
  const selected=external??local;
  const [details,show]=useState(false);
  const [group,setGroup]=useState<string[]>([]);
  const [failed,fail]=useState(false);
  const current=places.find(p=>p.id===selected);
  const nodes=useRef(new Map<string,HTMLButtonElement>());
  const clusters=useRef(new Map<string,string[]>());
  const state=useRef({full,selected,pins,details,center,destinations});
  const draw=useRef(()=>{});
  const fit=useRef((_animate:boolean)=>{});
  const touched=useRef(false);
  const anim=useRef<Animation|null>(null);
  const geometry=JSON.stringify([center,pins.map(p=>[p.id,p.lng,p.lat])]);
  const ready=!!pins.length||!!center;
  const missing=places.filter(p=>!located(p));
  const unresolved=details && !!current && !located(current);

  useLayoutEffect(()=>{
    state.current={full,selected,pins,details,center,destinations};
    draw.current();
  },[full,selected,pins,details,center,destinations]);

  useLayoutEffect(()=>{
    if(!touched.current && !(full && details))fit.current(true);
  },[geometry,full,details]);

  useEffect(()=>{
    const el=canvas.current;
    if(!el || !ready)return;
    let cancelled=false;
    let resize:ResizeObserver|undefined;
    const observer=new IntersectionObserver(entries=>{
      if(!entries.some(e=>e.isIntersecting))return;
      observer.disconnect();
      void import("maplibre-gl").then(({Map:MapLibre,LngLatBounds,setWorkerUrl})=>{
        if(cancelled)return;
        setWorkerUrl(new URL("/api/map-worker",window.location.origin).href);
        const origin=state.current.pins[0]??state.current.center;
        if(!origin)return;
        const m=new MapLibre({container:el,style:"https://tiles.openfreemap.org/styles/liberty",
          center:[origin.lng,origin.lat],zoom:14,attributionControl:{compact:true}});
        map.current=m;
        fit.current=(animate)=>{
          const {pins,full,details,center}=state.current;
          if(!pins.length && !center)return;
          const bounds=new LngLatBounds();
          for(const p of pins)bounds.extend([p.lng,p.lat]);
          if(center && (!pins.length || (details && !pins.some(p=>p.id===state.current.selected))))bounds.extend([center.lng,center.lat]);
          const pad=padding(el,full,details);
          if(pad.left+pad.right>=el.clientWidth || pad.top+pad.bottom>=el.clientHeight)return;
          const overview=details && !pins.some(p=>p.id===state.current.selected);
          m.fitBounds(bounds,{padding:pad,maxZoom:!pins.length && state.current.destinations?4:overview||!pins.length?12.5:15.5,duration:animate?motion():0,linear:true});
        };
        m.on("error",()=>{if(!m.getStyle()?.layers?.length)fail(true);});
        m.on("load",()=>{fail(false);theme(m);});
        m.on("movestart",e=>{if(e.originalEvent){touched.current=true;setGroup([]);}});
        m.on("click",e=>{
          if(!(e.originalEvent.target as Element).closest("button,a")){
            setGroup([]);
            if(!state.current.full)expand(true);
          }
        });
        const offsets=new Map<string,{x:number;y:number}>();
        let layoutKey="";
        let layoutZoom=0;
        // Move existing anchors with the camera. Choosing new slots during
        // projection changes can swap adjacent cards on consecutive frames.
        const projectPins=()=>{
          for(const p of state.current.pins){
            const node=nodes.current.get(p.id);
            if(!node || node.hidden)continue;
            const {x,y}=m.project([p.lng,p.lat]);
            node.style.left=x+"px";
            node.style.top=y+"px";
          }
        };
        draw.current=()=>{
          const {selected,pins}=state.current;
          const sheet=el.parentElement?.querySelector(".geo-details");
          const desktop=el.clientWidth>=620;
          const width=el.clientWidth-(desktop && sheet?sheet.clientWidth+30:0);
          const rail=el.parentElement?.querySelector(".geo-rail");
          const height=el.clientHeight-(!desktop ? (sheet?.clientHeight ?? rail?.clientHeight ?? 0)
            : el.parentElement?.querySelector(".geo-unlocated")?110:0);
          const priority=(p:Pin)=>Number(p.id===selected);
          const members=new Map<string,string[]>();
          const coords=[...pins].sort((a,b)=>priority(b)-priority(a)).map(p=>({p,...m.project([p.lng,p.lat])}));
          // Inline and expanded labels use independent slots, even at identical coordinates.
          // Never suppress them because a photo is unavailable or zoom is low.
          const visible=coords.filter(({x,y})=>x>=0 && x<=el.clientWidth && y>=0 && y<=el.clientHeight);
          const size=labelSize(width,height,visible.length);
          const key=JSON.stringify([width,height,size.name,selected,pins.map(p=>p.id)]);
          if(layoutKey!==key || Math.abs(m.getZoom()-layoutZoom)>.3){
            offsets.clear();
            layoutZoom=m.getZoom();
            layoutKey=key;
          }else if(m.isMoving()){
            projectPins();
            return;
          }
          const slots=arrangePlaces(
            visible.map(({p,x,y})=>({id:p.id,x,y})),width,height,size,offsets
          );
          offsets.clear();
          // Group overflow with its nearest visible pin so a packed grid
          // cannot hide the remaining places behind other cards.
          const anchors=visible.filter(({p})=>slots.has(p.id));
          for(const {p} of anchors)members.set(p.id,[p.id]);
          for(const {p,x,y} of visible){
            if(!anchors.length || slots.has(p.id))continue;
            const nearest=anchors.reduce((a,b)=>Math.hypot(a.x-x,a.y-y)<=Math.hypot(b.x-x,b.y-y)?a:b);
            members.get(nearest.p.id)!.push(p.id);
          }
          for(const {p,x,y} of coords){
            const node=nodes.current.get(p.id);
            if(!node)continue;
            // Keep off-screen cards attached to their pins so they enter the
            // viewport immediately, even before the camera stops moving.
            const slot=slots.get(p.id) ?? {x,y:y-size.h/2-14};
            node.hidden=slots.size>0 && !slots.has(p.id) && visible.some(v=>v.p.id===p.id);
            if(node.hidden)continue;
            node.dataset.size=size.name;
            node.dataset.count="";
            node.setAttribute("aria-label",p.name);
            node.style.left=x+"px";
            node.style.top=y+"px";
            const dx=slot.x-x,dy=slot.y-y;
            if(slots.has(p.id))offsets.set(p.id,{x:dx,y:dy});
            node.style.setProperty("--label-x",dx+"px");
            node.style.setProperty("--label-y",dy+"px");
            node.style.setProperty("--line-length",Math.hypot(dx,dy)+"px");
            node.style.setProperty("--line-angle",Math.atan2(dy,dx)+"rad");
          }
          for(const {p} of coords){
            const ids=members.get(p.id);
            const node=nodes.current.get(p.id);
            if(!ids||!node)continue;
            node.dataset.count=ids.length>1?"+"+(ids.length-1):"";
            node.setAttribute("aria-label",ids.length>1?ids.length+" places, including "+p.name:p.name);
          }
          clusters.current=members;
        };
        m.on("move",projectPins);
        m.on("moveend",draw.current);
        fit.current(false);
        draw.current();
        resize=new ResizeObserver(()=>{m.resize();draw.current();});
        resize.observe(el);
        el.dispatchEvent(new Event("geo-ready"));
      }).catch(()=>fail(true));
    },{rootMargin:"300px"});
    observer.observe(el);
    return ()=>{cancelled=true;observer.disconnect();resize?.disconnect();map.current?.remove();map.current=null;draw.current=()=>{};fit.current=()=>{};};
  },[ready]);

  const [lastFocus,setLastFocus]=useState<Props["focus"]>();
  if(focus && lastFocus!==focus){
    setLastFocus(focus);select(focus.id);show(true);expand(true);setGroup([]);
  }

  useLayoutEffect(()=>{
    const box=dialog.current;
    const slot=frame.current;
    if(!box||!slot)return;
    const rect=slot.getBoundingClientRect();
    const origin={transform:"translate("+rect.left+"px,"+rect.top+"px) scale("+rect.width/innerWidth+","+rect.height/innerHeight+")",borderRadius:"24px"};
    const end={transform:"none",borderRadius:"0"};
    anim.current?.cancel();
    if(full){
      if(!box.open)box.showModal();
      map.current?.resize();
      fit.current(true);
      anim.current=box.animate([origin,end],{duration:motion(),easing:"cubic-bezier(.22,1,.36,1)"});
      const old=document.body.style.overflow;
      document.body.style.overflow="hidden";
      return ()=>{document.body.style.overflow=old;};
    }else if(box.open){
      anim.current=box.animate([end,origin],{duration:motion(),easing:"cubic-bezier(.22,1,.36,1)"});
      anim.current.onfinish=()=>{
        box.close();map.current?.resize();
        if(!touched.current)fit.current(false);
        toggle.current?.focus({preventScroll:true});
      };
    }
  },[full]);

  const focused=useRef("");
  const lat=unresolved?undefined:current?.lat,lng=unresolved?undefined:current?.lng;
  useEffect(()=>{
    if(!full || !details){focused.current="";return;}
    const target=JSON.stringify([selected,lat,lng]);
    if(touched.current && focused.current===target)return;
    const node=canvas.current;
    const move=()=>{
      const m=map.current;
      if(!m || !node)return;
      focused.current=target;
      const pad=padding(node,true,true);
      const offset:[number,number]=[(pad.left-pad.right)/2,(pad.top-pad.bottom)/2];
      if(lat==null || lng==null){
        // There is no business pin to focus. Show the locality as context,
        // never a different business as the apparent selected destination.
        const area=state.current.center;
        if(area && !destinations && !state.current.pins.length)m.easeTo({center:[area.lng,area.lat],zoom:12.5,offset,duration:motion()});
        else fit.current(true);
        return;
      }
      const pins=state.current.pins;
      // Center the chosen point and keep the other pins in view on first selection.
      // A user-controlled zoom level takes precedence on later selections.
      let zoom=m.getZoom();
      if(!touched.current){
        const availableX=Math.max(1,(node.clientWidth-pad.left-pad.right)/2);
        const availableY=Math.max(1,(node.clientHeight-pad.top-pad.bottom)/2);
        const origin=m.project([lng,lat]);
        const scale=pins.reduce((max,p)=>{
          const pt=m.project([p.lng,p.lat]);
          return Math.max(max,Math.abs(pt.x-origin.x)/availableX,Math.abs(pt.y-origin.y)/availableY);
        },0);
        zoom=scale>0?Math.max(m.getMinZoom(),Math.min(15.5,zoom-Math.log2(scale))):15.5;
      }
      m.easeTo({center:[lng,lat],offset,zoom,duration:motion()});
    };
    const rail=dialog.current?.querySelector(".geo-unlocated");
    const choice=rail?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if(rail && choice)rail.scrollTo({left:choice.offsetLeft-6,behavior:motion()?"smooth":"instant"});
    if(map.current)move();
    else node?.addEventListener("geo-ready",move,{once:true});
    return ()=>node?.removeEventListener("geo-ready",move);
  },[lat,lng,details,full,selected,geometry,destinations]);

  function choose(p:Place){
    onSelect?.(p.id);select(p.id);setGroup([]);show(true);expand(true);hover();
  }
  function collapse(){show(false);setGroup([]);expand(false);}
  function highlight(id?:string){
    hover(id);
    const el=list.current;
    if(!el||!id)return;
    const card=el.children[places.findIndex(p=>p.id===id)] as HTMLElement|undefined;
    if(!card)return;
    el.scrollTo({left:card.offsetLeft-4,top:card.offsetTop-4,behavior:motion()?"smooth":"instant"});
  }
  if(!places.length)return null;
  return <div ref={frame} className="geo-frame">
    <dialog ref={dialog} className="geo-map" aria-label="Places map" onCancel={e=>{e.preventDefault();collapse();}}>
      <div ref={canvas} className="geo-canvas"/>
      {(failed||!ready) && <span className="geo-warning">{failed?"Map unavailable. Use Route for directions.":pending?.size?"Finding locations…":"No verified locations. Use Route to search by address."}</span>}
      <div className="geo-controls">
        <button ref={toggle} aria-label={full?"Collapse map":"Expand map"} onClick={()=>full?collapse():expand(true)}>{full?"↙":"⤢"}</button>
        {full && <><button aria-label="Zoom in" onClick={()=>{touched.current=true;map.current?.zoomIn();}}>+</button>
        <button aria-label="Zoom out" onClick={()=>{touched.current=true;map.current?.zoomOut();}}>−</button>
        <button aria-label="Fit all places" title="Fit all" onClick={()=>{touched.current=false;fit.current(true);}}>⌖</button></>}
      </div>
      {pins.map(p=><button key={p.id} aria-label={p.name} className="geo-pin" ref={el=>{if(el)nodes.current.set(p.id,el);else nodes.current.delete(p.id);}}
        aria-pressed={p.id===selected||(!details && p.id===active)} onClick={()=>{
          const ids=clusters.current.get(p.id);
          if(ids && ids.length>1)setGroup(ids);else choose(p);
        }} onMouseEnter={()=>highlight(p.id)} onMouseLeave={()=>hover()}>
        <div><Photo place={p}/><Info place={p}/></div>
      </button>)}
      {full && missing.length>0 && (pins.length>0 || details) && <div className="geo-unlocated" data-sheet={details} aria-label="Places without exact coordinates">
        {missing.map(p=><button key={p.id} aria-pressed={p.id===selected} onClick={()=>choose(p)}>
          <Photo place={p}/><span><strong>{p.name}</strong><small>{pending?.has(p.id)?"Finding location…":"No verified pin"}</small></span>
        </button>)}
      </div>}
      {full && !details && pins.length>0 && <div className="geo-rail">{places.map(p=><button key={p.id} onClick={()=>choose(p)}><Photo place={p}/><Info place={p}/>{!located(p) && <small>{pending?.has(p.id)?"Finding location…":"No verified pin"}</small>}</button>)}</div>}
      {!!group.length && <div className="geo-cluster">
        <button aria-label="Close places" onClick={()=>setGroup([])}>×</button>
        {places.filter(p=>group.includes(p.id)).map(p=><button key={p.id} onClick={()=>choose(p)}><Info place={p}/></button>)}
      </div>}
      {(full && !pins.length && !details) && <div ref={list} className="geo-list">
        {places.map(p=><Card key={p.id} place={p} preview pending={pending?.has(p.id)} active={p.id===active||p.id===selected} hover={hover} choose={()=>choose(p)}/>)}
      </div>}
      {full && current && details && <Details key={current.id} place={current} pending={!!pending?.has(current.id)} close={()=>show(false)}/>}
    </dialog>
  </div>;
}

export const PlaceCards=memo(function PlaceCards({places:input,legacy=false,destinations=false}:{places:Place[];legacy?:boolean;destinations?:boolean}){
  const trip=destinations || (!legacy && input.some(p=>/\b(?:hill station|destination|ski resort|national park|valley|island|desert|mountain range)\b/i.test(p.category)) &&
    !input.some(p=>/\b(?:restaurant|cafe|dining|cuisine|kitchen)\b/i.test(p.category)));
  const identity=JSON.stringify(input.map(p=>[p.id,p.name,p.city,p.address]));
  return <PlaceResults key={identity} input={input} trip={trip}/>;
});

function PlaceResults({input,trip}:{input:Place[];trip:boolean}){
  const {places,center,pending}=usePlaces(input,trip);
  const [active,hover]=useState<string>();
  const [selected,onSelect]=useState("");
  const [focus,setFocus]=useState<{id:string}>();
  return <section className="geo-results">
    {places.map((p,i)=><Recommendation key={p.id} rank={i+1} place={p} active={active===p.id||selected===p.id} hover={hover}
      choose={()=>{onSelect(p.id);setFocus({id:p.id});}}/>)}
    <InlineMap places={places} destinations={trip} center={center} pending={pending} hover={hover} active={active} selected={selected} onSelect={onSelect} focus={focus}/>
    <details className="geo-attribution"><summary>Sources · {places.length}</summary><div className="geo-sources">{places.map(p=><a key={p.id} href={p.source} target="_blank" rel="noreferrer">{p.name} ↗</a>)}</div></details>
  </section>;
}
