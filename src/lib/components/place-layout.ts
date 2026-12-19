// Screen-space labels only. Each anchor stays at its projected map coordinate.
type Anchor = {id:string;x:number;y:number};
type Slot = {x:number;y:number};

// Cell sizes include a gutter around each photo card.
const sizes=[
  {name:"regular",w:180,h:178},
  {name:"compact",w:150,h:138},
  {name:"small",w:124,h:122}
];
export function labelSize(width:number,height:number,count:number){
  return sizes.find(({w,h})=>Math.floor((width-24)/w)*Math.floor((height-90)/h)>=count) ?? sizes[2];
}

export function arrangePlaces(points:Anchor[],width:number,height:number,size=sizes[0],previous?:ReadonlyMap<string,Slot>){
  const slots=new Map<string,Slot>();
  if(!points.length)return slots;
  const top=62, bottom=28, margin=12;
  const {w,h}=size;
  const columns=Math.floor((width-2*margin)/w);
  const rows=Math.floor((height-top-bottom)/h);
  if(columns<1 || rows<1){
    // Keep a compact, selectable card even above a short mobile sheet.
    const p=points[0];
    slots.set(p.id,{x:width<w?width/2:Math.max(w/2,Math.min(p.x,width-w/2)),y:Math.max(h/2+6,(height+top-bottom)/2)});
    return slots;
  }

  const clamp=(v:number,min:number,max:number)=>Math.max(min,Math.min(v,max));
  const ideal=points.map(p=>({
    ...p, x:clamp(p.x,margin+w/2,width-margin-w/2),
    y:clamp(p.y-h/2-14,top+h/2,height-bottom-h/2)
  }));
  const free=(x:number,y:number)=>![...slots.values()].some(s=>Math.abs(x-s.x)<w-0.01 && Math.abs(y-s.y)<h-0.01);
  // Reuse pin-relative offsets after a pan. Small changes near the edge
  // can consume some of the gutter without forcing an entire row to repack.
  if(previous?.size){
    for(const p of points){
      const offset=previous.get(p.id);
      if(!offset)continue;
      const x=clamp(p.x+offset.x,margin+w/2,width-margin-w/2);
      const y=clamp(p.y+offset.y,top+h/2,height-bottom-h/2);
      if([...slots.values()].every(s=>Math.abs(x-s.x)>=w-5 || Math.abs(y-s.y)>=h-5)){
        slots.set(p.id,{x,y});
      }
    }
    if(slots.size===Math.min(points.length,columns*rows))return slots;
    slots.clear();
  }

  // First keep labels close to their pins. Try both sides before stacking.
  for(const p of ideal){
    const choices=[[0,0],[-w,0],[w,0],[0,h],[0,-h],[-w,h],[w,h],[-w,-h],[w,-h]];
    for(const [dx,dy] of choices){
      const x=clamp(p.x+dx,margin+w/2,width-margin-w/2);
      const y=clamp(p.y+dy,top+h/2,height-bottom-h/2);
      if(free(x,y)){slots.set(p.id,{x,y});break;}
    }
  }
  if(slots.size===points.length)return slots;

  // A tight group can leave unusable gaps. Repack into the closest free cells
  // so every card is visible whenever the viewport has room for the set.
  slots.clear();
  const cells=Array.from({length:columns*rows},(_,i)=>({
    x:margin+(i%columns+.5)*(width-2*margin)/columns,
    y:top+(Math.floor(i/columns)+.5)*(height-top-bottom)/rows,
  }));
  for(const p of ideal){
    if(!cells.length)break;
    const cost=(s:Slot)=>Math.hypot(s.x-p.x,s.y-p.y);
    cells.sort((a,b)=>cost(a)-cost(b));
    slots.set(p.id,cells.shift()!);
  }
  return slots;
}
