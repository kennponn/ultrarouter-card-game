const GAME_MARKETS = {
  card: ["卡牌商店","万能石","分解卡牌可以得到同品质万能石，不可跨品质兑换。每期随机上架 14 位 B 至 SR 伙伴的碎片，每位限购 1 份。S 档依次扣 7、8 枚万能石，付费刷新依次扣 22、23 代币，分别累计。"],
  token: ["代币商店", "代币", "通关、任务与排名奖励。"],
  arena: ["竞技场商店", "竞技场币", "参加排名挑战获得竞技场币；每日 21:00 的排名邮件也含竞技场币、限定券。挑战券在免费次数用完后自动使用。"],
  dungeon: ["副本商店", "副本币", "完成每日资源航线；三星扫荡与手动通关获得相同副本币。"],
  expedition: ["远征商店", "远征币", "星穹远征每通一层发放，越深层数奖励越多。"],
};
let marketTab = "token", marketTimer = null, marketLoadVersion = 0;

function marketOpen(shop) {
  const required={arena:"arena",dungeon:"resources",expedition:"modes",card:"recovery"};
  return window.HarborAccess?.feature(required[shop] || "shop") !== false;
}

function openGameMarket(shop) {
  if (!Object.hasOwn(GAME_MARKETS, shop) || !marketOpen(shop) || !requireGame()) return;
  marketView.resetTab();
  marketTab = shop;
  nav("page-shop");
}
// A receipt may update Store after navigation, but must not close a newer dialog.
function marketReceiptContext(epoch) {
  return {epoch,page:document.body.dataset.page,version:marketLoadVersion,tab:marketTab,modal:document.getElementById("modal-box")?.firstElementChild};
}
function marketReceiptVisible(context) {
  return context.epoch === Store.sessionEpoch && context.page === document.body.dataset.page &&
    (context.page !== "page-shop" || context.version === marketLoadVersion && context.tab === marketTab);
}
function closeMarketReceiptModal(context) {
  if (context.modal && context.modal === document.getElementById("modal-box")?.firstElementChild) closeModal();
}
function shopBalance(shop, item) { if (item?.currency) return SAVE.mats?.[item.currency] || 0; return shop === "token" ? SAVE.token : SAVE.mats[shop + "_coin"] || 0; }
function tokenShopUsed() { return Object.values(SAVE.daily?.shopBought || {}).reduce((total, count) => total + count, 0); }
function tokenShopRemaining() { return Math.max(0, (Store.profile?.market?.token_daily_limit || 0) - tokenShopUsed()); }
function shopRemaining(item) { return item.shop === "token" ? tokenShopRemaining() : Math.max(0, item.limit - (SAVE.market?.bought?.[item.id] || 0)); }
function shopQuoteSlot(item) { return item?.shop === "token" ? SAVE.market?.token_slot : item?.shop === "card" ? SAVE.market?.card_slot : SAVE.market?.slot; }
function marketRefreshPrice(shop) {
  const rules = Store.profile.market;
  return shop === 'card' ? rules.card_refresh_price ?? Math.floor(rules.refresh_price / 2) : rules.refresh_price;
}
function cardShelfChanged() {
  const cards = SAVE.market?.cards;
  if (marketTab !== 'card' || !Array.isArray(cards)) return false;
  if (Store.profile.market.card_slot && Store.profile.market.card_slot !== SAVE.market.card_slot) return true;
  const offers = Store.profile.market.offers.filter(item => item.shop === 'card');
  return cards.length !== offers.length || cards.some((id, index) => offers[index].id !== id);
}
function shopPurchaseMax(item) {
  const capacity = item.resource === "stamina" ? Math.floor((SAVE.staminaMax - SAVE.stamina) / item.amount) : Infinity;
  return Math.max(0, Math.min(shopRemaining(item), Math.floor(shopBalance(item.shop, item) / item.price), capacity));
}
function marketRefreshAllowed(shop) { return shop !== "token" && Store.profile?.market?.restock_shops?.includes(shop); }
function shopBlockReason(item) {
  const expires = item.shop === "token" ? SAVE.market?.token_next : SAVE.market?.next;
  if (!expires || Store.serverNow() >= expires) return "请同步商店";
  if (!shopRemaining(item)) return item.shop === "token" ? "今日购买次数已用完" : "本期已售罄";
  if (item.resource === "stamina" && SAVE.stamina + item.amount > SAVE.staminaMax) return "体力空间不足";
  return shopBalance(item.shop,item) < item.price ? shopCurrencyName(item) + "不足" : "";
}
function shopCurrencyName(item) { return Store.profile?.items?.items?.[item.currency]?.name || GAME_MARKETS[item.shop][1]; }
function marketTime(value) {
  return new Date(value).toLocaleString("zh-CN", {timeZone:"Asia/Shanghai", month:"numeric", day:"numeric", hour:"2-digit", minute:"2-digit", hour12:false});
}
function scheduleMarketRestock(page, callback) {
  clearTimeout(marketTimer);
  const next = page === "page-shop" && marketTab === "token" ? SAVE.market?.token_next : SAVE.market?.next;
  if (!next) return;
  const epoch = Store.sessionEpoch;
  marketTimer = setTimeout(() => {
    if (epoch === Store.sessionEpoch && Store.ready() && document.body.dataset.page === page) callback();
  }, Math.max(1000, Math.min(86401000, next - Store.serverNow() + 1000)));
}
async function loadGameMarket(force = false) {
  const epoch = Store.sessionEpoch, request = ++marketLoadVersion;
  const body = document.getElementById("shop-body");
  const needsFresh = force || !Store.profile?.market || !SAVE?.market || cardShelfChanged();
  if (needsFresh) marketView.loading(body);
  const profile = !needsFresh && typeof Store.refreshIfStale === "function"
    ? await Store.refreshIfStale(30000)
    : await Store.refresh();
  if (epoch !== Store.sessionEpoch || request !== marketLoadVersion || document.body.dataset.page !== "page-shop") return;
  if (!profile?.market || !SAVE?.market || cardShelfChanged()) {
    marketView.loading(body, true);
    return;
  }
  renderTopbar();
  paintShop();
  scheduleMarketRestock("page-shop", () => loadGameMarket(true));
  marketView.startClock();
  return true;
}
function staminaPackShelf() {
  const packs = Store.profile?.market?.packs;
  if (!packs) return "";
  return `<div class="social-wallet"><b>我的体力礼包</b>${Object.entries(packs).filter(([id]) => /^stamina_pack_\d+$/.test(id)).sort((first,second) => first[1]-second[1]).map(([id,amount]) => `<button type="button" class="social-refresh" onclick="openStaminaPack('${id}',${Store.sessionEpoch})" ${(SAVE.mats[id] || 0) > 0 ? "" : "disabled"}>${typeof itemToken === "function" ? `${itemToken(id,SAVE.mats[id] || 0)} 使用` : `使用 ${amount} 体力礼包（${SAVE.mats[id] || 0}）`}</button>`).join("")}</div>`;
}
function paintShop() {
  if (cardShelfChanged()) return loadGameMarket(true);
  marketView.paint();
  updateTokenExchange();
}
function confirmShopItem(id) {
  if (!requireGame()) return;
  if (cardShelfChanged()) return loadGameMarket(true);
  const item = marketView.offer(id);
  if (!item || shopBlockReason(item)) return;
  const slot = shopQuoteSlot(item), epoch = Store.sessionEpoch;
  if (marketView.fastBuy) return buyShopItem(id, slot, epoch);
  marketView.confirmPurchase(item, slot, epoch);
}
async function buyShopItem(id, slot = shopQuoteSlot(Store.profile?.market?.offers.find(item => item.id === id)), epoch = Store.sessionEpoch, count = 1) {
  if (!requireGame() || epoch !== Store.sessionEpoch) return;
  const item = Store.profile?.market?.offers.find(item => item.id === id);
  if (!item || !Number.isSafeInteger(count) || count < 1 || count > shopPurchaseMax(item)) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("shop", {item_id:id, choice:String(slot), ...(count > 1 ? {count} : {})});
  if (!result || !marketReceiptVisible(context)) return;
  const message = (result.drops || []).join(" · ") || "兑换成功，补给已到账";
  closeMarketReceiptModal(context); renderTopbar();
  if (document.body.dataset.page === "page-shop") { marketView.say(message); paintShop(); }
  toast(message);
}
function confirmMarketRefresh(shop) {
  if (!requireGame() || !marketRefreshAllowed(shop) || !SAVE.market?.slot) return;
  const price = marketRefreshPrice(shop);
  if (document.body.dataset.page === "page-shop" && shop === marketTab) return marketView.confirmRefresh(shop, price);
  showModal(`<h3>刷新${GAME_MARKETS[shop]?.[0] || '公会商店'}？</h3><p>消耗 ${price} 代币，只补满你在这家商店的库存；下次免费刷新时间不变，不影响代币商店的每日购买次数。</p><div class="modal-btns"><button class="gbtn" onclick="closeModal()"><span>取消</span></button><button class="gbtn gbtn-primary" onclick="refreshMarketStock('${shop}',${shopQuoteSlot({shop})},${Store.sessionEpoch})"><span>支付 ${price} 代币</span></button></div>`);
}
async function refreshMarketStock(shop, slot, epoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || !marketRefreshAllowed(shop)) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("shop_refresh", {item_id:shop, choice:String(slot)});
  if (!result || !marketReceiptVisible(context)) return;
  closeMarketReceiptModal(context); renderTopbar();
  if (document.body.dataset.page === "page-shop" && shop === "card") {
    marketView.resetTab();
    await loadGameMarket();
  } else if (document.body.dataset.page === "page-shop") { marketView.say("本店的货架已经补满啦！"); paintShop(); }
  if (document.body.dataset.page === "page-fleet") await fleetLoad(true);
  toast((result.drops || []).join(" · ") || "本店个人库存已补满");
}
async function openStaminaPack(id, epoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || !Store.profile.market?.packs[id] || !(SAVE.mats[id] > 0)) return;
  const context = marketReceiptContext(epoch);
  const result = await Store.mutate("use_stamina_pack", {item_id:id});
  if (!result || !marketReceiptVisible(context)) return;
  renderTopbar();
  if (document.body.dataset.page === "page-shop") { marketView.say(`活力满满！为您补充了 ${Store.profile.market.packs[id]} 点体力。`); await paintShop(); }
  if (document.body.dataset.page === "page-bag") renderBag();
  toast((result.drops || []).join(" · "));
}

