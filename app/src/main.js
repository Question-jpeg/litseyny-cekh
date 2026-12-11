import {
 arrows, cargoSlotKeys, charge, contracts, creditOrder, currentOrderStage, demolitionRefund, fresh, goods, isTransport, isTube, junctionOffsets, key, kinds, machine, maxYardWidth, mergerInputs, offsets, orderStages, outputDirections, parseSave, recipeGroups, recipes, saveWithinLimit, serializeSave, spec, splitterOutputs, yardExpansionCost
} from './rules.js';
const $ = id => document.getElementById(id);
const board=$('yard'), ctx=board.getContext('2d');
const camera={x:.5,y:.5,zoom:null};
let view,drag,pinch;
const fingers=new Map();
function cameraView(width,height){
 const fit=Math.min(width/state.w,height/state.h);
 const cell=fit*camera.zoom;
 return {cell,left:width/2-camera.x*state.w*cell,top:height/2-camera.y*state.h*cell};
}
let selectedRecipe='steel';
let tool='belt', direction=0, running=true, notice='';
const mapTools=['belt','erase'];
let lastConstructionTool='iron';
const junctionDrafts={splitter:1,merger:1};
let beltDrawing=false;
let motionStart=-Infinity;
let stepAnimating=false;
function visualTickActive(){return running||stepAnimating;}
const factoryInterval=850;
const meterInterval=1000;
const meterWindow=60000;
let meterPauseStarted=null;
let meterPausedTime=0;
const meterReadings=new WeakMap();
let meterTransfers=new Map();
const intakeDuration=270;
const parkReach=.36;
const beltCargoScale=.49;
const beltParking=[parkReach,.13,-.10,-.33];
const splitterParking=[[.385,.385],[.615,.385],[.385,.615],[.615,.615]];
function beltPark(slot){return beltParking[slot];}
let incomingCargo=new Map();
let queueShifts=new Map();
const processDuration=800;
const workFrames=new WeakMap();
const inputPorts=new WeakMap();
const beltEntries=new WeakMap();
const cargoEntrySides=new WeakMap();
const workPeriod=720;
let activeTiles=new Set();
const workStarted=new WeakMap();
let hasActiveMachines=false;
const storageKey='foundry-pwa-v1';
let state=fresh(), storageWorks=false;
try{
 const saved=localStorage.getItem(storageKey);
 if(saved)state=parseSave(saved);
}catch{}
function save(){
 try{
  localStorage.setItem(storageKey,JSON.stringify(state));
  storageWorks=true;
 }catch{storageWorks=false;}
}
function tubeInlet(x,y,tile){
 if(tile.inlet!==undefined)return tile.inlet;
 const back=(tile.dir+2)%4;
 // Older saves have no inlet. Prefer a straight connection, then the two turns.
 for(const side of [back,(tile.dir+1)%4,(tile.dir+3)%4]){
  const [dx,dy]=offsets[side];
  const source=state.tiles[key(x+dx,y+dy)];
  if(source&&source.kind!=='ship'&&outputDirections(source).includes((side+2)%4))return side;
 }
 return back;
}
function outputPort(x,y,dir){
 const [dx,dy]=offsets[dir];
 const targetX=x+dx,targetY=y+dy;
 const target=state.tiles[key(targetX,targetY)];
 const inlet=isTube(target)?tubeInlet(targetX,targetY,target):
  target?.kind==='splitter'?(target.dir+2)%4:undefined;
 return {dir,target,inlet};
}
function cargoAt(tile,slot){return tile[cargoSlotKeys[slot]];}
function setCargo(tile,slot,item){tile[cargoSlotKeys[slot]]=item;}
function cargoSlots(tile){
 if(!isTransport(tile))return tile.item?[0]:[];
 const slots=[];
 for(let slot=0;slot<cargoSlotKeys.length;slot++)if(cargoAt(tile,slot))slots.push(slot);
 return slots;
}
function freeCargoSlot(tile){
 return cargoSlotKeys.findIndex(key=>!tile[key]);
}
function transferBlock({target,dir,inlet},item){
 if(!target)return 'missing';
 if(target.kind==='ship')return null;
 const entrySide=(dir+2)%4;
 if(inlet!==undefined&&entrySide!==inlet)return 'single-inlet';
 if(target.kind==='merger'){
  if(entrySide===target.dir)return 'wrong-side';
  if(!mergerInputs(target.dir,target.mergeOffset).includes(entrySide))return 'unselected-inlet';
 }
 if(isTransport(target))return freeCargoSlot(target)<0?'full':null;
 const need=spec(target).needs?.[item];
 if(!need)return 'rejected';
 return (target.buffer[item]||0)>=need*2?'full':null;
}
function inputShortages(tile,needs){
 return Object.entries(needs).filter(([id,quantity])=>(tile.buffer[id]||0)<quantity);
}
function machineStatus(pos,tile){
 if(!running)return ['Пауза','Возобнови производство в меню «Игра».','idle'];
 const firstSlot=cargoSlots(tile)[0];
 const cargo=firstSlot===undefined?null:cargoAt(tile,firstSlot);
 if(cargo){
  const problems={
   missing:['Выход не подключён','Поставь конвейер или станок со стороны стрелки.'],
   full:['Выход забит','Следующая клетка или входной буфер заполнены.'],
   rejected:['На выходе не принимают товар',goods[cargo][0]+' не подходит следующему станку.'],
   'wrong-side':['Вход подключён к выходу','Поверни сливатель или подведи трубу с другой стороны.'],
   'unselected-inlet':['Вход не настроен','Выбери эту сторону в настройке входов сливателя.'],
   'single-inlet':['Этот вход не подключён','Подведи груз к входу трубы. Для слияния потоков поставь сливатель.']
  };
  const [x,y]=pos.split(',').map(Number);
  const restrictions=outputDirections(tile).map(dir=>transferBlock(outputPort(x,y,dir),cargo));
  const blocked=restrictions.includes(null)?null:['full','wrong-side','unselected-inlet','single-inlet','rejected','missing'].find(reason=>restrictions.includes(reason));
  return blocked?[...problems[blocked],'output-blocked']:['Груз готов к передаче',goods[cargo][0],'running'];
 }
 if(tile.kind==='ship')return ['Принимает грузы','','idle'];
 if(isTransport(tile))return ['Ждёт груз','','idle'];
 const {needs={},fee}=spec(tile);
 const missing=inputShortages(tile,needs);
 const details=missing.map(([id,quantity])=>goods[id][0]+' ×'+(quantity-(tile.buffer[id]||0)));
 if(Number.isSafeInteger(fee)&&!charge(state.cash,fee).ok){
  const cost='На выпуск нужно '+fee+' ₽, в кассе '+state.cash+' ₽.';
  return ['Не хватает денег',details.length?cost+' Нужны детали: '+details.join(' · '):cost,'blocked'];
 }
 if(missing.length)return ['Ждёт детали',details.join(' · '),'waiting'];
 return ['Готов к выпуску','','running'];
}
function prepareTransfer({pos,tile,dir,slot,target}){
 const item=cargoAt(tile,slot);
 const entrySide=(dir+2)%4;
 const reach=tile.kind==='splitter'?0:isTransport(tile)?beltPark(slot):parkReach;
 const scale=isTransport(tile)?beltCargoScale:.72;
 const parked=tile.kind==='splitter'?splitterParking[slot]:null;
 let sourceTrack=null;
 if(isTube(tile)||tile.kind==='merger'){
  const [x,y]=pos.split(',').map(Number);
  sourceTrack={entry:tubeCargoEntry(tile,slot,guessedBeltEntry(x,y,tile)),exit:dir,progress:.5+beltPark(slot)};
 }
 const arrival={item,side:entrySide,scale,reach,targetSlot:0,sourceTrack,
  offsetX:parked?parked[0]-.5:0,offsetY:parked?parked[1]-.5:0};
 return arrival;
}
function applyTransfer({tile,dir,target},arrival){
 const {item}=arrival;
 const targetSlot=isTransport(target)?freeCargoSlot(target):0;
 arrival.targetSlot=targetSlot;
 const deliveries=incomingCargo.get(target)??[];
 deliveries.push(arrival);
 incomingCargo.set(target,deliveries);
 if(target.kind==='ship'){
  workFrames.set(target,{arrivals:deliveries});
  activeTiles.add(target);
  state.cash+=goods[item][1];state.shipped++;
  const orderMessage=creditOrder(state,item);
  if(orderMessage)notice=orderMessage;
 }else if(isTransport(target)){
  setCargo(target,targetSlot,item);
  beltEntries.set(target,arrival.side);
  let sides=cargoEntrySides.get(target);
  if(!sides){sides=[];cargoEntrySides.set(target,sides);}
  sides[targetSlot]=arrival.side;
  activeTiles.add(target);
 }else{
  target.buffer[item]=(target.buffer[item]||0)+1;
  let ports=inputPorts.get(target);
  if(!ports){ports=new Map();inputPorts.set(target,ports);}
  ports.set(item,arrival.side);
 }
 if(tile.kind==='meter')meterTransfers.set(tile,(meterTransfers.get(tile)??0)+1);
 if(tile.kind==='splitter')tile.nextBranch=dir===splitterOutputs(tile.dir,tile.splitOffset)[0]?1:0;
}
function transportAllowances(sources){
 const available=[];
 const reached=new Set();
 const upstream=new Map();
 const allow=new Map();
 function mark(tile){
  if(reached.has(tile))return;
  reached.add(tile);
  available.push(tile);
 }
 for(const source of sources){
  const {tile,slots,ports}=source;
  const item=cargoAt(tile,slots[0]);
  for(const port of ports){
   const {target}=port;
   const reason=transferBlock(port,item);
   if(!reason)mark(tile);
   else if(reason==='full'&&isTransport(target)){
    const dependents=upstream.get(target)??[];
    dependents.push(tile);
    upstream.set(target,dependents);
   }
  }
 }
 for(let index=0;index<available.length;index++){
  for(const tile of upstream.get(available[index])??[])mark(tile);
 }
 for(const {tile,slots} of sources){
  if(isTransport(tile))allow.set(tile,reached.has(tile)?slots.length:0);
 }
 return allow;
}
function planCargo(sources,allowances){
 const transfers=[];
 const outgoing=new Map();
 const reserved=new Map();
 for(const {pos,tile,slots,ports} of sources){
  const limit=allowances.get(tile)??slots.length;
  let preferred=0;
  for(let index=0;index<limit;index++){
   const slot=slots[index],item=cargoAt(tile,slot);
   let accepted=false;
   for(let step=0;step<ports.length;step++){
    const option=(preferred+step)%ports.length;
    const port=ports[option];
    const {dir,target,occupied}=port;
    const restriction=transferBlock(port,item);
    const transport=isTransport(target);
    if(restriction&&!(transport&&restriction==='full'))continue;
    const reservation=reserved.get(target)??new Map();
    const group=transport?'*':item;
    const used=reservation.get(group)??0;
    if(transport){
     if(occupied-(allowances.get(target)??0)+used>=cargoSlotKeys.length)continue;
    }else if(target.kind!=='ship'){
     const capacity=spec(target).needs[item]*2;
     if((target.buffer[item]||0)+used>=capacity)continue;
    }
    reservation.set(group,used+1);
    reserved.set(target,reservation);
    transfers.push({pos,tile,dir,slot,target});
    outgoing.set(tile,index+1);
    preferred=(option+1)%ports.length;
    accepted=true;
    break;
   }
   if(!accepted)break;
  }
 }
 return {transfers,outgoing};
}
function advanceCargo(tiles){
 const sources=[];
 for(const [pos,tile] of Object.entries(tiles)){
  const slots=cargoSlots(tile);
  if(!slots.length)continue;
  const [x,y]=pos.split(',').map(Number);
  if((isTube(tile)||tile.kind==='merger')&&!cargoEntrySides.has(tile)){
   const entries=[];
   const fallback=guessedBeltEntry(x,y,tile);
   for(const slot of slots)entries[slot]=tubeCargoEntry(tile,slot,fallback);
   cargoEntrySides.set(tile,entries);
  }
  const ports=outputDirections(tile).map(dir=>{
   const port=outputPort(x,y,dir);
   return {...port,occupied:isTransport(port.target)?cargoSlots(port.target).length:0};
  });
  sources.push({pos,tile,slots,ports});
 }

 // Reserve destinations against projected departures, then reconcile any departures that cannot happen.
 const allowances=transportAllowances(sources);
 let plan;
 while(true){
  plan=planCargo(sources,allowances);
  let changed=false;
  for(const [tile,allowed] of allowances){
   const possible=plan.outgoing.get(tile)??0;
   if(possible<allowed){allowances.set(tile,possible);changed=true;}
  }
  if(!changed)break;
 }
 const arrivals=plan.transfers.map(prepareTransfer);
 for(const {tile,slot} of plan.transfers)setCargo(tile,slot,null);
 for(const [index,transfer] of plan.transfers.entries())applyTransfer(transfer,arrivals[index]);
}
function settleTransportQueues(tiles){
 for(const tile of Object.values(tiles)){
  if(!isTransport(tile))continue;
  const slots=cargoSlots(tile);
  const arrivals=incomingCargo.get(tile)??[];
  const firstArrival=slots.length-arrivals.length;
  if(slots.every((slot,index)=>slot===index)&&arrivals.every((arrival,index)=>arrival.targetSlot===firstArrival+index))continue;
  const arrivalSlots=new Set(arrivals.map(arrival=>arrival.targetSlot));
  const entries=cargoEntrySides.get(tile)??[];
  const queue=slots.filter(slot=>!arrivalSlots.has(slot)).map(slot=>({
   item:cargoAt(tile,slot),side:entries[slot],previousSlot:slot
  }));
  for(const arrival of arrivals)queue.push({item:arrival.item,side:arrival.side,arrival});
  const shifts=[];
  for(let slot=0;slot<cargoSlotKeys.length;slot++){
   const piece=queue[slot];
   setCargo(tile,slot,piece?.item??null);
   if(piece?.arrival)piece.arrival.targetSlot=slot;
   else if(piece&&piece.previousSlot!==slot)shifts[slot]=piece.previousSlot;
  }
  cargoEntrySides.set(tile,queue.map(piece=>piece.side));
  if(shifts.length)queueShifts.set(tile,shifts);
 }
}
function tick(){
 const started=performance.now();
 const previousActivity=activeTiles;
 activeTiles=new Set();
 incomingCargo=new Map();
 queueShifts=new Map();
 meterTransfers=new Map();
 const {tiles}=state;
 const before=state.cash;
 advanceCargo(tiles);
 settleTransportQueues(tiles);
 for(const [tile,count] of meterTransfers){
  const readings=meterState(tile);
  readings.events.push({time:meterTime(started),count});
 }
 for(const tile of Object.values(tiles)){
  const {out,fee,needs={}}=spec(tile);
  const inputs=Object.entries(needs);
  if(!out||tile.item||inputShortages(tile,needs).length)continue;
  const payment=charge(state.cash,fee);
  if(!payment.ok)continue;
  for(const [item,count] of inputs)tile.buffer[item]-=count;
  state.cash=payment.cash;
  tile.item=out;
  workFrames.set(tile,{inputs,out});
  activeTiles.add(tile);
 }
 motionStart=started;
 hasActiveMachines=false;
 for(const tile of activeTiles){
  if(isTransport(tile))continue;
  hasActiveMachines=true;
  if(!previousActivity.has(tile))workStarted.set(tile,motionStart);
 }
 state.net=state.cash-before;
 save();render();
}
function rectangle(x,y,w,h,color,context=ctx){
 context.fillStyle=color;context.fillRect(x,y,w,h);
}
function disc(x,y,r,color,context=ctx){
 context.fillStyle=color;context.beginPath();context.arc(x,y,r,0,Math.PI*2);context.fill();
}
function chevron(x,y,direction,size,color,context=ctx){
 context.save();context.translate(x,y);context.rotate(direction*Math.PI/2);
 context.strokeStyle=color;context.lineWidth=size*.22;context.lineCap='round';context.lineJoin='round';
 context.beginPath();context.moveTo(-size*.32,-size*.48);context.lineTo(size*.32,0);context.lineTo(-size*.32,size*.48);context.stroke();
 context.restore();
}
function metal(x,y,w,h,colors,context=ctx){
 const gradient=context.createLinearGradient(x,y,x,y+h);
 colors.forEach((color,i)=>gradient.addColorStop(i/(colors.length-1),color));
 rectangle(x,y,w,h,gradient,context);
}
function rivet(x,y,r=.024,context=ctx){
 disc(x+.007,y+.01,r,'#0b1014',context);
 disc(x,y,r,'#747c7d',context);
 rectangle(x-r*.55,y-.003,r*1.1,.007,'#333a3e',context);
}
function floorTexture(seed){
 const texture=document.createElement('canvas');
 texture.width=texture.height=96;
 const surface=texture.getContext('2d');
 const image=surface.createImageData(96,96);
 let random=seed+1;
 const next=()=>{random=(Math.imul(random,1664525)+1013904223)>>>0;return random/4294967296;};
 for(let y=0;y<96;y++)for(let x=0;x<96;x++){
  const i=(y*96+x)*4;
  const grain=(next()-.5)*12+Math.sin(x*.09+y*.11)*2;
  const edge=x<2||y<2?-15:x<4||y<4?7:0;
  const shade=47+(seed%3)*2+grain+edge;
  image.data.set([shade-2,shade+2,shade+3,255],i);
 }
 surface.putImageData(image,0,0);
 for(let i=0;i<7;i++){
  const x=next()*85,y=next()*95;
  surface.strokeStyle=i%2?'#a7ada520':'#12161945';
  surface.beginPath();surface.moveTo(x,y);surface.lineTo(x+next()*14,y+next()*4);surface.stroke();
 }
 return texture;
}
const floors=Array.from({length:6},(_,i)=>floorTexture(i));
const floorPatch=document.createElement('canvas');
const floorTextureSize=floors[0].width;
floorPatch.width=floorPatch.height=floors.length*floorTextureSize;
const floorPatchContext=floorPatch.getContext('2d');
for(let y=0;y<floors.length;y++)for(let x=0;x<floors.length;x++){
 floorPatchContext.drawImage(floors[(x*11+y*7+x*y)%floors.length],x*floorTextureSize,y*floorTextureSize);
}
const floorPattern=ctx.createPattern(floorPatch,'repeat');
const overviewCellSize=8;
const overviewSprites=new Map();
const overviewBackground=document.createElement('canvas');
const overviewContext=overviewBackground.getContext('2d');
const overviewFrameInterval=1000/30;
const overviewSamples=4;
let overviewBackgroundKey=null;
let overviewCargo=null;
let lastOverviewDraw=-Infinity;
const cameraPreview=document.createElement('canvas');
const cameraPreviewContext=cameraPreview.getContext('2d');
const cameraCargoLayer=document.createElement('canvas');
const cameraCargoContext=cameraCargoLayer.getContext('2d');
const cameraPreviewCell=8;
let lastCameraCargoDraw=-Infinity;
let previewReady=false;
let cameraPaintPending=false;
let wheelPreviewUntil=0;
function drawFloor(x,y,width,height,context=ctx){
 context.save();
 context.scale(1/floorTextureSize,1/floorTextureSize);
 context.fillStyle=floorPattern;
 context.fillRect(x*floorTextureSize,y*floorTextureSize,width*floorTextureSize,height*floorTextureSize);
 context.restore();
}
const lampColors={working:'#9aef9c',waiting:'#ffd66d',blocked:'#ff716c',off:'#687472'};
function machineBed(kind,context=ctx,indicator='off'){
 rectangle(.045,.10,.93,.87,'#111619',context);
 metal(.07,.06,.86,.88,['#a5aba8','#363d43','#171e24'],context);
 rectangle(.125,.12,.75,.73,'#12191e',context);
 metal(.145,.14,.71,.69,[kinds[kind].color,'#29333b','#181e24'],context);
 for(let x=.17;x<.83;x+=.025)rectangle(x,.15,.004,.66,'#ffffff08',context);
 for(const x of [.102,.891])for(const y of [.095,.886])rivet(x,y,.024,context);
 disc(.785,.19,.032,'#101516',context);
 const lamp=lampColors[indicator];
 if(indicator!=='off')disc(.78,.184,.044,lamp+'55',context);
 disc(.78,.184,.029,lamp,context);
 for(let i=0;i<4;i++)rectangle(.57+i*.049,.765,.028,.032,'#10161b',context);
}
function drawMachine(kind,dir,context=ctx,phase=null){
 const stroke=phase===null?0:Math.sin(Math.PI*phase)**2;
 const light='#d4dcd9',dark='#20282d';
 if(kind==='merger'){
  drawMerger(dir,context);
  return;
 }
 if(kind==='splitter'){
  drawSplitter(dir,context);
  return;
 }
 if(kind==='meter'){
  drawTube((dir+2)%4,dir,context);
  drawTubeGlass((dir+2)%4,dir,context);
  drawMeterDisplay(null,context);
  return;
 }
 if(kind==='belt'){
  drawTube((dir+2)%4,dir,context);
  drawTubeGlass((dir+2)%4,dir,context);
  return;
 }
 if(kind==='iron'||kind==='copper'){
  metal(.19,.20,.44,.12,['#b8c0c2','#717d84','#373f45'],context);metal(.35,.31,.12,.13+.14*stroke,['#dee3df','#6d7c82','#424b53'],context);
  facet(context,'#adbac0',.335,.42+.14*stroke,.485,.42+.14*stroke,.41,.52+.14*stroke);
  if(phase!==null)for(let i=0;i<3;i++){
   disc(.31+i*.09,.61-.07*stroke*(i+1),.013,'#ffce78',context);
  }
  for(let i=0;i<4;i++)rectangle(.21+i*.092,.23,.048,.048,'#ffbf62',context);
  context.fillStyle=kind==='iron'?'#a8c0d5':'#fa9f69';
  context.beginPath();context.moveTo(.18,.61);context.lineTo(.29,.48);context.lineTo(.41,.55);context.lineTo(.53,.46);context.lineTo(.66,.61);context.fill();
 }else if(kind==='press'){
  metal(.18,.17,.48,.10,['#c4d4d7','#6b8d9d','#3e6174'],context);metal(.18,.26,.08,.32,['#a6bac0','#6a7c83','#424e58'],context);metal(.58,.26,.08,.32,['#a6bac0','#6a7c83','#424e58'],context);
  rectangle(.37,.27,.11,.16+.105*stroke,light,context);rectangle(.30,.41+.105*stroke,.25,.07,light,context);rectangle(.25,.55,.34,.06,'#8acfff',context);
 }else if(kind==='coil'){
  rectangle(.18,.33,.55,.08,light,context);
  for(let x=.29;x<.66;x+=.086){disc(x,.39,.137,'#7a3f2f',context);disc(x-.013,.365,.115,'#c67843',context);disc(x-.035,.33,.062,'#ffbe75',context);disc(x,.39,.046,dark,context);}
  const angle=(phase??0)*Math.PI*4;
  context.save();context.translate(.634,.39);context.rotate(angle);
  rectangle(-.041,-.009,.082,.018,'#ffbc72',context);
  context.restore();
 }else if(kind==='assembly'){
  disc(.43,.42,.205,'#171d22',context);disc(.42,.39,.19,'#a8afb6',context);
  for(let i=0;i<8;i++){
   context.save();context.translate(.42,.39);context.rotate(i*Math.PI/4+(phase??0)*Math.PI*2);rectangle(-.045,-.235,.09,.13,i===0?'#a9ebac':light,context);context.restore();
  }
  disc(.42,.39,.114,'#e0c5f6',context);disc(.42,.39,.073,dark,context);rivet(.42,.39,.029,context);
 }else if(kind==='ship'){
  metal(.23,.27,.54,.40,['#d8bc7f','#947442','#5b4329'],context);
  for(let y=.34;y<.63;y+=.075)rectangle(.24,y,.52,.012,'#3c3225',context);
  for(const x of [.28,.65])metal(x,.28,.066,.38,['#bac1b1','#727d75','#3d4941'],context);
  if(phase!==null)rectangle(.355,.50-.19*stroke,.29,.06,'#e0bc73',context);
  return;
 }
 const [dx,dy]=offsets[dir];
 chevron(.5+dx*.32,.5+dy*.32,dir,.20,'#ffe197',context);
}
function facet(context,color,...points){
 context.fillStyle=color;context.beginPath();context.moveTo(points[0],points[1]);
 for(let i=2;i<points.length;i+=2)context.lineTo(points[i],points[i+1]);
 context.closePath();context.fill();
}
function wheel(x,y,context){
 disc(x,y,.083,'#10161b',context);disc(x,y,.051,'#637178',context);disc(x-.011,y-.017,.023,'#d7ddd4',context);
}
function drawComponent(id,context){
 context.save();context.translate(-.25,-.167);context.scale(1/96,1/96);
 const ink='#23323a',steel='#829ba7',shine='#d9e6e5',copper='#d8854e',gold='#f6be67',teal='#79c8b0',blue='#75aac7';
 const box=(x,y,w,h,c)=>rectangle(x,y,w,h,c,context);
 const dot=(x,y,r,c)=>disc(x,y,r,c,context);
 const poly=(c,...points)=>facet(context,c,...points);
 const bar=(x,y,w,h,c=steel)=>metal(x,y,w,h,[shine,c,ink],context);
 const line=(c,w,...points)=>{
  context.strokeStyle=c;context.lineWidth=w;context.lineCap='round';context.lineJoin='round';
  context.beginPath();context.moveTo(points[0],points[1]);
  for(let i=2;i<points.length;i+=2)context.lineTo(points[i],points[i+1]);
  context.stroke();
 };
 switch(id){
 case 'steel':
  poly(ink,3,13,30,4,45,12,45,22,18,30,3,22);
  poly(steel,3,13,30,4,45,12,18,20);
  poly(shine,3,13,30,4,45,12,30,8,9,15);
  line('#526a78',2,5,20,18,26,43,18);
  break;
 case 'wire':
  dot(20,16,14,copper);dot(20,16,10,gold);dot(20,16,7,ink);dot(20,16,5,'#56736f');
  line(copper,3,31,13,39,6,46,8);line(gold,2,31,21,39,26,46,24);
  break;
 case 'shaft':
  bar(3,13,42,6);bar(9,10,10,12);bar(30,11,7,10);
  line('#a6c6d0',1,4,14,43,14);
  break;
 case 'bearing':
  dot(24,17,14,ink);dot(24,15,14,shine);dot(24,15,11,'#47616e');
  for(let i=0;i<8;i++){const a=i*Math.PI/4;dot(24+8*Math.cos(a),15+8*Math.sin(a),2.15,shine);}
  dot(24,15,4.2,ink);
  break;
 case 'gear':
  context.save();context.translate(24,16);
  for(let i=0;i<10;i++){context.rotate(Math.PI/5);box(-2,-15,4,8,steel);}
  dot(0,1,12,ink);dot(0,0,11,'#a3b9bc');dot(0,0,6,steel);dot(0,0,3,ink);
  context.restore();break;
 case 'housing':
  poly('#527078',5,8,33,5,43,12,43,24,13,27,5,20);
  poly(shine,5,8,33,5,43,12,13,16);
  poly('#2a424c',13,16,43,12,43,24,13,27);
  dot(16,12,3,ink);dot(36,10,2,ink);box(32,19,6,4,steel);
  break;
 case 'gearbox':
  bar(5,14,40,5);poly(steel,10,10,23,6,34,9,39,18,33,25,13,26,9,21);
  dot(24,16,8,ink);dot(24,16,5,gold);dot(24,16,2,steel);
  box(13,23,5,5,shine);box(30,23,5,5,shine);
  break;
 case 'harness':
  for(const [dy,color] of [[0,teal],[4,copper],[8,blue]])line(color,2.5,9,11+dy,19,11+dy,30,7+dy,38,7+dy);
  line(gold,2.5,20,19,29,26,39,26);
  box(3,9,9,13,steel);box(36,5,8,13,ink);box(38,23,7,6,steel);
  break;
 case 'stator':
  dot(24,17,15,'#434b61');dot(24,15,14,'#997fa9');
  for(let i=0;i<8;i++){const a=i*Math.PI/4;dot(24+10*Math.cos(a),15+10*Math.sin(a),3,copper);}
  dot(24,15,7,ink);dot(24,15,4,'#736a92');
  break;
 case 'rotor':
  bar(2,14,44,5);bar(11,8,26,16,'#655d84');
  for(let x=13;x<35;x+=5)box(x,10,2,12,'#b698ca');
  box(10,8,3,16,copper);box(34,8,3,16,copper);
  break;
 case 'injector':
  for(const x of [10,22,34]){
   bar(x,7,5,13);box(x-1,10,7,4,'#8f77a5');
   poly(copper,x,20,x+5,20,x+3,25,x+2,25);
   dot(x+2.5,28,1.2,gold);
  }
  break;
 case 'compressor':
  bar(2,14,44,4);
  for(const [x,r] of [[9,7],[17,9],[26,11],[36,13]]){
   poly(blue,x-3,16-r,x+4,17-r,x+4,16+r,x-3,17+r);
   box(x-3,16-r,2,r*2,shine);
  }
  break;
 case 'combustor':
  poly(ink,2,10,11,5,36,5,46,12,45,23,34,28,12,27,2,21);
  bar(5,11,38,12,'#81594e');
  poly(gold,12,19,17,12,21,17,28,10,36,16,30,20,20,22);
  line(copper,1.5,11,8,34,8,41,12);
  break;
 case 'turbine':
  bar(2,14,44,5);poly(steel,7,8,17,6,30,9,42,12,42,21,30,25,17,27,7,23);
  bar(13,9,24,13,'#787194');
  for(const [x,h] of [[10,18],[17,21],[27,16],[34,12],[41,9]])box(x,16-h/2,2,h,shine);
  box(20,12,7,7,copper);break;
 case 'suspension':
  for(const [x,c] of [[15,gold],[32,'#e39554']]){
   bar(x-2,4,4,24);
   line(c,2.5,x-6,8,x+6,11,x-6,14,x+6,17,x-6,20,x+6,23);
   box(x-5,4,10,3,shine);box(x-5,25,10,3,steel);
  }
  break;
 case 'chassis':
  line(ink,7,6,11,39,7);line(ink,7,9,25,43,21);
  line(gold,4,6,10,39,6);line(gold,4,9,24,43,20);
  for(const x of [12,23,34])line(steel,3,x,9,x+4,23);
  for(const [x,y] of [[5,9],[9,23],[38,5],[43,19]])dot(x,y,3,ink);
  break;
 case 'cabin':
  poly('#523b25',5,26,5,16,15,5,36,5,44,15,44,25);
  poly(gold,6,23,6,15,16,5,34,5,42,14,42,22);
  poly('#314e60',12,15,18,8,32,8,38,15);
  line(shine,1.4,17,8,31,8);box(22,17,5,2,'#956036');
  break;
 case 'blade':
  poly('#3e6867',2,24,11,17,35,8,46,8,44,13,13,26);
  poly(teal,4,22,12,16,36,7,46,7,44,10,12,23);
  line(shine,1.3,14,17,37,9);
  box(2,22,6,4,steel);
  break;
 case 'hub':
  dot(24,16,12,'#416363');
  for(const [x,y] of [[24,5],[12,21],[36,21]]){dot(x,y,6,steel);dot(x,y,2.2,ink);}
  dot(24,16,8,teal);dot(24,16,4,ink);
  break;
 case 'mainRotor':
  for(let i=0;i<4;i++){
   context.save();context.translate(24,16);context.scale(1.32,.79);context.rotate((i+.45)*Math.PI/2);
   poly(teal,1,-2,15,-4,19,-2,19,1,4,3);context.restore();
  }
  dot(24,16,5,ink);dot(24,15,3,shine);
  break;
 case 'tailRotor':
  dot(24,16,14,'#42676c');dot(24,15,12,teal);dot(24,15,9,ink);
  poly(shine,16,8,24,13,32,21,30,23,23,17,15,11);
  dot(24,15,2.8,gold);
  break;
 case 'controller':
  box(5,5,38,24,'#425955');box(7,6,34,21,'#39806f');
  for(let x=13;x<34;x+=5){box(x,9,2,14,gold);}
  box(14,11,20,11,ink);box(17,13,14,7,'#6ba691');
  for(const x of [8,37])dot(x,24,1.6,shine);
  break;
 case 'avionics':
  poly(steel,4,6,43,6,46,12,46,26,3,26,2,13);
  box(6,9,36,14,ink);
  box(9,11,13,10,blue);box(11,17,9,2,shine);box(15,12,2,8,shine);
  dot(31,16,5,teal);line(ink,1.3,31,16,33,13);dot(39,19,1.3,gold);
  break;
 case 'frame':
  line(steel,2.5,3,23,8,10,23,5,43,11,45,22,30,26,3,23);
  line(teal,2.3,3,23,14,9,20,24,27,7,34,25,42,12);
  for(const [x,y] of [[8,10],[23,5],[43,11],[30,26]])dot(x,y,1.8,shine);
  break;
 case 'landing':
  for(const y of [18,25])line(y===18?steel:shine,3,4,y-3,8,y,39,y,44,y-4);
  line(teal,3,12,23,16,8,32,8,36,23);
  line('#4d7374',2,18,9,18,17,29,17,31,9);
  break;
 case 'airframe':
  poly('#42666b',2,19,7,11,18,6,32,8,43,13,46,17,33,19,24,26,10,26);
  poly(teal,2,17,7,10,18,5,32,7,43,12,43,15,29,17,22,22,9,24);
  poly('#304e61',6,17,9,11,17,7,18,17,12,20);
  line(shine,1.2,18,7,28,8,32,12);
  box(22,16,11,5,'#72aba1');
  break;
 case 'flightKit':
  box(3,9,42,18,'#4b575d');box(4,8,40,17,'#95b19f');
  box(6,11,36,11,ink);
  for(const x of [11,24,37]){dot(x,16,3.5,x===24?gold:teal);dot(x,16,1.1,shine);}
  box(5,24,5,4,steel);box(38,24,5,4,steel);box(20,5,8,4,shine);
  break;
 }
 context.restore();
}
function drawProduct(item,context=ctx){
 switch(item){
 case 'ore':
  facet(context,'#27333c',-.23,.07,-.14,-.15,.07,-.19,.21,-.07,.23,.08,.06,.18,-.15,.15);
  facet(context,'#728a9a',-.23,.04,-.14,-.15,.07,-.19,.09,-.03,-.07,.11);
  facet(context,'#afc3cb',-.14,-.15,.07,-.19,.21,-.07,.09,-.03);
  facet(context,'#526876',.09,-.03,.21,-.07,.23,.08,.06,.18,-.07,.11);
  break;
 case 'copper':
  facet(context,'#713c29',-.25,.08,-.22,-.07,-.09,-.16,.03,-.10,.16,-.17,.25,-.03,.22,.12,.04,.17,-.07,.12,-.19,.16);
  facet(context,'#de8a4f',-.22,-.07,-.09,-.16,.03,-.10,-.03,.035,-.17,.065);
  facet(context,'#f1b16d',.03,-.10,.16,-.17,.25,-.03,.10,.045,-.03,.035);
  facet(context,'#a75833',.10,.045,.25,-.03,.22,.12,.04,.17);
  break;
 case 'plate':
  facet(context,'#304955',-.23,-.03,.04,-.14,.24,-.05,.24,.02,-.03,.15,-.23,.06);
  facet(context,'#617e8f',-.23,.01,.04,-.10,.24,-.01,-.03,.11);
  facet(context,'#b7d9e6',-.23,-.03,.04,-.17,.24,-.08,-.03,.055);
  facet(context,'#e2f4f7',-.23,-.03,.04,-.17,.24,-.08,.045,-.135);
  break;
 case 'coil':
  rectangle(-.19,-.105,.36,.21,'#62382f',context);
  for(let x=-.16;x<.16;x+=.052){
   disc(x,.012,.133,'#793e28',context);disc(x,-.008,.120,'#cc763e',context);
   disc(x-.012,-.050,.071,'#ffc478',context);
  }
  disc(.133,.008,.129,'#e39654',context);disc(.140,.012,.086,'#9e512c',context);disc(.143,.014,.052,'#26252a',context);
  break;
 case 'motor':
  metal(-.23,-.055,.45,.10,['#dbe4e5','#788996','#29363e'],context);
  metal(-.17,-.125,.29,.25,['#dac5e8','#8a65a9','#44355d'],context);
  for(let x=-.135;x<.105;x+=.043)rectangle(x,-.103,.015,.206,'#382b49',context);
  metal(.087,-.105,.07,.21,['#e6d8f1','#816ca0','#4a3d5c'],context);
  rectangle(-.099,-.178,.13,.057,'#b5a4cb',context);
  break;
 case 'axle':
  metal(-.22,-.035,.44,.07,['#d1efd7','#779783','#41554e'],context);
  for(const x of [-.19,.19]){
   metal(x-.045,-.132,.09,.264,['#d4e6dd','#667f75','#34453d'],context);
   rectangle(x-.029,-.107,.015,.209,'#abcbba',context);
  }
  disc(0,0,.08,'#4b655a',context);disc(-.012,-.016,.047,'#abd2b4',context);
  break;
 case 'truck':
  rectangle(-.24,-.03,.48,.16,'#533e29',context);
  metal(-.24,-.145,.30,.153,['#ffdf88','#d6943c','#9a5928'],context);
  for(let x=-.195;x<.04;x+=.064)rectangle(x,-.12,.017,.10,'#f5bc64',context);
  facet(context,'#ffc057',.058,.075,.058,-.093,.166,-.093,.24,-.025,.24,.075);
  facet(context,'#253a46',.11,-.073,.16,-.073,.206,-.022,.11,-.022);
  wheel(-.155,.115,context);wheel(.159,.115,context);
  break;
 case 'car':
  facet(context,'#a23b48',-.24,.08,-.24,-.019,-.164,-.05,-.079,-.14,.076,-.14,.165,-.052,.241,-.01,.241,.072,.18,.106,-.182,.106);
  facet(context,'#f27f82',-.24,-.019,-.164,-.05,-.079,-.14,.076,-.14,.165,-.052,.241,-.01,.095,.03,-.144,.028);
  facet(context,'#294652',-.128,-.055,-.065,-.113,.061,-.113,.120,-.056);
  rectangle(-.010,-.112,.021,.057,'#ffa1a0',context);rectangle(.204,-.018,.035,.026,'#fff0b8',context);
  wheel(-.145,.085,context);wheel(.151,.085,context);
  break;
 case 'heli':
  facet(context,'#63988b',-.26,.006,-.11,-.033,.135,-.087,.207,-.109,.23,-.071,.176,-.026,-.15,.068);
  facet(context,'#a6e6d2',-.232,.011,-.208,-.068,-.087,-.117,.035,-.094,.106,-.023,.066,.075,-.107,.108,-.217,.067);
  facet(context,'#2c5862',-.196,-.047,-.104,-.087,-.060,-.034,-.111,.023,-.21,.01);
  rectangle(-.151,.119,.24,.025,'#758d90',context);rectangle(-.113,.072,.024,.059,'#758d90',context);rectangle(.019,.061,.024,.068,'#758d90',context);
  rectangle(-.252,-.132,.435,.032,'#131f26',context);rectangle(-.248,-.134,.43,.016,'#dee8de',context);
  disc(-.045,-.124,.032,'#b4c8bf',context);rectangle(.174,-.123,.098,.023,'#b4c8bf',context);
  break;
 default:
  drawComponent(item,context);
 }
}
function smoothMove(progress){
 const p=Math.max(0,Math.min(1,progress));
 return p*p*(3-2*p);
}
function paintCargo(item,x,y,scale=1,opacity=1){
 if(opacity<=0)return;
 ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);ctx.globalAlpha*=opacity;
 ctx.fillStyle='#0c1115aa';
 ctx.beginPath();ctx.ellipse(.013,.119,.235,.075,0,0,Math.PI*2);ctx.fill();
 drawProduct(item);
 ctx.restore();
}
function portPoint(side,reach){
 const [dx,dy]=offsets[side];
 return [.5+dx*reach,.5+dy*reach];
}
function mix(from,to,progress){return from+(to-from)*progress;}
function beltCurvePoint(entry,exit,progress,reach,targetReach){
 const [sx,sy]=portPoint(entry,1-reach);
 const [ex,ey]=portPoint(exit,targetReach);
 if((entry+2)%4===exit)return [mix(sx,ex,progress),mix(sy,ey,progress)];
 const [ax,ay]=portPoint(entry,.10),[bx,by]=portPoint(exit,.10);
 const t=progress,u=1-t;
 return [
  u*u*u*sx+3*u*u*t*ax+3*u*t*t*bx+t*t*t*ex,
  u*u*u*sy+3*u*u*t*ay+3*u*t*t*by+t*t*t*ey
 ];
}
const beltCurveLengths=new Map();
function beltRoute(entry,exit,progress,reach=parkReach,targetReach=parkReach){
 if((entry+2)%4===exit||progress===0||progress===1)return beltCurvePoint(entry,exit,progress,reach,targetReach);
 const id=entry+':'+exit+':'+reach+':'+targetReach;
 let lengths=beltCurveLengths.get(id);
 if(!lengths){
  lengths=[0];
  let previous=beltCurvePoint(entry,exit,0,reach,targetReach);
  for(let step=1;step<=20;step++){
   const point=beltCurvePoint(entry,exit,step/20,reach,targetReach);
   lengths.push(lengths.at(-1)+Math.hypot(point[0]-previous[0],point[1]-previous[1]));
   previous=point;
  }
  beltCurveLengths.set(id,lengths);
 }
 const distance=progress*lengths.at(-1);
 const step=lengths.findIndex(length=>length>=distance);
 const fraction=(distance-lengths[step-1])/(lengths[step]-lengths[step-1]);
 return beltCurvePoint(entry,exit,(step-1+fraction)/20,reach,targetReach);
}
function tubeCargoEntry(tile,slot,fallback){
 const remembered=cargoEntrySides.get(tile)?.[slot]??fallback;
 if(tile.kind==='merger'){
  const valid=mergerInputs(tile.dir,tile.mergeOffset);
  return valid.includes(remembered)?remembered:valid[0];
 }
 return remembered===undefined||remembered===tile.dir?(tile.dir+2)%4:remembered;
}
function tubeTrackPoint(entry,exit,progress){
 return beltRoute(entry,exit,progress,.5,.5);
}
function departurePoint(arrival,progress){
 if(arrival.sourceTrack){
  const track=arrival.sourceTrack;
  const [x,y]=tubeTrackPoint(track.entry,track.exit,mix(track.progress,1,progress));
  const [dx,dy]=offsets[arrival.side];
  return [x+dx,y+dy];
 }
 const [x,y]=portPoint(arrival.side,1-arrival.reach);
 const [borderX,borderY]=portPoint(arrival.side,.5);
 return [mix(x+arrival.offsetX,borderX,progress),mix(y+arrival.offsetY,borderY,progress)];
}
function throughJunction(arrival,progress,targetLength,targetPoint){
 const sourceLength=arrival.sourceTrack?1-arrival.sourceTrack.progress:.5-arrival.reach;
 const boundary=sourceLength/(sourceLength+targetLength);
 if(progress<boundary)return departurePoint(arrival,progress/boundary);
 return targetPoint((progress-boundary)/(1-boundary));
}
function drawBeltCargo(tile,now,slot=0,fallback=beltEntries.get(tile),paint=paintCargo){
 const item=cargoAt(tile,slot);
 if(!item)return;
 const arrived=visualTickActive()?incomingCargo.get(tile)?.find(entry=>entry.targetSlot===slot):null;
 const previous=visualTickActive()?queueShifts.get(tile)?.[slot]:undefined;
 const progress=arrived||previous!==undefined?Math.min(1,Math.max(0,(now-motionStart)/factoryInterval)):1;
 const entry=tubeCargoEntry(tile,slot,arrived?.side??fallback);
 const parked=.5+beltPark(slot);
 const start=previous===undefined?parked:.5+beltPark(previous);
 const reversed=arrived?.side===tile.dir;
 const [x,y]=arrived?throughJunction(arrived,progress,reversed?1-parked:parked,
  p=>tubeTrackPoint(entry,tile.dir,mix(reversed?1:0,parked,p))):tubeTrackPoint(entry,tile.dir,mix(start,parked,progress));
 paint(item,x,y,mix(arrived?.scale??beltCargoScale,beltCargoScale,progress));
}
function drawSplitterCargo(tile,now,slot,paint=paintCargo){
 const item=cargoAt(tile,slot);
 if(!item)return;
 const [endX,endY]=splitterParking[slot];
 const arrived=visualTickActive()?incomingCargo.get(tile)?.find(entry=>entry.targetSlot===slot):null;
 const previous=visualTickActive()?queueShifts.get(tile)?.[slot]:undefined;
 const progress=Math.max(0,Math.min(1,(now-motionStart)/factoryInterval));
 if(!arrived){
  const [startX,startY]=previous===undefined?[endX,endY]:splitterParking[previous];
  paint(item,mix(startX,endX,progress),mix(startY,endY,progress),beltCargoScale);
  return;
 }
 const [borderX,borderY]=portPoint(arrived.side,.5);
 const [x,y]=throughJunction(arrived,progress,.5,p=>[mix(borderX,endX,p),mix(borderY,endY,p)]);
 paint(item,x,y,mix(arrived.scale,beltCargoScale,progress));
}
function drawSplitter(dir,context,offset=1){
 const inlet=(dir+2)%4;
 for(const output of splitterOutputs(dir,offset))drawTube(inlet,output,context);
 disc(.5,.5,.225,'#76979d',context);
 disc(.5,.5,.194,'#25414b',context);
 disc(.5,.5,.164,'#74999d95',context);
}
function drawMerger(dir,context,inlets=mergerInputs(dir)){
 for(const inlet of inlets)drawTube(inlet,dir,context);
 disc(.5,.5,.220,'#202c37',context);
 disc(.5,.5,.199,'#b5c4c0',context);
 disc(.5,.5,.159,'#355360',context);
 const [x,y]=portPoint(dir,.04);
 chevron(x,y,dir,.18,'#d7f3ed',context);
}
function guessedBeltEntry(x,y,tile){
 return isTube(tile)?tubeInlet(x,y,tile):beltEntries.get(tile)??(tile.dir+2)%4;
}
function traceTube(entry,exit,context){
 if(entry===exit)entry=(exit+2)%4;
 const [a,b]=portPoint(entry,.50),[c,d]=portPoint(exit,.50);
 context.beginPath();
 context.moveTo(a,b);
 if((entry+2)%4===exit)context.lineTo(c,d);
 else{
  const [ax,ay]=portPoint(entry,.10),[bx,by]=portPoint(exit,.10);
  context.bezierCurveTo(ax,ay,bx,by,c,d);
 }
}
const tubeLayers=[
 [.56,'#15232c'],[.51,'#547881'],[.45,'#a0c4c7'],
 [.40,'#162c37c9'],[.35,'#83bfce22']
];
function drawTube(entry,exit,context=ctx){
 context.save();
 context.lineCap='butt';
 traceTube(entry,exit,context);
 for(const [width,color] of tubeLayers){
  context.lineWidth=width;
  context.strokeStyle=color;
  context.stroke();
 }
 const [jointX,jointY]=portPoint(exit,.46);
 context.save();context.translate(jointX,jointY);context.rotate(exit*Math.PI/2);
 rectangle(-.018,-.278,.036,.074,'#8ca9b1',context);
 rectangle(-.018,.204,.036,.074,'#8ca9b1',context);
 context.restore();
 const [x,y]=portPoint(exit,.34);
 chevron(x,y,exit,.17,'#ffd16c',context);
 context.restore();
}
function drawTubeGlass(entry,exit,context=ctx){
 context.save();
 context.lineCap='butt';
 traceTube(entry,exit,context);
 context.lineWidth=.37;
 context.strokeStyle='#a5f4ff16';
 context.stroke();
 context.lineWidth=.19;
 context.strokeStyle='#ddf8ff13';
 context.stroke();
 context.restore();
}
function inputOffset(index){return (index-1)*.034;}
function chamberInputs(tile,inputs,advance,alpha,hiddenCounts){
 const ports=inputPorts.get(tile);
 for(const [index,[item,quantity]] of inputs.entries()){
  const side=ports?.get(item)??((tile.dir+[2,3,1][index])%4);
  const [x,y]=portPoint(side,.34);
  const targetX=.5+(index-1)*.12;
  const targetY=.56;
  const count=Math.min(3,quantity);
  const hidden=Math.min(count,hiddenCounts.get(item)??0);
  for(let piece=hidden;piece<count;piece++){
   const p=smoothMove(advance-piece*.05);
   paintCargo(item,mix(x,targetX,p)+inputOffset(piece),mix(y,targetY,p),.52,alpha*(1-piece*.16));
  }
 }
}
function drawMachineChamber(tile,now,phase){
 const frame=phase===null?null:workFrames.get(tile);
 const elapsed=now-motionStart;
 const progress=frame?Math.max(0,Math.min(1,elapsed/processDuration)):1;
 const [exitX,exitY]=portPoint(tile.dir,parkReach);
 const centerX=.50,centerY=.55;
 const hiddenCounts=new Map();
 if(visualTickActive()&&elapsed<intakeDuration&&tile.kind!=='ship'){
  for(const arrival of incomingCargo.get(tile)??[])hiddenCounts.set(arrival.item,(hiddenCounts.get(arrival.item)??0)+1);
 }
 rectangle(.132,.275,.736,.586,'#173d4827');
 rectangle(.132,.275,.736,.020,'#b6effc68');
 rectangle(.132,.840,.736,.021,'#7baebb64');
 if(frame?.out){
  const merge=smoothMove((progress-.3375)/.25);
  chamberInputs(tile,frame.inputs,merge,1-smoothMove((progress-.55)/.15),hiddenCounts);
  if(progress>=.54&&progress<.76){
   const flash=Math.sin((progress-.54)/.22*Math.PI);
   disc(centerX,centerY,.10+flash*.06,'#acf0db55');
   disc(centerX,centerY,.028+flash*.05,'#d7fff5a8');
  }
  const release=smoothMove((progress-.65)/.35);
  paintCargo(frame.out,mix(centerX,exitX,release),mix(centerY,exitY,release),.72,smoothMove((progress-.57)/.18));
 }else if(tile.kind!=='ship'){
  const buffered=Object.entries(tile.buffer).filter(([,quantity])=>quantity>0);
  chamberInputs(tile,buffered,0,.72,hiddenCounts);
  if(tile.item)paintCargo(tile.item,exitX,exitY,.72);
 }
 rectangle(.145,.310,.684,.018,'#d7fbff29');
 rectangle(.145,.812,.684,.019,'#87e6fc25');
}
function drawMachineArrivals(tile,elapsed){
 const arrivals=incomingCargo.get(tile);
 if(!visualTickActive()||!arrivals||elapsed<0||isTransport(tile))return;
 const shipping=tile.kind==='ship';
 const duration=shipping?processDuration:intakeDuration;
 if(elapsed>=duration)return;
 const progress=elapsed/duration,travel=smoothMove(progress),seen=new Map();
 for(const arrival of arrivals){
  const {item,side,scale}=arrival;
  const piece=seen.get(item)??0;
  seen.set(item,piece+1);
  const [borderX,borderY]=portPoint(side,.5);
  const [portX,portY]=portPoint(side,.34);
  const endX=(shipping ? .50 : portX)+inputOffset(piece);
  const endY=shipping ? .55 : portY;
  const [x,y]=throughJunction(arrival,travel,shipping ? .5 : .16,p=>[mix(borderX,endX,p),mix(borderY,endY,p)]);
  paintCargo(item,x,y,mix(scale,shipping ? .62 : .52,travel),
   shipping?1-smoothMove((progress-.72)/.28):mix(1,1-Math.min(2,piece)*.16,travel));
 }
}
const stalledPositions=new Map();
let hasOutputStall=false;
function outputLampLit(now){return now%1200<720;}
function refreshStalledPositions(){
 stalledPositions.clear();
 hasOutputStall=false;
 if(!running)return;
 for(const [position,tile] of Object.entries(state.tiles)){
  if(tile.kind==='belt'||tile.kind==='ship')continue;
  const tone=machineStatus(position,tile)[2];
  if(tone==='output-blocked')hasOutputStall=true;
  if(tone==='blocked'||tone==='waiting'||tone==='output-blocked')stalledPositions.set(position,tone);
 }
}
function machinePhase(tile,now){
 if(!visualTickActive()||isTransport(tile)||!activeTiles.has(tile))return null;
 return Math.max(0,now-workStarted.get(tile))/workPeriod;
}
function meterState(tile){
 let reading=meterReadings.get(tile);
 if(!reading){
  reading={events:[],rate:null};
  meterReadings.set(tile,reading);
 }
 return reading;
}
function meterTime(now){return (meterPauseStarted??now)-meterPausedTime;}
function refreshMeterRates(now){
 if(!running)return;
 const measuredNow=meterTime(now);
 let changed=false;
 for(const tile of Object.values(state.tiles)){
  if(tile.kind!=='meter')continue;
  const reading=meterState(tile);
  reading.events=reading.events.filter(event=>event.time>measuredNow-meterWindow);
  const rate=reading.events.reduce((sum,event)=>sum+(event.time<=measuredNow?event.count:0),0);
  if(rate!==reading.rate){reading.rate=rate;changed=true;}
 }
 if(changed){updateInspectorInputs();draw();}
}
function drawMeterDisplay(rate,context=ctx){
 context.save();
 rectangle(.095,.023,.81,.22,'#536a72',context);
 rectangle(.114,.042,.772,.182,'#102631',context);
 context.font='bold .153px system-ui,sans-serif';
 context.textAlign='center';
 context.textBaseline='middle';
 context.fillStyle='#b1ffec';
 context.fillText(rate===null?'—':rate+'/мин',.5,.132,.73);
 context.restore();
}
function visibleBeltTracks(x,y,tile){
 return [tubeInlet(x,y,tile)];
}
function tileLamp(position,tile,now,phase){
 const stalled=stalledPositions.get(position);
 const lamp=stalled==='output-blocked'?(outputLampLit(now)?'blocked':'off'):stalled??'off';
 return phase!==null||(isTransport(tile)&&visualTickActive()&&activeTiles.has(tile))?'working':lamp;
}
function overviewSprite(tile,lamp,inlets){
 const id=JSON.stringify([tile.kind,tile.dir,lamp,inlets,tile.splitOffset]);
 let sprite=overviewSprites.get(id);
 if(sprite)return sprite;
 sprite=document.createElement('canvas');
 sprite.width=sprite.height=24;
 const context=sprite.getContext('2d');
 context.scale(sprite.width,sprite.height);
 if(tile.kind!=='belt')machineBed(tile.kind,context,lamp);
 if(isTube(tile)){for(const inlet of inlets)drawTube(inlet,tile.dir,context);}
 else if(tile.kind==='splitter')drawSplitter(tile.dir,context,tile.splitOffset);
 else if(tile.kind==='merger')drawMerger(tile.dir,context,inlets);
 else drawMachine(tile.kind,tile.dir,context);
 overviewSprites.set(id,sprite);
 return sprite;
}
function drawOverviewBackground(firstX,firstY,lastX,lastY,now,dpr){
 const blink=hasOutputStall&&outputLampLit(now);
 const cacheKey=[board.width,board.height,view.left,view.top,view.cell,blink].join(',');
 if(overviewBackgroundKey===cacheKey)return;
 overviewBackgroundKey=cacheKey;
 if(overviewBackground.width!==board.width||overviewBackground.height!==board.height){
  overviewBackground.width=board.width;
  overviewBackground.height=board.height;
 }
 overviewContext.setTransform(1,0,0,1,0,0);
 overviewContext.clearRect(0,0,board.width,board.height);
 overviewContext.setTransform(view.cell*dpr,0,0,view.cell*dpr,view.left*dpr,view.top*dpr);
 drawFloor(firstX,firstY,lastX-firstX,lastY-firstY,overviewContext);
 drawOverviewTiles(overviewContext,firstX,firstY,lastX,lastY,now);
}
function drawOverviewTiles(context,firstX,firstY,lastX,lastY,now){
 for(let y=firstY;y<lastY;y++)for(let x=firstX;x<lastX;x++){
  const pos=key(x,y),tile=state.tiles[pos];
  if(!tile)continue;
  const inlets=tile.kind==='merger'?mergerInputs(tile.dir,tile.mergeOffset):
   isTube(tile)?visibleBeltTracks(x,y,tile):null;
  const lamp=tile.kind==='belt'?'off':tileLamp(pos,tile,now,machinePhase(tile,now));
  context.drawImage(overviewSprite(tile,lamp,inlets),x,y,1,1);
 }
}
function drawCameraPreview(now){
 const cell=cameraPreviewCell;
 const width=state.w*cell,height=state.h*cell;
 if(!previewReady||cameraPreview.width!==width||cameraPreview.height!==height){
  cameraPreview.width=width;
  cameraPreview.height=height;
  cameraPreviewContext.setTransform(cell,0,0,cell,0,0);
  drawFloor(0,0,state.w,state.h,cameraPreviewContext);
  drawOverviewTiles(cameraPreviewContext,0,0,state.w,state.h,now);
  if(cameraCargoLayer.width!==width||cameraCargoLayer.height!==height){
   cameraCargoLayer.width=width;
   cameraCargoLayer.height=height;
  }
  lastCameraCargoDraw=-Infinity;
  previewReady=true;
 }
 if(!overviewCargo||cameraCargoFrameDue(now)){
  cameraCargoContext.setTransform(cell,0,0,cell,0,0);
  cameraCargoContext.clearRect(0,0,state.w,state.h);
  drawOverviewCargo(0,0,state.w,state.h,now,cameraCargoContext);
  lastCameraCargoDraw=now;
 }
 ctx.drawImage(cameraPreview,0,0,state.w,state.h);
 ctx.drawImage(cameraCargoLayer,0,0,state.w,state.h);
}
function cameraCargoFrameDue(now){
 return now-lastCameraCargoDraw>=overviewFrameInterval-2;
}
function cameraGestureActive(now=performance.now()){
 return Boolean(pinch||(drag?.moved&&!drag.stroke)||now<wheelPreviewUntil);
}
function requestCameraPaint(){
 const {clientWidth:width,clientHeight:height}=board.parentElement;
 if(width&&height)view=cameraView(width,height);
 cameraPaintPending=true;
}
function buildOverviewCargo(now){
 const byColor=new Map();
 const active=visualTickActive()&&Number.isFinite(motionStart);
 function add(item,x,y,points){
  const color=goods[item][2];
  let markers=byColor.get(color);
  if(!markers){markers=[];byColor.set(color,markers);}
  markers.push({x,y,points});
 }
 for(const [pos,tile] of Object.entries(state.tiles)){
  const [x,y]=pos.split(',').map(Number);
  if(isTransport(tile)){
   const fallback=beltEntries.get(tile);
   for(const slot of cargoSlots(tile)){
    const item=cargoAt(tile,slot),points=[];
    const moves=active&&((incomingCargo.get(tile)??[]).some(a=>a.targetSlot===slot)||queueShifts.get(tile)?.[slot]!==undefined);
    const samples=moves?overviewSamples:0;
    const collect=(_item,px,py)=>points.push(x+px,y+py);
    for(let step=0;step<=samples;step++){
     const time=moves?motionStart+factoryInterval*step/overviewSamples:active?motionStart+factoryInterval:now;
     if(tile.kind==='splitter')drawSplitterCargo(tile,time,slot,collect);
     else drawBeltCargo(tile,time,slot,fallback,collect);
    }
    add(item,x,y,points);
   }
  }else if(tile.item){
   const [exitX,exitY]=portPoint(tile.dir,parkReach);
   const points=[x+exitX,y+exitY];
   if(active&&activeTiles.has(tile)){
    points.length=0;
    for(let i=0;i<=overviewSamples;i++){
     const progress=smoothMove((i/overviewSamples-.55)/.45);
     points.push(x+mix(.5,exitX,progress),y+mix(.55,exitY,progress));
    }
   }
   add(tile.item,x,y,points);
  }
 }
 return byColor;
}
function drawOverviewCargo(firstX,firstY,lastX,lastY,now,context=ctx){
 overviewCargo??=buildOverviewCargo(now);
 const elapsed=now-motionStart;
 const sample=Math.min(1,Math.max(0,elapsed/factoryInterval))*overviewSamples;
 const step=Math.min(overviewSamples-1,Math.floor(sample));
 const fraction=sample-step;
 const index=2*step;
 for(const [color,markers] of overviewCargo){
  context.beginPath();
  for(const {x,y,points} of markers){
   // A travelling piece can start inside its previous cell.
   if(x<firstX-1||x>lastX||y<firstY-1||y>lastY)continue;
   const px=points.length===2?points[0]:mix(points[index],points[index+2],fraction);
   const py=points.length===2?points[1]:mix(points[index+1],points[index+3],fraction);
   context.rect(px-.14,py-.14,.28,.28);
  }
  context.fillStyle=color;
  context.fill();
 }
}
function draw(preview=cameraGestureActive()){
 const {clientWidth:width,clientHeight:height}=board.parentElement;
 if(!width||!height)return;
 const dpr=Math.min(window.devicePixelRatio||1,2);
 const pixelsWide=Math.round(width*dpr), pixelsHigh=Math.round(height*dpr);
 if(board.width!==pixelsWide||board.height!==pixelsHigh){
  board.width=pixelsWide;board.height=pixelsHigh;
 }
 if(camera.zoom===null)camera.zoom=Math.min(5,Math.max(1,(width/state.w)/(height/state.h)));
 view=cameraView(width,height);
 ctx.setTransform(1,0,0,1,0,0);
 ctx.clearRect(0,0,board.width,board.height);
 ctx.setTransform(view.cell*dpr,0,0,view.cell*dpr,view.left*dpr,view.top*dpr);
 const now=performance.now();
 cameraPaintPending=false;
 if(preview&&view.cell<overviewCellSize){
  drawCameraPreview(now);
  return;
 }
 previewReady=false;
 const visibleTiles=[];
 const firstX=Math.max(0,Math.floor(-view.left/view.cell));
 const lastX=Math.min(state.w,Math.ceil((width-view.left)/view.cell));
 const firstY=Math.max(0,Math.floor(-view.top/view.cell));
 const lastY=Math.min(state.h,Math.ceil((height-view.top)/view.cell));
 if(view.cell<overviewCellSize){
  drawOverviewBackground(firstX,firstY,lastX,lastY,now,dpr);
  ctx.save();
  ctx.setTransform(1,0,0,1,0,0);
  ctx.drawImage(overviewBackground,0,0);
  ctx.restore();
  drawOverviewCargo(firstX,firstY,lastX,lastY,now);
  drawFieldStroke();
  lastOverviewDraw=now;
  return;
 }
 drawFloor(firstX,firstY,lastX-firstX,lastY-firstY);
 for(let y=firstY;y<lastY;y++)for(let x=firstX;x<lastX;x++){
  const position=key(x,y),tile=state.tiles[position];
  if(!tile)continue;
  ctx.save();ctx.translate(x,y);
  const phase=machinePhase(tile,now);
  const entry=isTube(tile)?guessedBeltEntry(x,y,tile):null;
  const inlets=tile.kind==='merger'?mergerInputs(tile.dir,tile.mergeOffset):
   isTube(tile)?visibleBeltTracks(x,y,tile):null;
  visibleTiles.push({x,y,tile,phase,entry,inlets});
  if(tile.kind!=='belt'){
   machineBed(tile.kind,ctx,tileLamp(position,tile,now,phase));
  }
  if(isTube(tile)){for(const inlet of inlets)drawTube(inlet,tile.dir);}
  else if(tile.kind==='splitter')drawSplitter(tile.dir,ctx,tile.splitOffset);
  else if(tile.kind==='merger')drawMerger(tile.dir,ctx,inlets);
  else drawMachine(tile.kind,tile.dir,ctx,phase);
  ctx.restore();
 }
 for(const {x,y,tile,phase,entry} of visibleTiles){
  ctx.save();ctx.translate(x,y);
  if(isTransport(tile)){
   for(const slot of cargoSlots(tile)){
    if(tile.kind==='splitter')drawSplitterCargo(tile,now,slot);
    else drawBeltCargo(tile,now,slot,entry);
   }
  }else drawMachineChamber(tile,now,phase);
  ctx.restore();
 }
 for(const {x,y,tile,inlets} of visibleTiles){
  ctx.save();ctx.translate(x,y);
  if(isTube(tile)||tile.kind==='merger'){
   for(const inlet of inlets)drawTubeGlass(inlet,tile.dir);
   if(tile.kind==='meter')drawMeterDisplay(meterReadings.get(tile)?.rate??null);
  }else if(tile.kind==='splitter')disc(.5,.5,.162,'#a5f4ff16');
  else drawMachineArrivals(tile,now-motionStart);
  ctx.restore();
 }
 drawFieldStroke();
}

