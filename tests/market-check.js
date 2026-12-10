const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const {JSDOM} = require("jsdom");
const read = file => fs.readFileSync(path.join(__dirname,"..",file),"utf8");
const market = JSON.parse(read("backend/model/catalogs/gacha_market.json"));

function player(t) {
 const dom=new JSDOM('<body data-page="page-shop"><div id="shop-body"></div><div id="modal-box"></div></body>',{url:"https://game.test/gacha/",runScripts:"dangerously"});
 t.after(()=>dom.window.close());const w=dom.window,calls=[];
 const state={token:300,stamina:45,staminaMax:120,daily:{shopBought:{}},mats:{arena_coin:35,stamina_pack_30:1},market:{slot:1000,next:2000,token_slot:500,token_next:5000,bought:{}}};
 w.eval(read("frontend/js/shared/ui.js"));
 Object.assign(w,{SAVE:state,Store:{profile:{market,items:JSON.parse(read("backend/model/catalogs/gacha_items.json"))},sessionEpoch:3,ready:()=>true,serverNow:()=>1500,mutate:async(action,fields)=>{calls.push([action,JSON.parse(JSON.stringify(fields))]);return null;}},requireGame:()=>true,esc:String,nav:()=>{},showModal:html=>{w.document.getElementById("modal-box").innerHTML=html;},closeModal:()=>{w.document.getElementById("modal-box").innerHTML="";},renderTopbar:()=>{},toast:()=>{},fleetLoad:async()=>{},renderBag:()=>{},SITE_ACCOUNT:{quota:5000000},quotaToE:value=>value/500000});
 w.GIRLS=[];
 w.eval(["shared/item-icon-data", "features/economy/market-view", "features/economy/market"].map(file=>read(`frontend/js/${file}.js`)).join("\n;\n"));return {w,calls,state,body:w.document.getElementById("shop-body"),modal:w.document.getElementById("modal-box")};
}

