import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../dist/engine.js';
import {createSave,parseSave} from '../dist/savegame.js';

function fixture(options={}){
  const config={mode:'custom',level:0,difficulty:'normal',humans:1,ai:1,w:10,h:10,observerMode:'step',observerSpeed:4,growthMode:'one',terrainMap:null,worldMode:'flat',initialSpawns:null,initialRelations:null,secessionMode:'repeat',peaceSupport:false,multiFront:false,...options};
  const game=new Game({...config,seed:20261152});game.running=true;return {game,config};
}
const state=(g,c)=>JSON.parse(createSave(g,c)).state;
function round(g){if(!g.resolving)g.waitTurn({defer:true});let count=0;while(g.resolving){assert.ok(++count<20000);g.stepTurn();}}

test('save round-trips every own engine field and detaches the restored game',()=>{
  const {game:g,config:c}=fixture();g.time=53.2;g.paused=true;
  const text=createSave(g,c,{ratio:1,country:'largest',mapView:'detail'}),saved=JSON.parse(text),loaded=parseSave(text);
  assert.ok(loaded.game instanceof Game);assert.deepEqual(state(loaded.game,c),saved.state);
  for(const key of Object.keys(g))if(key!=='rng')assert.ok(Object.hasOwn(saved.state,key),key);
  assert.deepEqual(loaded.config,c);assert.equal(loaded.view.ratio,1);assert.equal(g.paused,true);
  loaded.game.cells[0].army=100;loaded.config.ai=2;assert.equal(g.cells[0].army,0);assert.equal(c.ai,1);
});

test('random stream continues exactly from export without drawing additional random numbers',()=>{
  const {game:g,config:c}=fixture();for(let i=0;i<47;i++)g.rng();const before=g.rng.getState();
  const loaded=parseSave(createSave(g,c)).game;assert.equal(g.rng.getState(),before);
  assert.deepEqual(Array.from({length:100},()=>g.rng()),Array.from({length:100},()=>loaded.rng()));
});

test('automatic play produces identical future battles, diplomacy and secessions after loading',()=>{
  const {game:g,config:c}=fixture({humans:0,ai:4,multiFront:true,peaceSupport:true,worldMode:'earth',growthMode:'continue'});
  for(let i=0;i<15&&g.running;i++)round(g);const loaded=parseSave(createSave(g,c)).game;
  for(let i=0;i<100&&g.running;i++){round(g);round(loaded);assert.deepEqual(state(loaded,c),state(g,c));}
});

test('a half-finished human multi-front round keeps source and new-land locks',()=>{
  const {game:g,config:c}=fixture({multiFront:true,initialSpawns:[11,88]});Object.assign(g.cells[71],{owner:0,homeland:0,army:20});
  assert.equal(g.playTurn(11,12,.5,{defer:true}).ok,true);
  const loaded=parseSave(createSave(g,c)).game;
  assert.ok(loaded.roundState.usedSources instanceof Set);assert.ok(loaded.roundState.startOwners instanceof Int32Array);
  assert.match(loaded.playTurn(12,13).reason,/下一轮/);assert.match(loaded.playTurn(11,21).reason,/已经出兵/);
  assert.equal(loaded.cells[71].army,20);assert.equal(loaded.playTurn(71,72,.5,{defer:true}).ok,true);
  assert.equal(g.playTurn(71,72,.5,{defer:true}).ok,true);round(g);round(loaded);assert.deepEqual(state(loaded,c),state(g,c));
});

test('pending AI resolution restores shared round actions and contested cells without repeating a country',()=>{
  const {game:g,config:c}=fixture({humans:0,ai:4,multiFront:true});g.waitTurn({defer:true});g.stepTurn();
  const loaded=parseSave(createSave(g,c)).game;
  assert.equal(loaded.pendingTurn.index,g.pendingTurn.index);assert.equal(loaded.pendingTurn.actions,loaded.roundState.actions);assert.equal(loaded.pendingTurn.contested,loaded.roundState.contested);
  round(g);round(loaded);assert.deepEqual(state(loaded,c),state(g,c));
});

test('new states preserve tenfold founding bases, ancestry, permanent relations and unrest history',()=>{
  const {game:g,config:c}=fixture({growthMode:'continue'});g.turn=20;
  const tile=g.cells[g.spawns[0]];tile.army=5000;tile.unrestEvents=[17,18,19,20].map(turn=>({kind:'capture',actor:1,victim:0,turn}));
  assert.equal(g.resolveSecessions().length,1);const owner=g.players-1;assert.equal(g.factions[owner].birthArmy,50000);
  const loaded=parseSave(createSave(g,c)).game;assert.equal(loaded.factions[owner].origin,0);assert.equal(loaded.factions[owner].warOpponent,1);assert.equal(loaded.isPermanentRelation(owner,1),true);
  assert.equal(loaded.growthAmount(loaded.cells[tile.id]),150000);assert.deepEqual(state(loaded,c),state(g,c));
});

test('failed sea entry and directed neutral initiative cannot be redrawn by loading',()=>{
  const {game:g,config:c}=fixture();g.seaAttempts[1]={round:1,allowed:false};g.neutralInitiative[0]={turn:0,allowed:false};
  const loaded=parseSave(createSave(g,c)).game;const before=loaded.rng.getState();
  assert.equal(loaded.seaAttemptFailed(1),true);loaded.prepareNeutralInitiative(0);assert.equal(loaded.rng.getState(),before);assert.deepEqual(loaded.seaAttempts[0],null);
});

