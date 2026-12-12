import {Game,LEVELS,seededRandom} from './engine.js';

export const SAVE_VERSION=1,MAX_SAVE_BYTES=64*1024*1024;
const STATE_KEYS=('w h humans ai players currentHuman difficulty multiFront pendingMultiFront peaceSupport secessionMode worldMode growthMode pendingHumanControl controlRevision factions secessions relations attackedBy neutralInitiative aiMarches marchDecisionTurn defenseOrders diplomacySettledTurn influenceSettledTurn globalPeaceLevel globalHostilityLevel lastGlobalDiplomacy lastDiplomacyInfluence cells capitalLost seaAttempts time turn running paused winner events moves captures automaticElapsed observerMode spawns aiPlans aiAnchors').split(' ');
const CONFIG_KEYS=('mode level difficulty humans ai w h observerMode observerSpeed growthMode terrainMap worldMode initialSpawns initialRelations secessionMode peaceSupport multiFront').split(' ');
const valid=(condition,message='存档内容不完整或数据无效')=>{if(!condition)throw new Error(message);};
const integer=(v,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(v)&&v>=min&&v<=max;
const amount=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const bool=v=>typeof v==='boolean';
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const oneOf=(v,list)=>list.includes(v);
const array=(v,length,fn)=>Array.isArray(v)&&(length===null||v.length===length)&&v.every(fn);
const optional=(obj,key,fn)=>!Object.hasOwn(obj,key)||fn(obj[key]);
const pick=(obj,keys)=>Object.fromEntries(keys.map(key=>[key,obj[key]]));
function checkTree(value,depth=0){
  valid(depth<64);
  if(typeof value==='number')valid(Number.isFinite(value),'存档含有无法保存的兵力或数值');
  if(typeof value==='string')valid(value.length<=100000&&!/[<>]/.test(value),'存档包含不支持的文字');
  if(value&&typeof value==='object')for(const [key,item]of Object.entries(value)){
    valid(!['__proto__','prototype','constructor'].includes(key));checkTree(item,depth+1);
  }
}
function validateState(s){
  valid(object(s)&&STATE_KEYS.every(key=>Object.hasOwn(s,key)));
  valid(integer(s.w,4,100)&&integer(s.h,4,100),'地图尺寸无效');
  const size=s.w*s.h,n=s.players,id=v=>integer(v,0,n-1),owner=v=>v===-1||id(v),cell=v=>integer(v,0,size-1),nullableId=v=>v===null||id(v);
  valid(integer(n,1,10000)&&integer(s.humans,0,n)&&integer(s.ai,0,n)&&s.humans+s.ai===n,'国家数量无效');
  const ids=v=>array(v,null,id)&&new Set(v).size===v.length,cells=v=>array(v,null,cell)&&new Set(v).size===v.length;
  valid(ids(s.humanOwners)&&s.humanOwners.length===s.humans&&nullableId(s.currentHuman)&&(s.currentHuman===null||s.humanOwners.includes(s.currentHuman)));
  for(const key of ['multiFront','peaceSupport','running','paused'])valid(bool(s[key]));
  valid(s.pendingMultiFront===null||bool(s.pendingMultiFront));
  valid(oneOf(s.difficulty,['easy','normal','hard'])&&oneOf(s.worldMode,['earth','flat'])&&oneOf(s.growthMode,['one','continue'])&&oneOf(s.secessionMode,['repeat','protected'])&&oneOf(s.observerMode,['step','continuous']));
  for(const key of ['turn','controlRevision','secessions','globalPeaceLevel','globalHostilityLevel','moves','captures'])valid(integer(s[key]));
  valid(integer(s.diplomacySettledTurn,-1,s.turn)&&integer(s.influenceSettledTurn,-1,s.turn)&&amount(s.time)&&amount(s.automaticElapsed)&&nullableId(s.winner));
  valid(Number.isSafeInteger(s.rngState),'随机进度无效');
  valid(s.pendingHumanControl===null||(object(s.pendingHumanControl)&&id(s.pendingHumanControl.owner)&&bool(s.pendingHumanControl.human)));
  valid(array(s.factions,n,f=>{
    if(!object(f)||typeof f.name!=='string'||!f.name.length||f.name.length>64||typeof f.symbol!=='string'||f.symbol.length>8||!/^#[\da-f]{6}$/i.test(f.color)||!/^\d{1,3},\d{1,3},\d{1,3}$/.test(f.rgb)||f.rgb.split(',').some(v=>Number(v)>255))return false;
    for(const key of ['rebel','growthLimited','peaceNeighborhood','hostileNeighborhood'])if(!optional(f,key,bool))return false;
    for(const key of ['parent','origin'])if(!optional(f,key,id))return false;
    for(const key of ['participants','homelandEnemies'])if(!optional(f,key,ids))return false;
    for(const key of ['peaceLevel','hostilityLevel'])if(!optional(f,key,v=>integer(v,0,1)))return false;
    for(const key of ['fixedRelations','permanentRelations','persistentPeace'])if(!optional(f,key,v=>object(v)&&Object.entries(v).every(([k,a])=>/^\d+$/.test(k)&&id(Number(k))&&(key==='persistentPeace'?a===true:integer(a,0,2)))))return false;
    return optional(f,'warOpponent',nullableId)&&optional(f,'birthArmy',amount)&&optional(f,'cause',v=>oneOf(v,['drain','war']));
  }),'国家信息无效');
  valid(array(s.cells,size,(c)=>object(c)&&cell(c.id)&&owner(c.owner)&&owner(c.homeland)&&owner(c.capital)&&amount(c.army)&&integer(c.stableUntil)&&oneOf(c.terrain,['land','sea'])&&optional(c,'birthArmy',amount)&&array(c.unrestEvents,null,e=>object(e)&&oneOf(e.kind,['capture','drain'])&&integer(e.turn,0,s.turn+1)&&optional(e,'actor',id)&&optional(e,'victim',id)&&optional(e,'enemies',ids)&&optional(e,'hostile',bool)&&optional(e,'nonCombat',bool)))&&s.cells.every((c,i)=>c.id===i),'领土或兵力数据无效');
  valid(array(s.relations,n,row=>array(row,n,v=>integer(v,0,2)))&&array(s.attackedBy,n,row=>array(row,n,bool)),'外交数据无效');
  for(const key of ['spawns','aiAnchors'])valid(array(s[key],n,cell));
  valid(array(s.capitalLost,n,bool)&&array(s.marchDecisionTurn,n,v=>integer(v,-1,s.turn)));
  valid(array(s.neutralInitiative,n,v=>v===null||(object(v)&&integer(v.turn,0,s.turn)&&bool(v.allowed))));
  valid(array(s.aiMarches,n,v=>v===null||(object(v)&&id(v.target)&&cell(v.head)&&oneOf(v.kind,['support','attack']))));
  valid(array(s.aiPlans,n,v=>v===null||(object(v)&&cell(v.rally)&&cell(v.target)&&integer(v.age))));
  valid(array(s.defenseOrders,n,orders=>array(orders,null,v=>object(v)&&id(v.beneficiary)&&id(v.enemy)&&integer(v.turn,0,s.turn+1))));
  valid(array(s.seaAttempts,null,v=>v===null||(object(v)&&integer(v.round,0,s.turn+1)&&bool(v.allowed)))&&s.seaAttempts.length<=n);
  const influence=v=>object(v)&&ids(v.peaceful)&&ids(v.hostile);
  valid(influence(s.lastDiplomacyInfluence));
  valid(s.lastGlobalDiplomacy===null||(object(s.lastGlobalDiplomacy)&&integer(s.lastGlobalDiplomacy.turn,0,s.turn)&&oneOf(s.lastGlobalDiplomacy.kind,['none','global-up','global-down','global-cancel'])&&integer(s.lastGlobalDiplomacy.delta,-1,1)&&amount(s.lastGlobalDiplomacy.up)&&s.lastGlobalDiplomacy.up<=1&&amount(s.lastGlobalDiplomacy.down)&&s.lastGlobalDiplomacy.down<=1&&influence(s.lastGlobalDiplomacy.influence)&&array(s.lastGlobalDiplomacy.changes,null,c=>object(c)&&id(c.from)&&id(c.to)&&integer(c.before,0,4)&&integer(c.after,0,4))));
  valid(array(s.events,null,e=>object(e)&&typeof e.text==='string'&&typeof e.kind==='string'&&owner(e.owner)&&amount(e.time))&&s.events.length<=30);
  if(s.roundState!==null){
    const r=s.roundState;
    valid(object(r)&&s.turn>0&&r.multiFront===s.multiFront&&cells(r.contested)&&ids(r.actedHumans)&&r.actedHumans.every(id=>s.humanOwners.includes(id))&&cells(r.usedSources)&&cells(r.capturedThisRound));
    valid(r.multiFront?array(r.startOwners,size,owner):r.startOwners===null);
    valid(array(r.actions,null,a=>object(a)&&a.ok===true&&oneOf(a.kind,['attack','reinforce','support','capital','capital-build','diplomacy'])&&id(a.owner)&&owner(a.oldOwner)&&(a.fromId===-1||cell(a.fromId))&&(a.toId===-1||cell(a.toId))&&optional(a,'amount',amount)));
  }
  valid(s.pendingTurn===null||(s.roundState!==null&&object(s.pendingTurn)&&ids(s.pendingTurn.owners)&&s.pendingTurn.owners.every(id=>!s.humanOwners.includes(id))&&integer(s.pendingTurn.index,0,s.pendingTurn.owners.length)&&s.currentHuman===null));
}
function validateConfig(c){
  valid(object(c)&&CONFIG_KEYS.every(key=>Object.hasOwn(c,key))&&oneOf(c.mode,['campaign','custom'])&&integer(c.level,0,LEVELS.length-1)&&oneOf(c.observerSpeed,[1,2,4,8]),'开局设置无效');
  valid(integer(c.w,4,100)&&integer(c.h,4,100)&&integer(c.humans,0,64)&&integer(c.ai,0,64));
  valid(oneOf(c.difficulty,['easy','normal','hard'])&&oneOf(c.observerMode,['step','continuous']));
  new Game({w:c.w,h:c.h,humans:c.humans,ai:c.ai,difficulty:c.difficulty,observerMode:c.observerMode,growthMode:c.growthMode,secessionMode:c.secessionMode,peaceSupport:c.peaceSupport,multiFront:c.multiFront,worldMode:c.worldMode,terrainMap:c.terrainMap,initialSpawns:c.initialSpawns,initialRelations:c.initialRelations});
}
export function createSave(game,config,view={}){
  valid(typeof game.rng.getState==='function','当前随机进度无法保存');
  const state={...pick(game,STATE_KEYS),rngState:game.rng.getState(),humanOwners:[...game.humanOwners],roundState:null,pendingTurn:null};
  if(game.roundState){const r=game.roundState;state.roundState={...r,contested:[...r.contested],actedHumans:[...r.actedHumans],usedSources:[...r.usedSources],capturedThisRound:[...r.capturedThisRound],startOwners:r.startOwners===null?null:Array.from(r.startOwners)};}
  if(game.pendingTurn)state.pendingTurn=pick(game.pendingTurn,['index','owners']);
  const text=JSON.stringify({format:'territory-conquest-save',version:SAVE_VERSION,savedAt:new Date().toISOString(),config:pick(config,CONFIG_KEYS),view,state},(_k,v)=>{if(typeof v==='number')valid(Number.isFinite(v),'兵力或数值溢出，无法导出存档');return v;});
  valid(new TextEncoder().encode(text).length<=MAX_SAVE_BYTES,'存档超过 64 MB，暂时无法导出');
  // Validate the same detached representation that will be imported.
  parseSave(text);return text;
}
export function parseSave(text){
  valid(typeof text==='string'&&new TextEncoder().encode(text).length<=MAX_SAVE_BYTES,'存档不能超过 64 MB');
  let data;try{data=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw new Error('文件不是有效的 JSON 存档');}
  valid(object(data)&&data.format==='territory-conquest-save','这不是疆界游戏的存档');
  valid(data.version===SAVE_VERSION,'存档版本不受支持');checkTree(data);
  validateConfig(data.config);validateState(data.state);
  const dimensions=data.config.mode==='campaign'?LEVELS[data.config.level]:data.config;
  valid(data.state.w===dimensions.w&&data.state.h===dimensions.h,'存档地图与开局设置不一致');
  const s=data.state,view=data.view??{};valid(object(view));
  for(const [key,values]of [['ratio',[.5,1]],['mapView',['fit','detail']],['chartMetric',['land','army']]])valid(optional(view,key,v=>oneOf(v,values)));
  for(const key of ['spectating','outlineEnabled','resultShown'])valid(optional(view,key,bool));
  valid(optional(view,'selected',v=>v===null||integer(v,0,s.cells.length-1))&&optional(view,'lastController',v=>v===null||integer(v,0,s.players-1)));
  valid(optional(view,'country',v=>typeof v==='string'&&(oneOf(v,['largest','smallest','strongest','weakest','newest','oldest'])||(/^\d+$/.test(v)&&integer(Number(v),0,s.players-1)))));
  const game=Object.create(Game.prototype);Object.assign(game,pick(s,STATE_KEYS));
  game.rng=seededRandom(s.rngState);game.humanOwners=new Set(s.humanOwners);game.roundState=null;game.pendingTurn=null;
  if(s.roundState){const r=s.roundState;game.roundState={actions:r.actions,contested:new Set(r.contested),actedHumans:new Set(r.actedHumans),multiFront:r.multiFront,startOwners:r.startOwners===null?null:Int32Array.from(r.startOwners),usedSources:new Set(r.usedSources),capturedThisRound:new Set(r.capturedThisRound)};}
  if(s.pendingTurn)game.pendingTurn={...s.pendingTurn,actions:game.roundState.actions,contested:game.roundState.contested};
  return {game,config:pick(data.config,CONFIG_KEYS),view,savedAt:data.savedAt};
}
