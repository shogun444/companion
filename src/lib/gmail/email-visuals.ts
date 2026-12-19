import {placePhotos} from "../place-photos.ts";
import { matchesWikipediaPhotoSource } from "./photo-draft.ts";
import { probeEmailPhoto, safeEmailImage, type ExportItem } from "./export-email.ts";

// Preserve the active chart mode, axis labels, CSS bars and legends. Only
// the chart figure is serialized, without form controls or external resources.
async function figurePng(figure:Element){
  const {width,height}=figure.getBoundingClientRect();
  if(!width || !height)return;
  const copy=figure.cloneNode(true) as HTMLElement;
  const targets=[copy,...copy.querySelectorAll<HTMLElement>("*")];
  [figure,...figure.querySelectorAll("*")].forEach((node,i)=>{
    const dest=targets[i];
    if(!dest?.style)return;
    const style=getComputedStyle(node);
    for(const prop of Array.from(style)){
      if(prop.startsWith("--") || /^(animation|transition|cursor|caret|scrollbar)/.test(prop))continue;
      const value=style.getPropertyValue(prop);
      if(value && !value.includes("url("))dest.style.setProperty(prop,value);
    }
    dest.style.animation="none";
    dest.style.transition="none";
  });
  copy.querySelectorAll("script,style,img,video,iframe,input,button,select,textarea,.oui-chart-settings,.oui-chart-switch,.oui-trend-tip").forEach(el=>el.remove());
  copy.style.margin="0";
  copy.style.width=width+"px";
  copy.style.height="auto";
  const scale=Math.min(2,1440/width,1400/height);
  const canvas=document.createElement("canvas");
  canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  const markup=new XMLSerializer().serializeToString(copy);
  const xml='<svg xmlns="http://www.w3.org/2000/svg" width="'+canvas.width+'" height="'+canvas.height+'" viewBox="0 0 '+width+' '+height+'"><foreignObject width="100%" height="100%">'+markup+'</foreignObject></svg>';
  const img=new Image();
  img.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(xml);
  await img.decode();
  ctx.drawImage(img,0,0);
  const url=canvas.toDataURL("image/png");
  return url.length<660000?url:undefined;
}

async function plot(item:ExportItem, svg?:SVGSVGElement){
  const canvas=document.createElement("canvas");
  const stock=item.kind==="stock";
  canvas.width=stock?540:960;
  const box=svg?.viewBox.baseVal;
  canvas.height=stock?210:box?.width?Math.min(960,Math.max(220,Math.round(960*box.height/box.width))):440;
  const ctx=canvas.getContext("2d");
  if(!ctx)return;
  const w=canvas.width,h=canvas.height;
  if(svg){
    const clone=svg.cloneNode(true) as SVGSVGElement;
    clone.removeAttribute("style");
    clone.setAttribute("width",String(w));
    clone.setAttribute("height",String(h));
    clone.setAttribute("font-family","Arial, sans-serif");
    const image=new Image();
    image.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(clone));
    try {
      await image.decode();
      ctx.drawImage(image,0,0,w,h);
      return canvas.toDataURL("image/png");
    }catch{ctx.clearRect(0,0,w,h);}
  }
  if(!stock && item.table){
    const values=item.table.rows.map(row=>Number(row[1]));
    if(!values.length || !values.every(Number.isFinite))return;
    const min=Math.min(0,...values),max=Math.max(0,...values);
    const x=(n:number)=>180+(w-210)*(n-min)/(max-min||1);
    const step=h/values.length;
    ctx.font="20px Arial";
    values.forEach((value,i)=>{
      ctx.fillStyle="#48596e";
      ctx.fillText(item.table!.rows[i][0]??"",0,(i+.65)*step,164);
      ctx.fillStyle="#007aff";
      ctx.fillRect(x(0),i*step+step*.15,x(value)-x(0),step*.7);
    });
    return canvas.toDataURL("image/png");
  }
  const values=item.series;
  if(!values?.length)return;
  const lo=Math.min(...values), hi=Math.max(...values);
  const color=stock?(item.rating?.startsWith("-")?"#ff3b30":"#00b968"):"#007aff";
  ctx.beginPath();
  values.forEach((v,i)=>ctx.lineTo(i*w/Math.max(1,values.length-1),hi===lo?h/2:12+(hi-v)*(h-32)/(hi-lo)));
  ctx.strokeStyle=color;
  ctx.lineWidth=4;
  ctx.stroke();
  ctx.lineTo(w,h);ctx.lineTo(0,h);
  const fill=ctx.createLinearGradient(0,0,0,h);
  fill.addColorStop(0,color+"42");fill.addColorStop(1,color+"05");
  ctx.fillStyle=fill;ctx.fill();
  return canvas.toDataURL("image/png");
}