test('queued control and multi-front changes remain queued through import',()=>{
  const {game:g,config:c}=fixture({multiFront:true,initialSpawns:[11,88]});Object.assign(g.cells[71],{owner:0,homeland:0,army:20});g.playTurn(11,12,.5,{defer:true});
  g.setMultiFront(false);c.multiFront=false;g.setHumanControl(1,true);
  const loaded=parseSave(createSave(g,c)).game;assert.equal(loaded.multiFront,true);assert.equal(loaded.pendingMultiFront,false);assert.equal(loaded.isHuman(1),false);
  assert.equal(loaded.playTurn(12,13).ok,false);g.waitTurn({defer:true});loaded.waitTurn({defer:true});round(g);round(loaded);
  assert.equal(loaded.multiFront,false);assert.equal(loaded.isHuman(1),true);assert.deepEqual(state(loaded,c),state(g,c));
});

test('support orders, persistent global bonuses and asymmetric diplomatic levels are saved',()=>{
  const {game:g,config:c}=fixture({humans:0,ai:4,peaceSupport:true});g.globalPeaceLevel=4;g.globalHostilityLevel=2;
  g.factions[0].peaceLevel=1;g.setRelationLevel(0,1,0);g.setRelationLevel(1,0,4);g.defenseOrders[0]=[{beneficiary:1,enemy:2,turn:0}];
  const loaded=parseSave(createSave(g,c)).game;assert.equal(loaded.relationLevel(0,1),0);assert.equal(loaded.relationLevel(1,0),4);
  assert.deepEqual(loaded.globalDiplomacyChances(),g.globalDiplomacyChances());assert.deepEqual(loaded.activeDefenseOrders(0),g.activeDefenseOrders(0));
});

test('large maps and large finite armies keep their original numbers',()=>{
  const {game:g,config:c}=fixture({w:100,h:100,humans:0,ai:8});g.cells[g.spawns[0]].army=5e120;g.cells[g.spawns[1]].army=5e12;
  const text=createSave(g,c),loaded=parseSave(text).game;assert.equal(loaded.cells.length,10000);assert.equal(loaded.cells[g.spawns[0]].army,5e120);assert.equal(loaded.cells[g.spawns[1]].army,5e12);
});

test('countries born beyond the initial 64-country limit import without regenerating the world',()=>{
  const {game:g,config:c}=fixture({humans:0,ai:64});g.turn=20;const tile=g.cells[g.spawns[0]];
  tile.unrestEvents=[17,18,19,20].map(turn=>({kind:'capture',actor:1,victim:0,turn}));assert.equal(g.resolveSecessions().length,1);
  g.applyHumanControl(64,true);const loaded=parseSave(createSave(g,c)).game;
  assert.equal(loaded.players,65);assert.equal(loaded.isHuman(64),true);assert.equal(loaded.cells[tile.id].owner,64);assert.deepEqual(state(loaded,c),state(g,c));
});

test('finished and not-yet-started games remain in their correct lifecycle state',()=>{
  const {game:g,config:c}=fixture();g.running=false;let loaded=parseSave(createSave(g,c)).game;assert.equal(loaded.running,false);assert.equal(loaded.winner,null);
  g.cells.forEach(tile=>{tile.owner=0;});g.checkWinner();loaded=parseSave(createSave(g,c)).game;assert.equal(loaded.winner,0);assert.equal(loaded.running,false);
});

test('malformed, unsupported or inconsistent saves are rejected without touching the live game',()=>{
  const {game:g,config:c}=fixture(),text=createSave(g,c),before=state(g,c);
  assert.throws(()=>parseSave('{broken'),/JSON/);assert.throws(()=>parseSave('{}'),/疆界/);
  for(const mutate of [d=>d.version++,d=>delete d.state.aiPlans,d=>d.state.w=101,d=>d.state.cells[0].army=-1,d=>d.state.cells[0].id=99,d=>d.state.cells[0].owner=999,d=>d.state.humanOwners=[0,0],d=>d.state.relations[0]=[],d=>d.state.currentHuman=1,d=>d.config.humans=65,d=>d.config.observerSpeed=100,d=>d.state.factions[0].permanentRelations={'999':2},d=>d.state.factions[0].name='<img>',d=>d.state.events[0].text='<script>',d=>d.state.factions[0].color='red;display:none',d=>d.state.lastDiplomacyInfluence=null,d=>d.state.pendingTurn={index:0,owners:[1]},d=>d.view={selected:10000}]){
    const data=JSON.parse(text);mutate(data);assert.throws(()=>parseSave(JSON.stringify(data)));assert.deepEqual(state(g,c),before);
  }
});

test('unknown top-level data cannot replace game methods and dangerous object keys are rejected',()=>{
  const {game:g,config:c}=fixture(),data=JSON.parse(createSave(g,c));data.state.attack='replacement';
  assert.equal(typeof parseSave(JSON.stringify(data)).game.attack,'function');
  data.state.factions[0].permanentRelations=JSON.parse('{"__proto__":{"changed":true}}');assert.throws(()=>parseSave(JSON.stringify(data)));assert.equal({}.changed,undefined);
});

test('export rejects overflow instead of silently changing infinite armies into null',()=>{
  const {game:g,config:c}=fixture();g.cells[0].army=Infinity;assert.throws(()=>createSave(g,c),/溢出/);assert.equal(g.cells[0].army,Infinity);
});