let tokenExchangePending = null;
function tokenExchangeMax() {
  const rules = Store.profile?.token_exchange;
  if (!rules?.enabled || !Number.isSafeInteger(rules.quota_per_token) || rules.quota_per_token < 1 || !Number.isSafeInteger(rules.max_count)) return 0;
  return Math.max(0, Math.min(Math.floor((SITE_ACCOUNT?.quota || 0) / rules.quota_per_token), rules.max_count - SAVE.token));
}
function updateTokenExchange() {
  const input = document.getElementById("token-exchange-count");
  if (!input) return false;
  const rules = Store.profile?.token_exchange, count = Number(input.value), maximum = tokenExchangeMax();
  let message = "";
  if (tokenExchangePending?.epoch === Store.sessionEpoch) message = "正在确认兑换…";
  else if (!rules?.enabled) message = "余额兑换暂不可用";
  else if (maximum < 1) message = "余额不足1 E或代币已达上限";
  else if (!Number.isSafeInteger(count) || count < 1 || count > maximum) message = `请输入1–${maximum}的整数`;
  document.getElementById("token-exchange-submit").disabled = Boolean(message);
  document.getElementById("token-exchange-cost").textContent = message || `将消耗 ${count} E，获得 ${count} 代币（不占每日购买次数）`;
  return !message;
}
function confirmTokenExchange() {
  if (!requireGame() || !updateTokenExchange()) return;
  const count = Number(document.getElementById("token-exchange-count").value);
  marketView.confirmExchange(count);
}
async function exchangeTokens(count, epoch = Store.sessionEpoch) {
  if (!requireGame() || epoch !== Store.sessionEpoch || tokenExchangePending?.epoch === epoch || !Number.isSafeInteger(count) || count < 1 || count > tokenExchangeMax()) return;
  const pending = {epoch}, context = marketReceiptContext(epoch); tokenExchangePending = pending;
  const confirms = [...document.querySelectorAll('[data-exchange-confirm]')];
  confirms.forEach(button => { button.disabled = true; });
  updateTokenExchange();
  try {
    const result = await Store.mutate("token_exchange", {count});
    if (!result || !marketReceiptVisible(context) || !Store.ready()) return;
    closeMarketReceiptModal(context); renderTopbar();
    if (document.body.dataset.page === "page-shop") { marketView.say(`星能直兑完成！${result.exchange.count} 枚代币已经放进您的钱包啦。`); paintShop(); }
    toast(`兑换成功，获得 ${result.exchange.count} 代币`);
  } finally {
    if (tokenExchangePending === pending) tokenExchangePending = null;
    if (marketReceiptVisible(context)) {
      updateTokenExchange();
      confirms.filter(button => button.isConnected).forEach(button => { button.disabled = false; });
    }
  }
}