async function photo(item:ExportItem,signal:AbortSignal){
  if(item.kind==="place" || item.kind==="trip"){
    const photos=await placePhotos({...item,category:item.subtitle});
    for(const p of photos){
      const url=safeEmailImage(p.imageUrl);
      if(signal.aborted)return;
      if(url && await probeEmailPhoto(url))return url;
    }
    return;
  }
  const query=[item.name,item.kind==="movie"?"movie poster":item.address || (item.kind==="product"?"product":"")].filter(Boolean).join(" ");
  const params=new URLSearchParams({q:query,domain:item.kind || "general",name:item.name});
  const response=await fetch("/api/place-photo?"+params,{method:"POST",signal});
  if(!response.ok)return;
  const data=await response.json() as {pageUrl?:string;images?:string[];imageUrl?:string;photos?:{imageUrl:string}[]};
  for(const raw of [...(data.images??[]),...(data.photos??[]).map(p=>p.imageUrl),data.pageUrl && matchesWikipediaPhotoSource(data.pageUrl,item.name)?data.imageUrl:undefined].slice(0,3)){
    const url=safeEmailImage(raw);
    if(!signal.aborted && url && !/(?:^|[._\/-])(?:logo|favicon|placeholder)(?:[._\/-]|$)/i.test(url) && await probeEmailPhoto(url))return url;
  }
}

export async function emailVisuals(items:readonly ExportItem[],source:string|undefined,signal:AbortSignal){
  const roots=source?Array.from(document.querySelectorAll<HTMLElement>("[data-email-turn]")).filter(el=>el.dataset.emailTurn===source):[];
  const images=roots.flatMap(root=>Array.from(root.querySelectorAll<HTMLImageElement>("img")));
  const stocks=roots.flatMap(root=>Array.from(root.querySelectorAll(".oui-stock-card")));
  const charts=roots.flatMap(root=>Array.from(root.querySelectorAll(".oui-chart")));
  let index=0;
  return Promise.all(items.map(async item=>{
    if(signal.aborted)return item;
    try{
      if(item.kind==="stock" || item.kind==="chart"){
        const stock=stocks.find(card=>card.querySelector(".oui-stock-ticker")?.textContent===item.name);
        const figure=item.kind==="chart"?charts.find(c=>c.querySelector("figcaption")?.textContent?.trim()===item.name) ?? charts[index]:undefined;
        if(item.kind==="chart")index++;
        if(figure){
          const graphic=await figurePng(figure).catch(()=>undefined);
          if(graphic)return {...item,graphic};
        }
        const svg=item.kind==="stock"?stock?.querySelector<SVGSVGElement>(".oui-stock-sparkline svg"):figure?.querySelector<SVGSVGElement>("svg[role=img],.oui-scatter-plane svg,svg[viewBox]:not([width])");
        return {...item,graphic:await plot(item,svg??undefined)};
      }
      const loaded=images.find(img=>(img.dataset.emailPhoto || img.alt)===item.name && img.naturalWidth>0);
      const shown=safeEmailImage(loaded?.currentSrc);
      if(shown)return {...item,imageUrl:shown};
      const url=safeEmailImage(item.imageUrl);
      if(url && !/(?:^|[._\/-])(?:logo|favicon|placeholder)(?:[._\/-]|$)/i.test(url) && await probeEmailPhoto(url))return item;
      if(!item.kind || item.table || signal.aborted)return {...item,imageUrl:undefined};
      return {...item,imageUrl:await photo(item,AbortSignal.any([signal,AbortSignal.timeout(14000)]))};
    }catch{return item.kind==="chart" || item.kind==="stock"?item:{...item,imageUrl:undefined};}
  }));
}
