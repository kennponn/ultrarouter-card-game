function growthMarkShopMarkup(){
  const p=SAVE.progression,shop=p?.mark_shop,offers=Store.profile?.progression?.mark_offers;
  if(!shop||!offers?.length)return '';
  const closed=Store.profile?.progression?.features?.shop===false;
  const cost=offers.find(o=>o.id==='shard')?.cost, max=Math.min(10-shop.shards,Math.floor(p.marks/cost));
  const quantity=!closed&&max>1?`<label>兑换数量 <select id="contract-shop-count">${Array.from({length:max},(_,i)=>`<option value="${i+1}">${i+1} 枚 · 合计 ${cost*(i+1)} 印</option>`).join('')}</select></label>`:'';
  return `<article class="mode-card"><h3>契约印兑换</h3><p>当前 ${p.marks} 印；本周碎片兑换 ${shop.shards}/10（所有角色共用）。碎片仅限已拥有且允许成长来源的角色。</p>${closed?'<p>新的兑换暂未开放，已有外观可继续使用。</p>':''}<label>本卡碎片<select id="contract-shop-girl">${GIRLS.filter(g=>SAVE.girls[g.id]?.star>0&&(typeof cardSources==='function'?cardSources(g):(g.sources||[])).includes('growth')).map(g=>`<option value="${g.id}">${esc(g.name)}</option>`).join('')}</select></label>${quantity}<div class="growth-actions">${offers.map(o=>`<button class="gbtn gbtn-sm" onclick="buyContractOffer('${o.id}')" ${closed||p.marks<o.cost||shop.owned[o.id]||o.id==='shard'&&shop.shards>=10?'disabled':''}><span>${esc(o.name)} · ${shop.owned[o.id]?'已拥有':o.cost+'印'+(o.id==='shard'?'/枚':'')}</span></button>${shop.owned[o.id]?`<button class="gbtn gbtn-sm" onclick="setContractStyle('${o.id}',${!shop.active[o.id]})"><span>${shop.active[o.id]?'关闭':'启用'}${esc(o.name)}</span></button>`:''}`).join('')}</div><p>外观不影响战斗数值；碎片兑换不会解锁未拥有角色。</p></article>`;
}
function buyContractOffer(id){
  const fields={choice:id};
  if(id==='shard'){
    fields.girl_id=document.getElementById('contract-shop-girl')?.value;
    if(!fields.girl_id)return;
    const count=Number(document.getElementById('contract-shop-count')?.value||1);
    if(count>1)fields.count=count;
  }
  return growthMutate('contract_shop',fields);
}
function setContractStyle(id,enabled){return growthMutate('contract_style',{choice:id,enabled});}
function applyContractAppearance(){
  const active=SAVE?.progression?.mark_shop?.active||{};
  document.body.classList.toggle('contract-star-frame',!!active.frame);
  document.body.classList.toggle('dual-friend-frame',!!SAVE?.friends?.frame_active);
  document.body.classList.toggle('contract-star-effect',!!active.effect);
  document.querySelectorAll('[data-contract-title]').forEach(e=>e.remove());
  if(active.title){const target=document.getElementById('squad-slots');if(target){const label=document.createElement('p');label.dataset.contractTitle='';label.textContent='守约之星';target.before(label);}}
}
