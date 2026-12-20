"use client";

import { useEffect, useId, useState } from "react";
import type { Step } from "@/lib/turn-results";
import { BrandMark } from "./brand-mark";
import "./agent-activity.css";

function Icon({name}:{name:"market"|"search"|"arrow"|"chevron"|"check"|"alert"}) {
  const paths = {
    market:"M3 18V5M3 18h18M6 13l4-4 4 3 6-7M16 5h4v4",
    search:"M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
    arrow:"M6 18 18 6M7 6h11v11",
    chevron:"m6 9 6 6 6-6",
    check:"m5 12 4 4L19 6",
    alert:"M12 6v7m0 4v.2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0"
  };
  return <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name]}/>
  </svg>;
}

function Sources({sources}:{sources:Step["sources"]}) {
  const [all,setAll]=useState(false);
  const groups=new Map<string,Step["sources"]>();
  for(const source of sources){
    const url=URL.parse(source.url);
    if(!url || !["http:","https:"].includes(url.protocol))continue;
    const host=url.hostname.replace(/^www\./,"");
    const entries=groups.get(host)??[];
    if(!entries.some(entry=>entry.url===source.url))entries.push(source);
    groups.set(host,entries);
  }
  return <div className="agent-sources">
    {[...groups].slice(0,all?undefined:6).map(([host,entries])=>{
      const yahoo=host==="finance.yahoo.com";
      return <div key={host} className="agent-publisher">
        <span className="agent-domain">
          {yahoo ? <span className="agent-yahoo" aria-hidden="true">y!</span> :
            <BrandMark url={entries[0].url} size={15}/>}
          {yahoo?"Yahoo Finance":host}
        </span>
        {entries.map(({title,url})=>{
          const ticker=yahoo && /\/quote\/([^/?#]+)/.exec(url)?.[1];
          return <a key={url} href={url} target="_blank" rel="noreferrer"
            title={title+" · "+host} aria-label={title+" on "+host}>
            <span>{ticker?ticker.replace(/%3D/gi,"="):title||host}</span><Icon name="arrow"/>
          </a>;
        })}
      </div>;
    })}
    {groups.size>6 && <button onClick={()=>setAll(!all)}>{all?"Show fewer sources":"+"+(groups.size-6)+" more sources"}</button>}
  </div>;
}

function Working({start,label}:{start:number;label:string}){
  const [time,setTime]=useState(0);
  useEffect(()=>{
    const timer=setInterval(()=>setTime(Date.now()-start),100);
    return ()=>clearInterval(timer);
  },[start]);
  return <div className="agent-working"><span aria-hidden>{[0,1,2,7,8,3,6,5,4].map(n=>
    <i key={n} style={{animationDelay:(n-8)*120+"ms"}}/>)}</span>
    <span role="status">{label}</span><small>{(time/1000).toFixed(1)}s</small>
  </div>;
}

const isMarket=(step:Step)=>step.label==="Retrieving market prices and history";

function summary(steps:Step[],live:boolean){
  const market=steps.every(isMarket);
  if(steps.some(step=>step.failed))return market?"Market lookup failed":"Some steps failed";
  if(!live && steps.some(step=>!step.done))return "Interrupted";
  if(market){
    if(live && steps.some(step=>!step.done))return "Checking market prices";
    const count=steps.reduce((total,step)=>total+(step.count??0),0);
    return count?"Checked "+count+(count===1?" quote":" quotes"):"Checked market prices";
  }
  if(steps.every(step=>/search|finding/i.test(step.label))){
    return live?"Searching sources":steps.length===1?"Searched sources":"Ran "+steps.length+" searches";
  }
  return live?"Activity":"Activity summary";
}

export function AgentActivity({steps,start,elapsed,thinking,answering}:{
  steps:Step[];start?:number;elapsed?:number;thinking?:boolean;answering?:boolean
}){
  const [expanded,setExpanded]=useState(false);
  const id=useId();
  const pending=steps.findLast(s=>!s.done);
  const open=Boolean(start)||expanded;
  return <div className="agent-work">
    {steps.length>0 && <>
      <button className="agent-summary" disabled={!!start} aria-expanded={open} aria-controls={id}
        onClick={()=>setExpanded(!expanded)}>
        <Icon name={steps.every(isMarket)?"market":"search"}/>
        <span>{summary(steps,!!start)}</span>
        {!start && elapsed!=null && <small>{(elapsed/1000).toFixed(1)}s</small>}
        {!start && <Icon name="chevron"/>}
      </button>
      <div id={id} hidden={!open} className="agent-steps">
        {open && steps.map(step=>{
          const market=isMarket(step);
          const failed=step.failed||(!start&&!step.done);
          return <div className="agent-branch" key={step.id}>
            <span className="agent-node" data-failed={failed}>
              {failed?<Icon name="alert"/>:step.done?<Icon name="check"/>:<i/>}
            </span>
            <div className="agent-step-title">
              {market?"Prices and historical data":step.label}
              {step.query && (!market||!step.sources.length) && <span>{step.query}</span>}
              {failed?<small>{step.failed?"Failed":"Interrupted"}</small>:
                !market && step.count!=null && <small>{step.count} {step.count===1?"result":"results"}</small>}
            </div>
            {!!step.sources.length && <Sources sources={step.sources}/>}
          </div>;
        })}
      </div>
    </>}
    {start && <Working start={start} label={pending?"Working":answering||steps.length?"Preparing answer":thinking?"Thinking":"Working"}/>}
  </div>;
}
