import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {collectResults, directions, type Place} from "../../src/lib/turn-results.ts";
import {draftContextForTurn,selectItems} from "../../src/lib/gmail/send-flow.ts";
import {buildDraftEmail} from "../../src/lib/gmail/export-email.ts";

function run(id:string,name:string,output:unknown){
  return [{role:"user",content:id},{role:"assistant",toolCalls:[{id,function:{name,arguments:'{"query":"restaurants"}'}}]},
    {role:"tool",toolCallId:id,content:JSON.stringify(output)},{role:"assistant",content:"Generic text"}];
}

test("four independent market turns survive JSON restore even with a prose final step",()=>{
  const messages:ReturnType<typeof run>=[];
  const groups=[["AAPL","NVDA","META"],["GOOGL"],["GC=F"],["TCS.NS"]];
  const turns=groups.map((symbols,i)=>{
    const quotes=symbols.map(symbol=>({
      symbol,requestedSymbol:symbol,ok:true,companyName:symbol==="GC=F"?"Gold futures":symbol,
      currentPrice:12,previousClose:10,baselinePrice:10,baselineKind:"previous_close",
      change:2,changePercent:20,currency:"USD",exchange:"",marketStatus:"closed",range:"1d",
      asOf:"2026-12-18T21:00:00Z",timezone:"UTC",interval:"5m",logoUrl:null,
      history:[{timestamp:1,price:10},{timestamp:2,price:12}],source:"Yahoo Finance",sourceUrl:"https://finance.yahoo.com/quote/"+symbol,
    }));
    messages.push(...run(String(i),"get_stock_data",{quotes,snapshot:{items:quotes,source:"Yahoo Finance",range:"1d",asOf:quotes[0].asOf}}));
    const result=collectResults(messages,"prices");
    assert.equal(result.steps.length,1);
    assert.equal(result.steps[0].count,symbols.length);
    assert.equal(result.stocks?.[0].items.length,symbols.length);
    return result;
  });
  const saved:typeof turns=JSON.parse(JSON.stringify(turns));
  assert.deepEqual(saved.map(t=>t.stocks![0].items.map(x=>x.symbol)),groups);
  for(const t of saved) for(const q of t.stocks![0].items) assert.ok(q.ok && q.history[1].price===12);
  assert.equal(collectResults(messages,"use a table").stocks,undefined);
});

test("tool activity pairs by ID, ignores invalid links and tolerates partial arguments",()=>{
  const events=run("a","search_reviews",{results:[{title:"A",url:"https://example.com"},{url:"javascript:noop"}]});
  events[1].toolCalls![0].function.arguments="{";
  assert.equal(collectResults(events.slice(0,2),"").steps[0].done,false);
  const {steps}=collectResults(events,"");
  assert.equal(steps[0].done,true);
  assert.equal(steps[0].sources.length,1);
});

test("map selection and subsequent top three email use the original ranked results",()=>{
  const places:Place[]=["Alpha","Bravo","Charlie","Delta"].map((name,i)=>({name,id:String(i),category:"Cafe",address:"Main Street",description:"Cafe",source:"https://example.com/"+name,photos:[{imageUrl:"https://images.example.com/"+name+".jpg",pageUrl:"https://example.com/"+name}]}));
  const result=collectResults(run("p","present_places",{places,snapshot:places}),"find restaurants");
  assert.equal(result.places?.length,4);
  const selected=selectItems(places,"Show me the second one");
  assert.equal(selected[0].name,"Bravo");
  assert.match(directions(selected[0]),/Bravo%20Main/);
  const turns=[{id:"p",role:"assistant",content:"",places:result.places},{id:"sel",role:"assistant",localOnly:true,content:"",places:selected},
    {id:"u",role:"user",content:"Draft an email with the top three restaurants."},
    {id:"d",role:"assistant",content:'root = EmailComposerCard([], "Cafes", "My picks")'}];
  const schema=JSON.parse(readFileSync("src/generated/spec.json","utf8")).schema;
  const context=draftContextForTurn(turns,3,schema,x=>x);
  assert.equal(context?.emailItems.length,3);
  const email=buildDraftEmail("My picks",context?.emailItems);
  // Count the ranked photos separately from decorative CID artwork.
  assert.deepEqual([...email.html.matchAll(/<img src="https:\/\/images\.example\.com\/([A-Za-z]+)\.jpg"/g)].map(m=>m[1]), ["Alpha","Bravo","Charlie"]);
  assert.doesNotMatch(email.html,/Delta/);
  turns[2].content="Draft an email about my dentist appointment";
  assert.equal(draftContextForTurn(turns,3,schema,x=>x)?.emailItems.length,0);
});
