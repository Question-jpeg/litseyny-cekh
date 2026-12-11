// Правила цеха без экрана и холста. Клиент в main.js вызывает эти же функции.
export const kinds={
 belt:{name:'Конвейер',code:'',cost:5,color:'#46554a'},
 splitter:{name:'Разветвитель',code:'',cost:20,color:'#526964'},
 merger:{name:'Сливатель',code:'',cost:20,color:'#576567'},
 meter:{name:'Расходомер',code:'',cost:15,color:'#466573'},
 iron:{name:'Добыча Fe',code:'Fe',cost:35,color:'#607485',out:'ore',fee:1},
 copper:{name:'Добыча Cu',code:'Cu',cost:40,color:'#915735',out:'copper',fee:1},
 press:{name:'Пресс',code:'Л',cost:55,color:'#405e73',out:'plate',needs:{ore:1},fee:2},
 coil:{name:'Намотчик',code:'К',cost:60,color:'#7d4934',out:'coil',needs:{copper:1},fee:2},
 assembly:{name:'Сборщик',code:'С',cost:95,color:'#5d4d7a'},
 ship:{name:'Отгрузка',code:'₽',cost:35,color:'#466647'},
 erase:{name:'Демонтаж',cost:0}
};
export const goods={
 ore:['Руда',2,'#a8c0d5'],copper:['Медь',2,'#fa9f69'],plate:['Лист',9,'#8acfff'],coil:['Катушка',10,'#ff9e71']
};
export const recipeGroups=['Материалы','Механика','Двигатели','Транспорт','Авиация'];
export const recipes={
 steel:{name:"Сталь",group:0,needs:{"plate":3},fee:4},
 wire:{name:"Обмотка",group:0,needs:{"coil":2},fee:4},
 shaft:{name:"Вал",group:1,needs:{"steel":1},fee:3},
 bearing:{name:"Подшипник",group:1,needs:{"steel":1},fee:4},
 gear:{name:"Шестерня",group:1,needs:{"steel":1},fee:4},
 housing:{name:"Корпус узла",group:1,needs:{"steel":2},fee:5},
 axle:{name:"Ось",group:1,needs:{"shaft":1,"bearing":2},fee:5},
 gearbox:{name:"Редуктор",group:1,needs:{"housing":1,"gear":3,"bearing":2},fee:12},
 harness:{name:"Проводка",group:0,needs:{"coil":3,"plate":1},fee:5},
 stator:{name:"Статор",group:2,needs:{"housing":1,"wire":2},fee:8},
 rotor:{name:"Ротор мотора",group:2,needs:{"shaft":1,"bearing":2,"wire":1},fee:8},
 motor:{name:"Электромотор",group:2,needs:{"stator":1,"rotor":1,"harness":1},fee:14},
 injector:{name:"Форсунки",group:2,needs:{"shaft":1,"steel":1,"harness":1},fee:10},
 compressor:{name:"Компрессор",group:2,needs:{"shaft":1,"bearing":2,"blade":3},fee:16},
 combustor:{name:"Камера сгорания",group:2,needs:{"housing":2,"injector":2,"steel":2},fee:18},
 turbine:{name:"Турбовальный двигатель",group:2,needs:{"compressor":1,"combustor":1,"rotor":1},fee:35},
 suspension:{name:"Подвеска",group:3,needs:{"axle":2,"bearing":2,"steel":2},fee:12},
 chassis:{name:"Шасси",group:3,needs:{"suspension":1,"gearbox":1,"steel":4},fee:25},
 cabin:{name:"Кабина",group:3,needs:{"steel":3,"housing":1,"harness":1},fee:20},
 truck:{name:"Самосвал",group:3,needs:{"chassis":1,"motor":2,"steel":6},fee:40},
 car:{name:"Автомобиль",group:3,needs:{"chassis":1,"motor":1,"cabin":1},fee:38},
 blade:{name:"Лопасть",group:4,needs:{"plate":2,"steel":1},fee:9},
 hub:{name:"Втулка ротора",group:4,needs:{"housing":1,"shaft":1,"bearing":2},fee:13},
 mainRotor:{name:"Несущий винт",group:4,needs:{"blade":4,"hub":1,"gearbox":1},fee:25},
 tailRotor:{name:"Хвостовой винт",group:4,needs:{"blade":2,"hub":1,"harness":1},fee:19},
 controller:{name:"Блок управления",group:4,needs:{"harness":2,"coil":2,"housing":1},fee:15},
 avionics:{name:"Авионика",group:4,needs:{"controller":2,"harness":3,"motor":1},fee:27},
 frame:{name:"Каркас",group:4,needs:{"steel":8,"plate":6,"housing":2},fee:29},
 landing:{name:"Посадочное шасси",group:4,needs:{"suspension":2,"steel":3},fee:22},
 airframe:{name:"Фюзеляж",group:4,needs:{"frame":1,"cabin":2,"landing":1},fee:42},
 flightKit:{name:"Лётный комплект",group:4,needs:{"mainRotor":1,"tailRotor":1,"avionics":1},fee:48},
 heli:{name:"Вертолёт",group:4,needs:{"airframe":1,"flightKit":1,"turbine":2},fee:95}
};
const groupColors=['#8acfff','#b0e0bf','#d2abff','#ffd266','#a7f2da'];
function materialCost(id){
 if(id==='plate'||id==='coil')return 3;
 const {needs,fee}=recipes[id];
 return fee+Object.entries(needs).reduce((sum,[part,count])=>sum+materialCost(part)*count,0);
}
for(const [id,{name,group}] of Object.entries(recipes)){
 goods[id]=[name,Math.ceil(materialCost(id)*1.65),groupColors[group]];
}
export const orderStages=[
 {name:'Листы и катушки',orders:{plate:[8,85],coil:[8,90]}},
 {name:'Базовые компоненты',orders:{steel:[6,135],wire:[6,115],shaft:[4,105]}},
 {name:'Узлы и двигатели',orders:{axle:[6,175],motor:[6,570]}},
 {name:'Наземный транспорт',orders:{truck:[4,1800],car:[4,1900]}},
 {name:'Авиационные узлы',orders:{turbine:[1,2600],airframe:[1,2800]}},
 {name:'Вертолёт',orders:{heli:[3,18000]}}
];
export const contracts=Object.assign({},...orderStages.map(stage=>stage.orders));
export const maxYardWidth=192;
export const arrows=['→','↓','←','↑'], offsets=[[1,0],[0,1],[-1,0],[0,-1]];
export const junctionOffsets=[1,3,2];
export const cargoSlotKeys=['item','secondItem','thirdItem','fourthItem'];
export const key=(x,y)=>x+','+y;
export function machine(kind,dir=0,recipe='motor'){
 const tile={kind,dir,recipe,buffer:{},item:null};
 if(isTransport(tile)){
  for(const key of cargoSlotKeys.slice(1))tile[key]=null;
 }
 if(kind==='splitter'){tile.nextBranch=0;tile.splitOffset=1;}
 if(kind==='merger')tile.mergeOffset=1;
 return tile;
}
export function emptyOrderProgress(){
 return Object.fromEntries(Object.keys(contracts).map(id=>[id,0]));
}
export function fresh(){
 const w=10,h=8;
 const tiles={
  [key(0,0)]:machine('iron'),
  [key(0,h-1)]:machine('copper'),
  [key(w-1,0)]:machine('ship'),
  [key(w-1,h-1)]:machine('ship')
 };
 return {recipeVersion:2,splitterLayoutVersion:2,cash:460,w,h,tiles,orderProgress:emptyOrderProgress(),cycles:0,shipped:0,net:0};
}
const validInt=(value,min,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(value)&&value>=min&&value<=max;
export function parseSave(text){
 const value=JSON.parse(text);
 const s=value?.format==='foundry-save'&&value.version===1?value.state:value;
 if(!s||!validInt(s.w,10,maxYardWidth)||s.w%2||s.h!==8+(s.w-10)/2||
    !['cash','cycles','shipped'].every(key=>validInt(s[key],0))||!Number.isSafeInteger(s.net)||
    !s.tiles||typeof s.tiles!=='object'||Array.isArray(s.tiles))throw new Error('save');
 const orderProgress=emptyOrderProgress();
 if(Object.hasOwn(s,'orderProgress')){
  const stored=s.orderProgress;
  if(!stored||typeof stored!=='object'||Array.isArray(stored))throw new Error('orders');
  for(const [id,count] of Object.entries(stored)){
   if(!Object.hasOwn(contracts,id)||!validInt(count,0,contracts[id][0]))throw new Error('orders');
   orderProgress[id]=count;
  }
 }else{
  if(!Object.hasOwn(contracts,s.order)||!validInt(s.count,0,contracts[s.order][0]-1))throw new Error('orders');
  orderProgress[s.order]=s.count;
 }
 const oldSplitterLayout=!Object.hasOwn(s,'splitterLayoutVersion');
 if(!oldSplitterLayout&&s.splitterLayoutVersion!==2)throw new Error('splitter layout');
 const legacyRecipes=!Object.hasOwn(s,'recipeVersion');
 if(!legacyRecipes&&s.recipeVersion!==2)throw new Error('recipes');
 for(const [position,tile] of Object.entries(s.tiles)){
  const [x,y]=position.split(',').map(Number);
  if(position!==key(x,y)||!validInt(x,0,s.w-1)||!validInt(y,0,s.h-1)||!tile||
     !Object.hasOwn(kinds,tile.kind)||tile.kind==='erase'||!validInt(tile.dir,0,3)||
     !Object.hasOwn(recipes,tile.recipe)||!tile.buffer||typeof tile.buffer!=='object'||Array.isArray(tile.buffer))throw new Error('tile');
  const {out,needs={}}=spec(tile);
  if(tile.kind==='splitter'){
   if(!Object.hasOwn(tile,'splitOffset'))tile.splitOffset=1;
   if(!validInt(tile.nextBranch,0,1)||!validInt(tile.splitOffset,1,3))throw new Error('splitter');
   if(oldSplitterLayout&&tile.splitOffset===2)tile.dir=(tile.dir+1)%4;
  }
  if(Object.hasOwn(tile,'inlet')&&(!isTube(tile)||!validInt(tile.inlet,0,3)||tile.inlet===tile.dir))throw new Error('inlet');
  if(tile.kind==='merger'&&Object.hasOwn(tile,'mergeOffset')&&!validInt(tile.mergeOffset,1,3))throw new Error('merger');
  if(tile.item!==null&&(!Object.hasOwn(goods,tile.item)||(!isTransport(tile)&&tile.item!==out)))throw new Error('item');
  for(const key of cargoSlotKeys.slice(1)){
   if(isTransport(tile)){
    if(!Object.hasOwn(tile,key))tile[key]=null;
    if(tile[key]!==null&&!Object.hasOwn(goods,tile[key]))throw new Error('transport cargo');
   }else if(tile[key]!=null)throw new Error('cargo slot');
  }
  for(const [item,count] of Object.entries(tile.buffer)){
   if(legacyRecipes&&tile.kind==='assembly'){
    if(!Object.hasOwn(goods,item)||!validInt(count,0,8))throw new Error('buffer');
    if(Object.hasOwn(needs,item))tile.buffer[item]=Math.min(count,2*needs[item]);
    else delete tile.buffer[item];
   }else if(!Object.hasOwn(needs,item)||!validInt(count,0,2*needs[item]))throw new Error('buffer');
  }
 }
 for(const [position,tile] of Object.entries(s.tiles)){
  if(tile.kind!=='merger'||Object.hasOwn(tile,'mergeOffset'))continue;
  const [x,y]=position.split(',').map(Number);
  const connected=connectedMergerInputs(x,y,tile,s.tiles).slice(0,2);
  tile.mergeOffset=junctionOffsets.find(offset=>connected.every(side=>mergerInputs(tile.dir,offset).includes(side)))??1;
 }
 const {count:legacyCount,order:legacyOrder,...state}=s;
 return {...state,recipeVersion:2,splitterLayoutVersion:2,orderProgress};
}
export function spec(tile){return tile.kind==='assembly'?{...recipes[tile.recipe],out:tile.recipe}:kinds[tile.kind];}
export function isTube(tile){return tile?.kind==='belt'||tile?.kind==='meter';}
export function isTransport(tile){return isTube(tile)||tile?.kind==='merger'||tile?.kind==='splitter';}
export function splitterOutputs(dir,offset){
 return offset===2?[(dir+3)%4,(dir+1)%4]:[dir,(dir+offset)%4];
}
export function mergerInputs(dir,offset=1){
 return splitterOutputs((dir+2)%4,offset);
}
export function outputDirections(tile){
 if(tile.kind!=='splitter')return [tile.dir];
 const [first,second]=splitterOutputs(tile.dir,tile.splitOffset);
 return tile.nextBranch===1?[second,first]:[first,second];
}
function connectedMergerInputs(x,y,tile,tiles){
 const possible=[(tile.dir+2)%4,(tile.dir+3)%4,(tile.dir+1)%4];
 return possible.filter(side=>{
  const [dx,dy]=offsets[side],feeder=tiles[key(x+dx,y+dy)];
  return feeder&&feeder.kind!=='ship'&&outputDirections(feeder).includes((side+2)%4);
 });
}

export function currentOrderStage(state){
 return orderStages.findIndex(stage=>Object.entries(stage.orders).some(([id,[goal]])=>state.orderProgress[id]<goal));
}
export function creditOrder(state,item){
 if(!Object.hasOwn(contracts,item))return '';
 const index=currentOrderStage(state);
 const stage=orderStages[index];
 if(!stage||!Object.hasOwn(stage.orders,item))return '';
 const [goal,bonus]=stage.orders[item];
 if(state.orderProgress[item]>=goal||++state.orderProgress[item]<goal)return '';
 state.cash+=bonus;
 state.cycles++;
 let message='Заказ выполнен · '+goods[item][0]+' · +'+bonus+' ₽';
 const next=currentOrderStage(state);
 if(next!==index&&next>=0)message+=' · Открыт этап «'+orderStages[next].name+'»';
 return message;
}
export function charge(cash,cost){
 if(!Number.isSafeInteger(cash)||!Number.isSafeInteger(cost)||cost<0)throw new Error('payment');
 if(cash<cost)return {ok:false,cash,shortfall:cost-cash};
 return {ok:true,cash:cash-cost,shortfall:0};
}
export function demolitionRefund(kind){
 const cost=kinds[kind]?.cost;
 if(!Number.isSafeInteger(cost))throw new Error('refund');
 return Math.floor(cost*.6);
}
export function yardExpansionCost(width){
 return width*15;
}
export const maxSaveBytes=1024*1024;
export function saveWithinLimit(size){
 return Number.isSafeInteger(size)&&size>=0&&size<=maxSaveBytes;
}
export function serializeSave(state){
 return JSON.stringify({format:'foundry-save',version:1,state},null,2);
}