test("token purchases share the daily allowance and quote the game day with main prices",async t=>{
 const {w,calls,state,body,modal}=player(t);w.paintShop();
 assert.match(body.textContent,/每天共用 20 次购买，北京时间零点重置/);assert.match(body.textContent,/20 代币/);
 assert.doesNotMatch(body.textContent,/09:00|14:00|21:00|45 代币刷新/);
 assert.match(body.querySelector('.shop-gold').textContent,/×150/);
 state.daily.shopBought={gold:17,stamina:1,stamina_supply:1};w.paintShop();
 assert.equal(body.querySelector('[data-token-shop-remaining]').textContent,'1');
 for(const stock of body.querySelectorAll('.shop-stock')) assert.match(stock.textContent,/全店今日共剩 1 \/ 20 次/);
 w.confirmShopItem("stamina_supply");assert.match(modal.textContent,/20 代币/);assert.match(modal.textContent,/本次占用 1 次/);
 assert.match(modal.querySelector('.gbtn-primary').getAttribute('onclick'),/stamina_supply',500,3/);
 await w.buyShopItem("stamina_supply");assert.equal(state.token,300);assert.equal(state.stamina,45);assert.equal(w.tokenShopUsed(),19);
 state.daily.shopBought.mat_r=1;w.paintShop();assert.equal(w.tokenShopRemaining(),0);
 for(const button of body.querySelectorAll('.shop-item button')) assert.equal(button.disabled,true);
 assert.match(body.textContent,/今日购买次数已用完/);
 assert.deepEqual(calls,[["shop",{item_id:"stamina_supply",choice:"500"}]]);
});

test("card shop quotes same-quality stones and the reduced duplicate fragment return",t=>{
 const {w,state,body,modal}=player(t);
 const girl=JSON.parse(read("content/cards/c11/card.json"));
 const rules=JSON.parse(read("backend/model/catalogs/gacha_card_exchange.json"));
 w.GIRLS=[girl];
 w.Store.profile.market={...market,card_exchange:rules,offers:[{id:"card_offer_c11",shop:"card",resource:girl.id,amount:1,price:rules.shop_price.SR,currency:"card_stone_sr",limit:1}]};
 state.mats.card_stone_sr=60;
 w.openGameMarket("card");w.paintShop();
 assert.match(body.textContent,/不可跨品质兑换/);
 assert.match(body.textContent,/兑换有损耗/);
 assert.match(body.textContent,/重复获得 15 枚同卡碎片/);
 assert.doesNotMatch(body.textContent,/低品质石可兑换|换 3 SR/);
 assert.equal(body.querySelectorAll(".shop-item").length,1);
 w.confirmShopItem("card_offer_c11");
 assert.match(modal.textContent,/60 SR 万能石/);
 state.mats.card_stone_sr=0;state.mats.card_stone_r=9999;state.mats.card_stone_s=9999;
 w.paintShop();
 assert.equal(body.querySelector(".shop-item button").disabled,true,"lower-quality stock cannot pay for SR goods");
});

test("new currency shelves retain their windows and refresh without a token-store reset",async t=>{
 const {w,calls,state,body,modal}=player(t);state.daily.shopBought={gold:20};
 w.openGameMarket("arena");w.paintShop();assert.match(body.textContent,/竞技场币/);
 assert.match(body.textContent,/09:00、14:00、21:00/);assert.match(body.textContent,/不影响代币商店的每日购买次数/);
 w.confirmShopItem('arena_pack_30');assert.match(modal.querySelector('.gbtn-primary').getAttribute('onclick'),/arena_pack_30',1000,3/);
 state.market.bought.arena_pack_30=1;w.confirmMarketRefresh("arena");assert.match(modal.textContent,/45 代币/);
 await w.refreshMarketStock("arena",1000,3);await w.openStaminaPack("stamina_pack_30",3);await w.buyShopItem("gold",1000,2);
 assert.deepEqual(calls,[["shop_refresh",{item_id:"arena",choice:"1000"}],["use_stamina_pack",{item_id:"stamina_pack_30"}]]);
 assert.equal(w.tokenShopUsed(),20);w.openGameMarket('token');w.paintShop();
 assert.equal(body.querySelector('[data-token-shop-remaining]').textContent,'0');
 modal.innerHTML='existing dialog';w.confirmMarketRefresh('token');await w.refreshMarketStock('token',500,3);
 assert.equal(modal.textContent,'existing dialog');assert.equal(calls.length,2);
});

test("token quotes survive other-shop restocks but require a fresh server day after midnight",t=>{
 const {w,state,body,modal}=player(t);state.daily.shopBought={gold:19};
 w.Store.serverNow=()=>2001;w.paintShop();w.confirmShopItem('gold');
 assert.match(modal.textContent,/全店今日共剩 1 次/);assert.equal(body.querySelector('.shop-gold button').disabled,false);
 w.openGameMarket('arena');w.paintShop();assert.equal(body.querySelector('.shop-stamina_pack_30 button').disabled,true);
 w.openGameMarket('token');w.Store.serverNow=()=>5000;w.paintShop();
 assert.equal(body.querySelector('.shop-gold button').disabled,true);assert.match(body.textContent,/请同步商店/);
 assert.equal(w.tokenShopUsed(),19,'client time cannot clear confirmed purchases');
 state.daily.shopBought={};state.market.token_slot=5000;state.market.token_next=10000;w.paintShop();
 assert.equal(w.tokenShopRemaining(),20);assert.equal(body.querySelector('.shop-gold button').disabled,false);
});

test("shop resources, pack sizes and ladder tickets share their server definitions",()=>{
 const ids=new Set(),items=JSON.parse(read("backend/model/catalogs/gacha_items.json")).items;
 for(const offer of market.offers){assert(!ids.has(offer.id));ids.add(offer.id);assert(offer.price>0&&offer.amount>0&&offer.limit>0);assert(items[offer.resource]||["gold","stamina","multi","mat_r","mat_sr","mat_ssr"].includes(offer.resource));}
 const supply=market.offers.find(offer=>offer.id==="stamina_supply");assert.deepEqual([supply.amount,supply.price,market.token_daily_limit,market.refresh_price],[30,20,20,45]);
 assert.deepEqual(market.restock_shops,['arena','dungeon','expedition','guild','card']);
 assert.deepEqual(market.offers.filter(offer=>offer.shop==='token').map(({id,price,amount})=>[id,price,amount]),[['gold',30,150],['stamina_supply',20,30],['mat_r',15,20],['mat_sr',25,10],['mat_ssr',40,5],['multi',80,1]]);
 assert.deepEqual(Object.values(market.packs).sort((a,b)=>a-b),[30,60,120]);assert.deepEqual(market.ladder_rewards.map(tier=>tier.limited_ticket),[5,4,3,2,1,1]);
});

test('card search and ownership filters distinguish a shard-only account from a recruited girl', t => {
 const {w,state,body}=player(t);
 const girls=['c05','c11'].map(id=>JSON.parse(read(`content/cards/${id}/card.json`)));
 w.GIRLS=girls;
 w.Store.profile.market={...market,offers:girls.map(g=>({id:'card_offer_'+g.id,shop:'card',resource:g.id,amount:1,price:60,currency:'card_stone_sr',limit:1}))};
 state.girls={c05:{star:0,shards:20},c11:{star:3,shards:5}};
 state.mats.card_stone_sr=60;
 w.openGameMarket('card');w.paintShop();
 body.querySelector('[data-card-filter="unowned"]').click();
 assert.deepEqual([...body.querySelectorAll('[data-shop-offer]')].map(el=>el.dataset.shopOffer),['card_offer_c05']);
 assert.equal(body.querySelector('.card-art-img').getAttribute('src'),girls[0].img);
 body.querySelector('[data-card-filter="owned"]').click();
 assert.equal(body.querySelector('[data-shop-offer]').dataset.shopOffer,'card_offer_c11');
 const search=body.querySelector('input[type=search]'); search.value='无人匹配'; search.dispatchEvent(new w.Event('input',{bubbles:true}));
 assert.equal(body.querySelectorAll('[data-shop-offer]').length,0);
 body.querySelector('[data-market-action="reset-search"]').click();
 assert.equal(body.querySelectorAll('[data-shop-offer]').length,2);
});

test('reference quality frames resolve under the mounted game and keyboard focus opens the tile preview', t => {
 const {w,body}=player(t);
 const tip=w.document.createElement('div');tip.id='market-item-tip';tip.hidden=true;w.document.body.append(tip);
 w.paintShop();
 const tile=body.querySelector('[data-shop-offer="gold"]');
 assert.match(tile.querySelector('.supply-stage .item-icon').style.getPropertyValue('--frame'), /https:\/\/game\.test\/gacha\/assets\/ui\/items\/frame-gold\.webp/);
 tile.focus();assert.equal(tip.hidden,false);assert.match(tip.textContent,/金币 ×150/);
 tile.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Enter',bubbles:true}));
 assert.match(w.document.querySelector('.market-dialog').textContent,/立即兑换/);
 assert.equal(tip.hidden,true);
});

test("late purchases, shelf refreshes, packs and balance exchange cannot disturb a later view or dialog",async t=>{
 for(const action of ["shop","refresh","pack","exchange"]) await t.test(action,async t=>{
  const {w,modal}=player(t);let release,closed=0,painted=0;
  w.Store.profile.token_exchange={enabled:true,quota_per_token:500000,max_count:1000000000};
  w.Store.mutate=()=>new Promise(resolve=>{release=resolve});w.closeModal=()=>{closed++;modal.innerHTML=""};w.renderTopbar=()=>{painted++};
  const invoke=()=>({shop:()=>w.buyShopItem("gold",1000,3),refresh:()=>w.refreshMarketStock("arena",1000,3),pack:()=>w.openStaminaPack("stamina_pack_30",3),exchange:()=>w.exchangeTokens(1,3)})[action]();
  w.paintShop();modal.innerHTML='<section>原确认框</section>';
  let pending=invoke();w.document.body.dataset.page="page-arena";release({exchange:{count:1}});await pending;
  assert.equal(closed,0);assert.equal(painted,0);
  w.document.body.dataset.page="page-shop";pending=invoke();modal.innerHTML='<section>后来打开的框</section>';release({exchange:{count:1}});await pending;
  assert.equal(closed,0);assert.equal(painted,1);assert.equal(modal.textContent,"后来打开的框");
  pending=invoke();release({exchange:{count:1}});await pending;
  assert.equal(closed,action==="pack"?0:1);assert.equal(painted,2);
 });
});