function productIcon(id){
 const sprite=document.createElement('canvas');
 sprite.width=92;sprite.height=56;
 sprite.setAttribute('aria-hidden','true');
 const context=sprite.getContext('2d');
 context.setTransform(132,0,0,132,46,28);
 drawProduct(id,context);
 return sprite;
}
const orderCards=new Map();
for(const [id,[quantity,bonus]] of Object.entries(contracts)){
 const card=document.createElement('li');
 card.className='order-card';
 const summary=document.createElement('span');
 const name=document.createElement('strong');
 name.textContent=goods[id][0];
 const progress=document.createElement('progress');
 progress.max=quantity;
 progress.setAttribute('aria-label',goods[id][0]);
 const meta=document.createElement('span');
 meta.className='order-meta';
 const count=document.createElement('span');
 const reward=document.createElement('span');
 reward.className='order-reward';
 reward.textContent='+'+bonus+' ₽';
 meta.append(count,reward);
 summary.append(name,progress,meta);
 const button=document.createElement('button');
 button.type='button';
 button.className='order-card-button';
 button.setAttribute('aria-expanded','false');
 button.append(productIcon(id),summary);
 button.onclick=()=>toggleInlineRecipe(card,button,[id],placeFromOrder);
 card.append(button);
 $('order-cards').append(card);
 orderCards.set(id,{card,progress,count});
}
function productTile({id,quantity,role,onInspect,expandable=false,onBufferCounter}){
 const part=document.createElement('li');
 part.className=role==='Выход'?'ingredient output':'ingredient';
 const content=[];
 if(role){
  const label=document.createElement('span');
  label.className='product-role';
  label.textContent=role;
  content.push(label);
 }
 const name=document.createElement('span');
 name.textContent=goods[id][0];
 const count=document.createElement('span');
 count.className='ingredient-count';
 count.textContent='×'+quantity;
 const caption=document.createElement('div');
 caption.className='ingredient-caption';
 caption.append(name,count);
 content.push(productIcon(id),caption);
 if(onInspect){
  part.classList.add('inspectable');
  const button=document.createElement('button');
  button.type='button';
  button.className='ingredient-link';
  button.dataset.ingredient=id;
  button.setAttribute('aria-label',(role?role+': ':'')+goods[id][0]+', '+quantity+' шт. Показать рецепт');
  button.append(...content);
  if(expandable)button.setAttribute('aria-expanded','false');
  button.onclick=()=>onInspect(id,part,button);
  part.append(button);
  if(onBufferCounter){
   count.classList.add('buffer-count');
   onBufferCounter(id,{count,button,quantity});
  }
 }else part.append(...content);
 return part;
}
let recipeTreeVisited=false;
let placementRecipe=null;
let recipeBookmark=null;
let editingMachine=null;
let inspectedPosition=null;
let demolitionArmed=false;
const productionTools=Object.fromEntries(Object.entries(kinds).filter(([,kind])=>kind.out).map(([id,kind])=>[kind.out,id]));
const recipePlacementLabels={
 assembly:'Поставить сборщик',
 press:'Поставить пресс',
 coil:'Поставить намотчик',
 iron:'Поставить добычу железа',
 copper:'Поставить добычу меди'
};
function rememberConstruction(){
 return {root:selectedRecipe,nodes:[...$('ingredients').children],branches:[...$('construction-branches').children],visited:recipeTreeVisited};
}
function startRecipePlacement(id,bookmark){
 const nextTool=Object.hasOwn(recipes,id)?'assembly':productionTools[id];
 if(!nextTool||editingMachine)return;
 recipeBookmark=bookmark;
 placementRecipe=nextTool==='assembly'?id:null;
 tool=nextTool;
 notice='';
 renderToolDetails();
 render();
 setPanel(false);
 closeInspector();
}
function recipeInfo(id,onInspect,expandable=false){
 const sourceTool=productionTools[id];
 const source=kinds[sourceTool];
 const recipe=recipes[id]??source;
 const parts=Object.entries(recipe.needs||{}).map(([id,quantity])=>productTile({id,quantity,onInspect,expandable}));
 const description=source?(source.needs?source.name+' производит эту деталь.':source.name+' добывает сырьё напрямую.'):'';
 return {parts,description,fee:recipe.fee,placementTool:sourceTool||'assembly'};
}
function placeFromConstruction(path){
 startRecipePlacement(path.at(-1),rememberConstruction());
}
function renderComposition(nodes,branches=[]){
 const info=recipeInfo(selectedRecipe,(id,part,button)=>{
  recipeTreeVisited=true;
  toggleInlineRecipe(part,button,[id],placeFromConstruction);
 },true);
 $('ingredients').replaceChildren(...(nodes??info.parts));
 $('construction-branches').replaceChildren(...branches);
 $('recipe-fee').textContent=info.fee+' ₽/шт.';
}
function demolitionIcon(refund=false){
 const sprite=document.createElement('canvas');
 sprite.width=92;sprite.height=56;
 sprite.setAttribute('aria-hidden','true');
 const context=sprite.getContext('2d');
 if(refund){
  disc(46,29,22,'#4e3820',context);
  disc(44,27,21,'#ae763c',context);
  disc(43,25,17,'#ffd37f',context);
  disc(43,25,13,'#e7aa56',context);
  context.fillStyle='#624420';context.font='bold 23px system-ui,sans-serif';
  context.textAlign='center';context.textBaseline='middle';
  context.fillText('₽',43,25);
 }else{
  metal(16,8,53,40,['#8b9b9d','#506065','#263238'],context);
  rectangle(21,13,43,30,'#273339',context);
  rectangle(29,20,26,17,'#718485',context);
  for(let x=32;x<54;x+=5)rectangle(x,22,2,12,'#a0b0aa',context);
  disc(68,37,16,'#583228',context);
  disc(68,36,13,'#c97056',context);
  rectangle(61,34,14,4,'#ffe8d9',context);
 }
 return sprite;
}
function toolIcon(id){
 const sprite=id==='erase'?demolitionIcon():document.createElement('canvas');
 sprite.className='tool-mark';
 sprite.setAttribute('aria-hidden','true');
 if(id==='erase')return sprite;
 sprite.width=76;sprite.height=60;
 const context=sprite.getContext('2d');
 context.setTransform(58,0,0,58,9,1);
 if(id!=='belt')machineBed(id,context);
 drawMachine(id,0,context);
 return sprite;
}
function demolitionTiles(){
 const machine=document.createElement('li');
 machine.className='ingredient';
 const machineLabel=document.createElement('span');
 machineLabel.textContent='Снять станок';
 machine.append(demolitionIcon(),machineLabel);
 const refund=document.createElement('li');
 refund.className='ingredient refund';
 const label=document.createElement('span');
 label.className='ingredient-count';
 label.textContent='60% цены';
 refund.append(demolitionIcon(true),label);
 return [machine,flowArrow(),refund];
}
function flowArrow(){
 const arrow=document.createElement('li');
 arrow.className='flow-arrow';
 arrow.setAttribute('aria-hidden','true');
 arrow.textContent='→';
 return arrow;
}
const toolActions={
 belt:['До 4 деталей за такт','Перевозит детали в направлении стрелки.'],
 splitter:['До 4 деталей за такт','Подаёт до четырёх деталей за такт по очереди в два выхода. Если один занят, использует свободный.'],
 meter:['До 4 деталей за такт','Измеряет поток деталей, прошедших через выход.'],
 merger:['До 4 деталей за такт','Соединяет два входа в общий поток до четырёх деталей за такт.'],
 ship:['','Продаёт поступающие детали и засчитывает подходящие отгрузки в заказ.'],
 erase:['','']
};
function machineProducts(specification,onInspect,onBufferCounter){
 const products=Object.entries(specification.needs||{}).map(([id,quantity])=>productTile({id,quantity,role:'Вход',onInspect,expandable:Boolean(onInspect),onBufferCounter}));
 if(products.length&&!onInspect)products.push(flowArrow());
 if(specification.out)products.push(productTile({id:specification.out,quantity:1,role:'Выход',onInspect,expandable:Boolean(onInspect)}));
 return products;
}
const inlineBranches=new WeakMap();
let inlineRecipeId=0;
function setInlineRecipeOpen(part,branch,open){
 branch.hidden=!open;
 part.classList.toggle('expanded',open);
 part.firstElementChild.setAttribute('aria-expanded',String(open));
}
function toggleInlineRecipe(part,button,path,onPlace){
 const panel=part.closest(".panel, #order-panel");
 const scrollTop=panel?.scrollTop;
 const list=part.parentElement;
 let branch=inlineBranches.get(part);
 const open=!branch||branch.hidden;
 if(open){
  for(const sibling of list.children){
   if(sibling===part)continue;
   const siblingBranch=inlineBranches.get(sibling);
   if(siblingBranch&&!siblingBranch.hidden)setInlineRecipeOpen(sibling,siblingBranch,false);
  }
 }
 if(!branch){
  branch=createInlineRecipe(path,onPlace);
  inlineBranches.set(part,branch);
  list.nextElementSibling.append(branch);
  button.setAttribute('aria-controls',branch.id);
 }
 setInlineRecipeOpen(part,branch,open);
 if(panel)panel.scrollTop=scrollTop;
}
function createInlineRecipe(path,onPlace){
 const id=path.at(-1);
 const info=recipeInfo(id,(next,part,button)=>toggleInlineRecipe(part,button,[...path,next],onPlace),true);
 const branch=document.createElement('section');
 branch.className='inline-recipe';
 branch.id='inline-recipe-'+(++inlineRecipeId);
 branch.setAttribute('aria-label','Рецепт: '+goods[id][0]);
 const header=document.createElement('div');
 header.className='inline-recipe-header';
 const title=document.createElement('strong');
 title.textContent=goods[id][0];
 const fee=document.createElement('span');
 fee.className='inline-recipe-fee';
 fee.textContent=info.fee+' ₽/шт.';
 header.append(title,fee);
 branch.append(header);
 if(info.description){
  const description=document.createElement('p');
  description.className='inline-recipe-source';
  description.textContent=info.description;
  branch.append(description);
 }
 const ingredients=document.createElement('ul');
 ingredients.className='ingredients';
 ingredients.append(...info.parts);
 const branches=document.createElement('div');
 branches.className='inline-branches';
 branch.append(ingredients,branches);
 const place=document.createElement('button');
 place.type='button';
 place.className='inline-recipe-place';
 place.textContent=recipePlacementLabels[info.placementTool];
 place.onclick=()=>onPlace(path);
 branch.append(place);
 return branch;
}
function placeFromOrder(path){
 const product=path[0];
 const assembled=Object.hasOwn(recipes,product);
 const root=assembled?product:Object.keys(recipes).find(id=>Object.hasOwn(recipes[id].needs,product));
 const bookmark=root?{root,path:assembled?path.slice(1):path}:rememberConstruction();
 setOrderPanel(false);
 startRecipePlacement(path.at(-1),bookmark);
}
function placeFromInspector(path){
 const tile=state.tiles[inspectedPosition];
 if(!tile)return;
 const output=spec(tile).out;
 let root=tile.recipe;
 const steps=[...path];
 if(tile.kind!=='assembly'){
  if(output!==steps[0])steps.unshift(output);
  if(steps[0]==='ore')steps.unshift('plate');
  if(steps[0]==='copper')steps.unshift('coil');
  root=Object.keys(recipes).find(id=>Object.hasOwn(recipes[id].needs,steps[0]));
 }else if(steps[0]===root)steps.shift();
 const bookmark=root?{root,path:steps}:rememberConstruction();
 startRecipePlacement(path.at(-1),bookmark);
}
function openConstructionPath(path){
 let list=$('ingredients');
 for(const [index,id] of path.entries()){
  const part=[...list.children].find(node=>node.firstElementChild?.dataset.ingredient===id);
  if(!part)break;
  const branchPath=path.slice(0,index+1);
  toggleInlineRecipe(part,part.firstElementChild,branchPath,placeFromConstruction);
  list=inlineBranches.get(part).querySelector('.ingredients');
  recipeTreeVisited=true;
 }
}
const inspectorInputs=new Map();
function updateInspectorInputs(){
 const tile=state.tiles[inspectedPosition];
 if(!tile)return;
 $('meter-stats').hidden=tile.kind!=='meter';
 if(tile.kind==='meter'){
  const rate=meterReadings.get(tile)?.rate;
  $('meter-rate').textContent=rate==null?'—':rate+' дет./мин';
 }
 const [title,detail,tone]=machineStatus(inspectedPosition,tile);
 $('inspector-state').dataset.tone=tone;
 if($('inspector-state-title').textContent!==title)$('inspector-state-title').textContent=title;
 if($('inspector-state-detail').textContent!==detail)$('inspector-state-detail').textContent=detail;
 for(const [id,{count,button,quantity}] of inspectorInputs){
  const received=tile.buffer[id]??0;
  const text=received+'/'+quantity;
  if(count.textContent===text)continue;
  count.textContent=text;
  count.dataset.ready=String(received>=quantity);
  button.setAttribute('aria-label','Вход: '+goods[id][0]+'. В буфере '+received+' из '+quantity+'. Показать рецепт');
 }
}
function junctionPreview(kind,dir,offset){
 const sprite=document.createElement('canvas');
 sprite.width=104;sprite.height=104;
 sprite.setAttribute('aria-hidden','true');
 const context=sprite.getContext('2d');
 context.setTransform(88,0,0,88,8,8);
 machineBed(kind,context);
 if(kind==='splitter')drawSplitter(dir,context,offset);
 else drawMerger(dir,context,mergerInputs(dir,offset));
 return sprite;
}
function junctionControls(container,configuration,choose){
 container.hidden=!configuration;
 if(!configuration)return;
 const {kind,dir,offset:selectedOffset}=configuration;
 const layout=kind+':'+dir+':'+selectedOffset;
 if(container.dataset.layout===layout)return;
 container.dataset.layout=layout;
 const merging=kind==='merger';
 const heading=document.createElement('strong');
 heading.textContent=merging?'Пара входов':'Пара выходов';
 const options=document.createElement('div');
 options.className='junction-options';
 const directions=['справа','снизу','слева','сверху'];
 const exits=['вправо','вниз','влево','вверх'];
 for(const offset of junctionOffsets){
  const button=document.createElement('button');
  button.type='button';
  button.dataset.offset=String(offset);
  const [first,second]=merging?mergerInputs(dir,offset):splitterOutputs(dir,offset);
  button.append(junctionPreview(kind,dir,offset));
  const label=merging?'Входы '+directions[first]+' и '+directions[second]:
   'Первый выход '+exits[first]+', второй '+exits[second];
  button.setAttribute('aria-label',label);
  button.setAttribute('aria-pressed',String(selectedOffset===offset));
  button.onclick=()=>choose(offset);
  options.append(button);
 }
 container.replaceChildren(heading,options);
}
function junctionSetting(kind){
 if(kind==='merger')return 'mergeOffset';
 if(kind==='splitter')return 'splitOffset';
 return null;
}
function applyInstalledJunction(offset){
 const tile=state.tiles[inspectedPosition];
 const setting=junctionSetting(tile?.kind);
 if(!setting)return;
 tile[setting]=offset;
 save();
 render();
}
function updateJunctionControls(){
 const construction=junctionSetting(tool)?{kind:tool,dir:direction,offset:junctionDrafts[tool]}:null;
 junctionControls($('construction-junction'),construction,offset=>{
  junctionDrafts[tool]=offset;
  render();
 });
 const installed=state.tiles[inspectedPosition];
 const setting=junctionSetting(installed?.kind);
 junctionControls($('inspector-junction'),setting?{kind:installed.kind,dir:installed.dir,offset:installed[setting]}:null,applyInstalledJunction);
}
function turnLabel(tile){
 return tile.kind==='splitter'?'Повернуть разветвитель':tile.kind==='merger'?'Повернуть сливатель':'Повернуть выход '+arrows[tile.dir];
}
function showInspector(position){
 const tile=state.tiles[position];
 if(!tile)return;
 setPanel(false);
 setOrderPanel(false);
 setGamePanel(false);
 inspectedPosition=position;
 const details=spec(tile);
 $('inspector-title').textContent=kinds[tile.kind].name+(tile.kind==='assembly'?' · '+goods[tile.recipe][0]:'');
 $('inspector-action').textContent=toolActions[tile.kind]?.[1]??'Стоимость выпуска '+details.fee+' ₽/шт.';
 $('inspector-branches').replaceChildren();
 inspectorInputs.clear();
 const onInspect=(id,part,button)=>toggleInlineRecipe(part,button,[id],placeFromInspector);
 $('inspector-products').replaceChildren(...machineProducts(details,onInspect,(id,counter)=>inspectorInputs.set(id,counter)));
 updateInspectorInputs();
 $('inspector-turn').hidden=tile.kind==='ship';
 $('inspector-turn').textContent=turnLabel(tile);
 $('inspector-edit').hidden=tile.kind!=='assembly';
 $('inspector').hidden=false;
 updateJunctionControls();
}
function closeInspector(){
 inspectorInputs.clear();
 inspectedPosition=null;
 $('inspector').hidden=true;
}
$('inspector-close').onclick=closeInspector;
$('inspector-turn').onclick=()=>{
 const tile=state.tiles[inspectedPosition];
 if(!tile||tile.kind==='ship')return;
 tile.dir=(tile.dir+1)%4;
 if(tile.inlet===tile.dir)delete tile.inlet;
 $('inspector-turn').textContent=turnLabel(tile);
 save();
 render();
};
$('inspector-edit').onclick=()=>{
 const position=inspectedPosition;
 const tile=state.tiles[position];
 if(tile?.kind!=='assembly')return;
 setPanel(true);
 recipeBookmark=rememberConstruction();
 editingMachine=position;
 tool='assembly';
 selectRecipe(tile.recipe);
 renderToolDetails();
 render();
 $('recipe-settings').scrollIntoView({block:'nearest'});
};
function renderToolDetails(){
 const assembly=tool==='assembly';
 $('panel').toggleAttribute('data-editing',Boolean(editingMachine));
 $('recipe-settings').hidden=!assembly;
 $('machine-flow').hidden=assembly;
 if(assembly)return;
 const kind=kinds[tool];
 $('machine-title').textContent=kind.name;
 const [value,action]=toolActions[tool]||[kind.fee+' ₽/шт.',''];
 $('machine-value').textContent=value;
 $('machine-action').textContent=action;
 if(tool==='erase'){
  $('machine-products').replaceChildren(...demolitionTiles());
  return;
 }
 $('machine-products').replaceChildren(...machineProducts(kind));
}
function selectRecipe(id,nodes,branches){
 recipeTreeVisited=false;
 selectedRecipe=id;
 const group=recipes[id].group;
 for(const [index,tab] of recipeTabs.entries())tab.setAttribute('aria-pressed',String(index===group));
 for(const [recipe,card] of recipeButtons){
  card.hidden=recipes[recipe].group!==group;
  card.setAttribute('aria-pressed',String(recipe===id));
 }
 renderComposition(nodes,branches);
}
const recipeTabs=recipeGroups.map((name,group)=>{
 const tab=document.createElement('button');
 tab.type='button';
 tab.textContent=name;
 tab.onclick=()=>{
  if(recipes[selectedRecipe].group===group)return;
  selectRecipe(Object.keys(recipes).find(id=>recipes[id].group===group));
 };
 $('recipe-groups').append(tab);
 return tab;
});
const recipeButtons=new Map();
for(const id of Object.keys(recipes)){
 const button=document.createElement('button');
 button.type='button';
 const label=document.createElement('span');
 label.textContent=goods[id][0];
 button.className='recipe-card';
 button.append(productIcon(id),label);
 button.onclick=()=>selectRecipe(id);
 $('recipe-cards').append(button);
 recipeButtons.set(id,button);
}
selectRecipe(selectedRecipe);
for(const [id,kind] of Object.entries(kinds)){
 if(mapTools.includes(id))continue;
 const button=document.createElement('button');button.style.setProperty('--machine',kind.color);button.innerHTML='<strong>'+kind.name+'</strong><small>'+kind.cost+' ₽</small>';button.dataset.tool=id;
 button.prepend(toolIcon(id));
 button.onclick=()=>{
  if(editingMachine){
   editingMachine=null;
   restoreRecipeBookmark();
  }
  placementRecipe=null;tool=id;lastConstructionTool=id;notice='';renderToolDetails();render();
 };$('tools').append(button);
}
renderToolDetails();
function render(){
 overviewBackgroundKey=null;
 overviewCargo=null;
 updateJunctionControls();
 refreshStalledPositions();
 updateInspectorInputs();
 $('place-tool').textContent=editingMachine?'Применить чертёж':'Поставить на поле';
 $('cash').textContent=state.cash.toLocaleString('ru-RU')+' ₽';
 const stageIndex=currentOrderStage(state);
 const stage=orderStages[stageIndex];
 let completed=0;
 for(const [id,{card,progress,count}] of orderCards){
  const done=state.orderProgress[id]===contracts[id][0];
  if(done)completed++;
  card.hidden=done||!stage||!Object.hasOwn(stage.orders,id);
  const branch=inlineBranches.get(card);
  if(card.hidden&&branch&&!branch.hidden)setInlineRecipeOpen(card,branch,false);
  progress.value=state.orderProgress[id];
  count.textContent=state.orderProgress[id]+' / '+contracts[id][0];
 }
 $('order-total').textContent='Выполнено: '+completed+' / '+orderCards.size;
 $('order-stage').hidden=!stage;
 $('order-stage').textContent=stage?'Этап '+(stageIndex+1)+' из '+orderStages.length+' · '+stage.name:'';
 const nextStage=stage?orderStages[stageIndex+1]:null;
 $('order-next').hidden=!nextStage;
 $('order-next').textContent=nextStage?'Дальше — «'+nextStage.name+'». Выполни все заказы этапа, чтобы открыть следующий.':'';
 $('order-cards').hidden=!stage;
 $('orders-empty').hidden=Boolean(stage);
 $('rotate').textContent=(beltDrawing||demolitionArmed)?'Готово':kinds[tool].name+' '+(tool==='splitter'?'↻':arrows[direction]);$('rotate').setAttribute('aria-label',demolitionArmed?'Закончить демонтаж':beltDrawing?'Закончить рисование конвейера':tool==='splitter'?'Повернуть разветвитель':'Повернуть выход '+arrows[direction]);$('pause').textContent=running?'Пауза':'Продолжить';$('step').disabled=running||stepAnimating;
 $('yard-size').textContent=state.w+' × '+state.h+' клеток';
 $('expand').disabled=state.w>=maxYardWidth;$('expand').textContent=state.w>=maxYardWidth?'Максимум площади':'Расширить · '+(state.w*15)+' ₽';
 $('status').textContent=(notice||'Отгружено '+state.shipped+' · Последний такт '+(state.net>=0?'+':'')+state.net+' ₽')+(state.cash===0?' · Касса пуста':'')+(!storageWorks?' · Автосохранение недоступно, экспортируй JSON':'');
 for(const button of $('tools').children)button.setAttribute('aria-pressed',button.dataset.tool===tool);
 $('field-belt').setAttribute('aria-pressed',String(beltDrawing));
 $('field-erase').setAttribute('aria-pressed',String(demolitionArmed));
 if(cameraGestureActive())requestCameraPaint();
 else draw();
}
function restoreRecipeBookmark(){
 if(!recipeBookmark)return false;
 const {root,nodes,branches,visited,path}=recipeBookmark;
 recipeBookmark=null;
 tool='assembly';
 placementRecipe=null;
 selectRecipe(root,nodes,branches);
 recipeTreeVisited=Boolean(visited);
 if(path)openConstructionPath(path);
 renderToolDetails();
 render();
 return true;
}
function setPanel(open){
 let restored=false;
 if(open){
  if(beltDrawing||demolitionArmed){demolitionArmed=false;setBeltDrawing(false);render();}
  setOrderPanel(false);
  setGamePanel(false);
  closeInspector();
  demolitionArmed=false;
  restored=restoreRecipeBookmark();
  if(!restored){
   const selection=recipeTreeVisited?'assembly':mapTools.includes(tool)?lastConstructionTool:tool;
   if(selection!==tool){
    tool=selection;
    renderToolDetails();
    render();
   }
  }
  restored=restored||tool==='assembly';
 }else if(editingMachine){
  editingMachine=null;
  restoreRecipeBookmark();
 }
 $('panel').hidden=!open;
 $('panel-toggle').setAttribute('aria-expanded',String(open));
 $('panel-toggle').textContent=open?'Закрыть':'Строительство';
 if(restored)$('recipe-composition').scrollIntoView({block:'nearest'});
}
function setOrderPanel(open){
 if(open){setPanel(false);setGamePanel(false);closeInspector();}
 $('order-panel').hidden=!open;
 $('order-toggle').setAttribute('aria-expanded',String(open));
}
function setGamePanel(open){
 if(open){setPanel(false);setOrderPanel(false);closeInspector();}
 $('game-panel').hidden=!open;
 $('game-toggle').setAttribute('aria-expanded',String(open));
}
$('game-toggle').onclick=()=>setGamePanel($('game-panel').hidden);
$('panel-toggle').onclick=()=>setPanel($('panel').hidden);
$('order-toggle').onclick=()=>setOrderPanel($('order-panel').hidden);
function armFieldTool(id){
 placementRecipe=null;
 demolitionArmed=id==='erase';
 setBeltDrawing(id==='belt');
}
function toggleFieldTool(id){
 const alreadyActive=id==='belt'?beltDrawing:demolitionArmed;
 setPanel(false);
 setGamePanel(false);
 setOrderPanel(false);
 closeInspector();
 tool=id;
 notice='';
 armFieldTool(alreadyActive?null:id);
 renderToolDetails();
 render();
}
for(const id of mapTools){
 const shortcut=$('field-'+id);
 shortcut.prepend(toolIcon(id));
 shortcut.onclick=()=>toggleFieldTool(id);
}
$('place-tool').onclick=()=>{
 if(editingMachine){
  const position=editingMachine,tile=state.tiles[position];
  if(tile?.kind==='assembly'&&tile.recipe!==selectedRecipe){
   tile.recipe=selectedRecipe;tile.buffer={};tile.item=null;
   save();
  }
  setPanel(false);
  showInspector(position);
  return;
 }
 armFieldTool(null);
 setPanel(false);
 render();
};
function setCameraCenter(x,y){
 camera.x=Math.max(0,Math.min(1,x/state.w));
 camera.y=Math.max(0,Math.min(1,y/state.h));
}
function moveCamera(zoom,x,y,worldX,worldY){
 const {clientWidth:width,clientHeight:height}=board;
 camera.zoom=Math.max(1,Math.min(Math.max(5,90/Math.min(width/state.w,height/state.h)),zoom));
 const cell=Math.min(width/state.w,height/state.h)*camera.zoom;
 setCameraCenter(worldX+(width/2-x)/cell,worldY+(height/2-y)/cell);
 requestCameraPaint();
}
board.addEventListener('wheel',event=>{
 if(!view||drag||pinch||!event.deltaY)return;
 event.preventDefault();
 const {x,y}=point(event);
 const multiplier=event.deltaMode===1?16:event.deltaMode===2?160:1;
 const delta=Math.max(-180,Math.min(180,event.deltaY*multiplier));
 wheelPreviewUntil=performance.now()+120;
 moveCamera(camera.zoom*Math.exp(-delta/380),x,y,(x-view.left)/view.cell,(y-view.top)/view.cell);
},{passive:false});
function point(event){
 const rect=board.getBoundingClientRect();
 return {x:event.clientX-rect.left,y:event.clientY-rect.top};
}
function pair(){
 const [a,b]=fingers.values();
 return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,distance:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
}
function setBeltDrawing(enabled){
 beltDrawing=enabled;
 $('belt-draw-info').hidden=!(enabled||demolitionArmed);
 if(enabled||demolitionArmed)showStrokePrompt();
}
function showStrokePrompt(){
 showBeltDrawInfo(demolitionArmed?'Проведи по трубам':'Проведи по клеткам',false);
}
function showBeltDrawInfo(text,short){
 const output=$('belt-draw-info');
 output.textContent=text;
 output.dataset.short=String(short);
}
function fieldCell(p){
 const x=Math.floor((p.x-view.left)/view.cell),y=Math.floor((p.y-view.top)/view.cell);
 return x>=0&&x<state.w&&y>=0&&y<state.h?{x,y}:null;
}
function sameCell(a,b){return a?.x===b?.x&&a?.y===b?.y;}
function directionTo(from,to){
 return offsets.findIndex(([dx,dy])=>from.x+dx===to.x&&from.y+dy===to.y);
}
function beginFieldStroke(point){
 if(!(beltDrawing||demolitionArmed)||!$('panel').hidden||!$('inspector').hidden||
    !$('order-panel').hidden||!$('game-panel').hidden)return null;
 const cell=fieldCell(point);
 if(!cell)return null;
 if(demolitionArmed){
  const stroke={mode:'erase',last:cell,targets:new Map()};
  markBeltForRemoval(stroke,cell);
  return stroke;
 }
 const tile=state.tiles[key(cell.x,cell.y)];
 if(!tile||tile.kind==='belt')return {mode:'build',cells:[cell],anchor:null,terminal:null};
 if(tile.kind==='ship')return null;
 return {mode:'build',cells:[],anchor:{...cell,directions:outputDirections(tile)},terminal:null};
}
function* cellsBetween(start,destination){
 const deltaX=destination.x-start.x,deltaY=destination.y-start.y;
 const width=Math.abs(deltaX),height=Math.abs(deltaY);
 let x=start.x,y=start.y,stepsX=0,stepsY=0;
 while(stepsX<width||stepsY<height){
  const horizontal=stepsX<width&&(stepsY===height||(stepsX+.5)/width<=(stepsY+.5)/height);
  if(horizontal){x+=Math.sign(deltaX);stepsX++;}
  else{y+=Math.sign(deltaY);stepsY++;}
  yield {x,y};
 }
}
function markBeltForRemoval(stroke,cell){
 const position=key(cell.x,cell.y),tile=state.tiles[position];
 if(tile?.kind==='belt')stroke.targets.set(position,{...cell,tile});
}
function extendFieldStroke(stroke,destination){
 if(!destination)return;
 if(stroke.mode==='erase'){
  for(const next of cellsBetween(stroke.last,destination))markBeltForRemoval(stroke,next);
  stroke.last=destination;
  return;
 }
 const {cells,anchor}=stroke;
 const existing=cells.findIndex(cell=>sameCell(cell,destination));
 if(existing>=0){cells.length=existing+1;stroke.terminal=null;return;}
 if(stroke.terminal)return;
 for(const next of cellsBetween(cells.at(-1)??anchor,destination)){
  if(!cells.length&&anchor&&!anchor.directions.includes(directionTo(anchor,next)))return;
  const used=cells.findIndex(cell=>sameCell(cell,next));
  const tile=state.tiles[key(next.x,next.y)];
  if(tile&&tile.kind!=='belt'){stroke.terminal=next;return;}
  if(used>=0)cells.length=used+1;
  else cells.push(next);
 }
}
function finishDemolitionStroke(stroke){
 let count=0;
 for(const [position,{tile}] of stroke.targets){
  if(state.tiles[position]!==tile)continue;
  delete state.tiles[position];
  count++;
 }
 const refund=count*demolitionRefund('belt');
 state.cash+=refund;
 showBeltDrawInfo(count?'Удалено секций: '+count+' · +'+refund+' ₽':'Под свайпом нет труб',false);
 if(count)save();
}
function beltStrokePlan(stroke){
 return stroke.cells.map((cell,index)=>{
  const position=key(cell.x,cell.y),tile=state.tiles[position];
  const from=stroke.cells[index-1]??stroke.anchor;
  const to=stroke.cells[index+1]??stroke.terminal;
  const dir=to?directionTo(cell,to):tile?.dir??(from?directionTo(from,cell):direction);
  const inlet=from?directionTo(cell,from):tile?.inlet;
  const preview={kind:'belt',dir,inlet:inlet===dir?undefined:inlet};
  const entry=tubeInlet(cell.x,cell.y,preview);
  return {...cell,position,tile,dir,entry,inlet:preview.inlet};
 });
}
function beltStrokeCost(plan){return plan.filter(step=>!step.tile).length*kinds.belt.cost;}
function drawFieldStroke(){
 const stroke=drag?.stroke;
 if(!drag?.moved||!stroke)return;
 if(stroke.mode==='erase'){
  for(const {x,y} of stroke.targets.values()){
   rectangle(x+.025,y+.025,.95,.95,'#ff776b70');
   rectangle(x+.11,y+.43,.78,.14,'#ff9c8b');
  }
  return;
 }
 if(!stroke.cells.length)return;
 const plan=beltStrokePlan(stroke);
 const affordable=charge(state.cash,beltStrokeCost(plan)).ok;
 for(const step of plan){
  ctx.save();ctx.translate(step.x,step.y);
  rectangle(.025,.025,.95,.95,affordable?'#9bf2af45':'#ff776b58');
  ctx.globalAlpha=.82;
  drawTube(step.entry,step.dir);
  drawTubeGlass(step.entry,step.dir);
  ctx.restore();
 }
}
function finishBeltStroke(stroke){
 const plan=beltStrokePlan(stroke);
 if(!plan.length){showBeltDrawInfo('Начни со стороны выхода',false);return;}
 const price=beltStrokeCost(plan);
 const payment=charge(state.cash,price);
 if(!payment.ok){
  showBeltDrawInfo('На маршрут нужно '+price+' ₽',true);
  return;
 }
 state.cash=payment.cash;
 for(const step of plan){
  const tile=step.tile??machine('belt',step.dir);
  tile.dir=step.dir;
  if(step.inlet===undefined)delete tile.inlet;
  else tile.inlet=step.inlet;
  state.tiles[step.position]=tile;
 }
 showBeltDrawInfo(price?'Маршрут построен · '+price+' ₽':'Маршрут обновлён',false);
 save();
}
board.addEventListener('pointerdown',event=>{
 if(!view||event.button!==0||fingers.size>=2||(fingers.size&&event.pointerType!=='touch'))return;
 const p=point(event);
 fingers.set(event.pointerId,p);
 board.setPointerCapture(event.pointerId);
 if(fingers.size===2){
  const middle=pair();
  pinch={distance:middle.distance,zoom:camera.zoom,x:(middle.x-view.left)/view.cell,y:(middle.y-view.top)/view.cell};
  if(drag?.stroke)showStrokePrompt();
  drag=null;
  requestCameraPaint();
  return;
 }
 drag={id:event.pointerId,...p,moved:false,stroke:beginFieldStroke(p),
  centerX:(board.clientWidth/2-view.left)/view.cell,centerY:(board.clientHeight/2-view.top)/view.cell};
});
board.addEventListener('pointermove',event=>{
 if(!fingers.has(event.pointerId))return;
 const p=point(event);
 fingers.set(event.pointerId,p);
 if(pinch){
  const middle=pair();
  moveCamera(pinch.zoom*middle.distance/pinch.distance,middle.x,middle.y,pinch.x,pinch.y);
  return;
 }
 if(drag?.id!==event.pointerId)return;
 const dx=p.x-drag.x,dy=p.y-drag.y;
 if(!drag.moved&&Math.hypot(dx,dy)<7)return;
 drag.moved=true;
 if(drag.stroke){
  const stroke=drag.stroke;
  extendFieldStroke(stroke,fieldCell(p));
  if(stroke.mode==='erase'){
   const count=stroke.targets.size;
   showBeltDrawInfo('Выделено секций: '+count+' · +'+count*demolitionRefund('belt')+' ₽',false);
  }else{
   const price=beltStrokeCost(beltStrokePlan(stroke));
   showBeltDrawInfo(stroke.cells.length?'Маршрут · '+price+' ₽':'Начни со стороны выхода',!charge(state.cash,price).ok);
  }
  requestCameraPaint();
  return;
 }
 board.classList.add('dragging');
 setCameraCenter(drag.centerX-dx/view.cell,drag.centerY-dy/view.cell);
 requestCameraPaint();
});
function endPointer(event){
 if(!fingers.delete(event.pointerId))return false;
 const tapped=drag?.id===event.pointerId&&!drag.moved;
 const hadPreview=Boolean(drag?.moved&&drag.stroke);
 pinch=null;
 drag=null;
 board.classList.remove('dragging');
 if(hadPreview)showStrokePrompt();
 if(hadPreview||previewReady)requestCameraPaint();
 return tapped;
}
board.addEventListener('pointercancel',endPointer);
board.addEventListener('lostpointercapture',endPointer);
board.addEventListener('pointerup',event=>{
 if(drag?.id===event.pointerId&&drag.moved&&drag.stroke){
  const stroke=drag.stroke;
  extendFieldStroke(stroke,fieldCell(point(event)));
  endPointer(event);
  if(stroke.mode==='erase')finishDemolitionStroke(stroke);
  else finishBeltStroke(stroke);
  render();
  return;
 }
 if(!endPointer(event))return;
 if(!$('panel').hidden){setPanel(false);return;}
 if(!$('order-panel').hidden){setOrderPanel(false);return;}
 if(!$('game-panel').hidden){setGamePanel(false);return;}
 const wasInspecting=!$('inspector').hidden;
 if(wasInspecting)closeInspector();
 const rect=board.getBoundingClientRect();
 const x=Math.floor((event.clientX-rect.left-view.left)/view.cell);
 const y=Math.floor((event.clientY-rect.top-view.top)/view.cell);
 if(x<0||x>=state.w||y<0||y>=state.h)return;
 const pos=key(x,y),tile=state.tiles[pos];
 if(wasInspecting&&!tile)return;
 notice='';
 if(tool==='erase'&&demolitionArmed){
  if(tile){state.cash+=demolitionRefund(tile.kind);delete state.tiles[pos];}
 }else if(tile){
  showInspector(pos);
  return;
 }else if(tool==='erase')return;
 else{
  const payment=charge(state.cash,kinds[tool].cost);
  if(!payment.ok)notice='Не хватает денег на строительство';
  else{
   state.cash=payment.cash;
   const placed=machine(tool,direction,placementRecipe??selectedRecipe);
   const setting=junctionSetting(tool);
   if(setting)placed[setting]=junctionDrafts[tool];
   state.tiles[pos]=placed;
  }
 }
 save();render();
});
$('rotate').onclick=()=>{
 if(beltDrawing||demolitionArmed){demolitionArmed=false;setBeltDrawing(false);}
 else direction=(direction+1)%4;
 render();
};
function setProductionRunning(next){
 if(next===running)return;
 const now=performance.now();
 if(next){
  if(meterPauseStarted!==null)meterPausedTime+=now-meterPauseStarted;
  meterPauseStarted=null;
 }else{
  meterPauseStarted=now;
  activeTiles.clear();incomingCargo.clear();queueShifts.clear();hasActiveMachines=false;
 }
 stepAnimating=false;
 running=next;
}
$('pause').onclick=()=>{setProductionRunning(!running);render();};
$('step').onclick=()=>{
 if(running||stepAnimating)return;
 stepAnimating=true;
 tick();
};
$('help-open').onclick=()=>$('help-dialog').showModal();
let expandFeedbackTimer;
$('expand').onclick=()=>{
 const cost=yardExpansionCost(state.w);
 if(state.w>=maxYardWidth)return;
 const payment=charge(state.cash,cost);
 if(!payment.ok)notice='Не хватает денег на расширение';
 else{state.cash=payment.cash;state.w+=2;state.h++;notice='Площадка расширена';}
 $('expand-feedback').textContent=notice;
 clearTimeout(expandFeedbackTimer);
 expandFeedbackTimer=setTimeout(()=>{$('expand-feedback').textContent='';},2200);
 save();render();
};
$('reset').onclick=()=>{if(confirm('Удалить текущую фабрику и начать заново?')){state=fresh();stepAnimating=false;demolitionArmed=false;setBeltDrawing(false);activeTiles.clear();incomingCargo.clear();queueShifts.clear();hasActiveMachines=false;recipeBookmark=null;placementRecipe=null;editingMachine=null;demolitionArmed=false;closeInspector();notice='';save();render();}};
new ResizeObserver(()=>draw()).observe(board.parentElement);
window.addEventListener('resize',()=>draw());
$('export-save').onclick=()=>{
 const backup=serializeSave(state);
 const url=URL.createObjectURL(new Blob([backup],{type:'application/json'}));
 const link=document.createElement('a');
 link.href=url;
 link.download='litseyny-cekh-save.json';
 document.body.append(link);
 link.click();
 link.remove();
 setTimeout(()=>URL.revokeObjectURL(url),30000);
 $('save-status').textContent='Файл сохранения готов к скачиванию.';
};
$('import-save').onclick=()=>$('save-file').click();
$('save-file').onchange=async event=>{
 const input=event.target;
 const file=input.files?.[0];
 input.value='';
 if(!file)return;
 try{
  if(!saveWithinLimit(file.size))throw new Error('size');
  const next=parseSave(await file.text());
  if(!confirm('Заменить текущую фабрику сохранением из файла?'))return;
  state=next;
  stepAnimating=false;
  demolitionArmed=false;setBeltDrawing(false);
  activeTiles.clear();incomingCargo.clear();queueShifts.clear();hasActiveMachines=false;
  recipeBookmark=null;placementRecipe=null;editingMachine=null;demolitionArmed=false;closeInspector();
  setProductionRunning(false);
  notice='';
  save();
  $('save-status').textContent='Фабрика загружена. Нажми «Продолжить», чтобы запустить линию.';
  render();
 }catch{
  $('save-status').textContent='Не удалось прочитать сохранение. Выбери JSON, экспортированный из игры.';
 }
};
save();render();
let lastFrameMoving=false;
let lastOutputLampLit=false;
const fpsCounter=$('fps-counter');
let fpsStarted=null;
let fpsFrames=0;
document.addEventListener('visibilitychange',()=>{
 fpsStarted=null;
 fpsFrames=0;
 fpsCounter.textContent='— FPS';
});
function sampleFps(now){
 if(document.hidden)return;
 if(fpsStarted===null){fpsStarted=now;return;}
 fpsFrames++;
 const elapsed=now-fpsStarted;
 if(elapsed<1000)return;
 const label=Math.round(fpsFrames*1000/elapsed)+' FPS';
 if(fpsCounter.textContent!==label)fpsCounter.textContent=label;
 fpsStarted=now;
 fpsFrames=0;
}
function animate(now){
 sampleFps(now);
 const finishedStep=stepAnimating&&now-motionStart>=factoryInterval;
 if(finishedStep){
  stepAnimating=false;
  $('step').disabled=running;
 }
 const moving=visualTickActive()&&(hasActiveMachines||((incomingCargo.size>0||queueShifts.size>0)&&now-motionStart<factoryInterval));
 const blinkLit=hasOutputStall&&outputLampLit(now);
 const overview=Boolean(view&&view.cell<overviewCellSize);
 const timeToDrawOverview=performance.now()-lastOverviewDraw>=overviewFrameInterval-2;
 const animateFrame=moving&&(!overview||timeToDrawOverview);
 const preview=overview&&cameraGestureActive();
 const drawPreviewCargo=preview&&moving&&cameraCargoFrameDue(performance.now());
 if(cameraPaintPending||drawPreviewCargo||(!preview&&(previewReady||finishedStep||
    blinkLit!==lastOutputLampLit||animateFrame||(!moving&&lastFrameMoving))))draw(preview);
 lastFrameMoving=moving;
 lastOutputLampLit=blinkLit;
 requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
setInterval(()=>{if(running&&!document.hidden)tick();},factoryInterval);
setInterval(()=>refreshMeterRates(performance.now()),meterInterval);

const registration=navigator.serviceWorker?.register(new URL('../sw.js',import.meta.url));
registration?.catch(()=>{});
