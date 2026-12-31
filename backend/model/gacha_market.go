package model

import (
	_ "embed"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

type GachaShopItem struct {
	Currency string `json:"currency,omitempty"`
	ID       string `json:"id"`
	Shop     string `json:"shop"`
	Resource string `json:"resource"`
	Amount   int    `json:"amount"`
	Price    int    `json:"price"`
	Limit    int    `json:"limit"`
}

func gachaShopQuantity(count *int) int {
	if count == nil {
		return 1
	}
	return *count
}

func (item GachaShopItem) purchase(count, bought int) (GachaShopItem, error) {
	if count < 1 || count > gachaMaxResource || item.Price < 1 || item.Amount < 1 {
		return GachaShopItem{}, ErrGachaIntent
	}
	if bought < 0 || bought > item.Limit || count > item.Limit-bought {
		return GachaShopItem{}, ErrGachaShopLimit
	}
	if item.Price > gachaMaxResource/count || item.Amount > gachaResourceLimit(item.Resource)/count {
		return GachaShopItem{}, ErrGachaCapacity
	}
	item.Price *= count
	item.Amount *= count
	return item, nil
}

type GachaMarketRules struct {
	CardExchange       *GachaCardExchangeRules `json:"card_exchange,omitempty"`
	TokenDailyLimit    int                     `json:"token_daily_limit"`
	RestockShops       []string                `json:"restock_shops"`
	CardRefreshPrice   int                     `json:"card_refresh_price,omitempty"`
	CardSlot           int64                   `json:"card_slot,omitempty"`
	RefreshPrice       int                     `json:"refresh_price"`
	DungeonCoins       []int                   `json:"dungeon_coins"`
	DungeonStamina     []int                   `json:"dungeon_stamina"`
	Guild              GachaMarketGuildRules   `json:"guild"`
	ExpeditionBase     int                     `json:"expedition_base"`
	ExpeditionPerFloor int                     `json:"expedition_per_floor"`
	ChallengeWin       int                     `json:"challenge_win"`
	ChallengeLoss      int                     `json:"challenge_loss"`
	LadderRewards      []GachaLadderRewardTier `json:"ladder_rewards"`
	Packs              map[string]int          `json:"packs"`
	Offers             []GachaShopItem         `json:"offers"`
}

type GachaMarketGuildRules struct {
	Checkin      int `json:"checkin"`
	Sortie       int `json:"sortie"`
	Training     int `json:"training"`
	Arena        int `json:"arena"`
	Contribution int `json:"contribution"`
	Raid         int `json:"raid"`
	RaidXP       int `json:"raid_xp"`
	RaidInk      int `json:"raid_ink"`
	RaidClear    int `json:"raid_clear_multiplier"`
	TokenPrice   int `json:"token_price"`
	TokenAmount  int `json:"token_amount"`
	TokenLimit   int `json:"token_limit"`
}

type GachaMarketStock struct {
	// Half-unit remainders persist across free restocks. Each pair costs exactly half.
	CardSExtra       bool           `json:"card_s_extra,omitempty"`
	CardRefreshExtra bool           `json:"card_refresh_extra,omitempty"`
	CardSlot         int64          `json:"card_slot"`
	Cards            []string       `json:"cards"`
	TokenSlot        int64          `json:"token_slot"`
	TokenNext        int64          `json:"token_next"`
	Slot             int64          `json:"slot"`
	Next             int64          `json:"next"`
	Bought           map[string]int `json:"bought"`
}

const GachaShopDailyLimit = 20

//go:embed catalogs/gacha_market.json
var gachaMarketJSON []byte

var gachaMarket = func() GachaMarketRules {
	var rules GachaMarketRules
	if err := common.Unmarshal(gachaMarketJSON, &rules); err != nil {
		panic(err)
	}
	if rules.TokenDailyLimit != GachaShopDailyLimit || !slices.Equal(rules.RestockShops, []string{"arena", "dungeon", "expedition", "guild", "card"}) {
		panic("invalid token shop daily rules")
	}
	if rules.RefreshPrice < 1 || rules.ChallengeLoss < 1 || rules.ChallengeWin < rules.ChallengeLoss || len(rules.DungeonCoins) != 6 || len(rules.DungeonStamina) != len(rules.DungeonCoins) {
		panic("invalid market currency rules")
	}
	for index, cost := range rules.DungeonStamina {
		if cost < 1 || cost > 120 || rules.DungeonCoins[index] < 1 || rules.DungeonCoins[index] > gachaMaxResource {
			panic("invalid resource dungeon economy")
		}
	}
	guild := rules.Guild
	if guild.RaidClear < 1 || guild.RaidClear > 10 {
		panic("invalid guild raid clear multiplier")
	}
	for _, amount := range []int{guild.Checkin, guild.Sortie, guild.Training, guild.Arena, guild.Contribution, guild.Raid, guild.RaidXP, guild.RaidInk, guild.TokenPrice, guild.TokenAmount, guild.TokenLimit} {
		if amount < 1 || amount > gachaMaxResource {
			panic("invalid guild economy")
		}
	}
	seen := make(map[string]bool, len(rules.Offers))
	for _, offer := range rules.Offers {
		currency := gachaShopCurrency(offer.Shop)
		if offer.ID == "" || seen[offer.ID] || currency == "" || offer.Resource == "" || offer.Resource == currency || offer.Amount < 1 || offer.Amount > gachaMaxResource || offer.Price < 1 || offer.Price > gachaMaxResource || offer.Limit < 1 {
			panic("invalid market offer")
		}
		if offer.Shop == "token" && offer.Limit != GachaShopDailyLimit {
			panic("token offers must share the daily purchase limit")
		}
		seen[offer.ID] = true
	}
	rules.CardExchange = &gachaCardExchange
	rules.Offers = append(rules.Offers, gachaCardOffers()...)
	for index, offer := range rules.Offers {
		if offer.Resource == "gold" {
			rules.Offers[index].Amount *= gachaGoldUnit
		}
	}
	return rules
}()

func gachaMarketWindow(now time.Time) (int64, int64) {
	local := now.In(gameZone)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, gameZone)
	for _, hours := range [][2]int{{21, 33}, {14, 21}, {9, 14}, {-3, 9}} {
		start := day.Add(time.Duration(hours[0]) * time.Hour)
		if !local.Before(start) {
			return start.UnixMilli(), day.Add(time.Duration(hours[1]) * time.Hour).UnixMilli()
		}
	}
	panic("invalid game shop window")
}

func gachaShopItem(id string) *GachaShopItem {
	// Keep main's original stamina intent valid without changing its replay hash.
	if id == "stamina" {
		id = "stamina_supply"
	}
	for index := range gachaMarket.Offers {
		if gachaMarket.Offers[index].ID == id {
			return &gachaMarket.Offers[index]
		}
	}
	return nil
}

func (stock GachaMarketStock) cardRefreshPrice() int {
	price := gachaMarket.RefreshPrice / 2
	if stock.CardRefreshExtra {
		price += gachaMarket.RefreshPrice % 2
	}
	return price
}

func gachaMarketView(stock GachaMarketStock) *GachaMarketRules {
	view := gachaMarket
	view.CardRefreshPrice, view.CardSlot = stock.cardRefreshPrice(), stock.CardSlot
	view.Offers = make([]GachaShopItem, 0, len(gachaMarket.Offers))
	for _, offer := range gachaMarket.Offers {
		if offer.Shop != "card" {
			view.Offers = append(view.Offers, offer)
		}
	}
	for _, id := range stock.Cards {
		if offer := gachaShopItem(id); offer != nil && offer.Shop == "card" {
			quote := *offer
			if quote.Currency == "card_stone_s" && stock.CardSExtra {
				quote.Price++
			}
			view.Offers = append(view.Offers, quote)
		}
	}
	return &view
}

func gachaShopCurrency(shop string) string {
	switch shop {
	case "token":
		return "token"
	case "arena", "dungeon", "expedition":
		return shop + "_coin"
	}
	return ""
}

func syncGachaMarket(state *GachaGameState, now time.Time) error {
	slot, next := gachaMarketWindow(now)
	if state.Market.Slot > slot || state.Market.Slot < 0 {
		return ErrGachaRunState
	}
	local := now.In(gameZone)
	day := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, gameZone)
	if state.Market.TokenSlot > day.UnixMilli() || state.Market.TokenSlot < 0 {
		return ErrGachaRunState
	}
	// loadGachaPlayer calls this before regenGachaState: use the saved date,
	// never the new date that daily regeneration will install across midnight.
	if state.Daily.Date == gachaDay(now) {
		// Retain main's counters, including both legacy/current stamina keys.
		// Empty omitempty maps must stay nil so a freshly issued receipt is
		// identical to its JSON-decoded replay, including unrelated actions.
		var purchases map[string]int
		for id, used := range state.Daily.ShopBought {
			item := gachaShopItem(id)
			if item == nil || item.Shop != "token" || used < 0 || used > gachaMaxResource-purchases[item.ID] {
				return ErrGachaRunState
			}
			if purchases == nil {
				purchases = make(map[string]int, len(state.Daily.ShopBought))
			}
			purchases[item.ID] += used
		}
		state.Daily.ShopBought = purchases
	}
	for id, used := range state.Market.Bought {
		if id == "card_trade_r" || id == "card_trade_s" {
			if used < 0 || used > 8 {
				return ErrGachaRunState
			}
			// Retired offers must not prevent old saves from loading. Preserve
			// stone balances; only their obsolete stock counters are removed.
			delete(state.Market.Bought, id)
			continue
		}
		item := gachaShopItem(id)
		if item == nil && strings.HasPrefix(id, "card_offer_") && used >= 0 && used <= 1 {
			delete(state.Market.Bought, id)
			continue
		}
		if item == nil || used < 0 || used > item.Limit {
			return ErrGachaRunState
		}
		if item.Shop == "token" {
			// The unmerged stock-based draft could retain a partial daily count.
			// Preserve that known usage on upgrade, without counting the same
			// legacy purchase twice or allowing later restocks to erase it. An
			// overnight window with today's saved date has no per-purchase date;
			// conservatively retain its visible count rather than mint allowance.
			if state.Market.TokenSlot == 0 && state.Daily.Date == gachaDay(now) && used > 0 {
				if state.Daily.ShopBought == nil {
					state.Daily.ShopBought = map[string]int{}
				}
				state.Daily.ShopBought[item.ID] = max(state.Daily.ShopBought[item.ID], used)
			}
			delete(state.Market.Bought, id)
		}
	}
	if state.Market.Slot != slot || len(state.Market.Cards) != gachaCardShelfSize {
		cards, err := drawGachaCardShelf(gachaRandom)
		if err != nil {
			return err
		}
		state.Market.Cards, state.Market.CardSlot = cards, slot+1
	} else {
		if state.Market.CardSlot <= slot || state.Market.CardSlot >= next {
			return ErrGachaRunState
		}
		for i, id := range state.Market.Cards {
			if offer := gachaShopItem(id); offer == nil || offer.Shop != "card" || slices.Contains(state.Market.Cards[:i], id) {
				return ErrGachaRunState
			}
		}
	}
	if state.Market.Slot != slot || state.Market.Bought == nil {
		state.Market.Bought = map[string]int{}
	}
	state.Market.TokenSlot, state.Market.TokenNext = day.UnixMilli(), day.AddDate(0, 0, 1).UnixMilli()
	state.Market.Slot, state.Market.Next = slot, next
	return nil
}

func gachaTokenShopRemaining(state *GachaGameState) (int, error) {
	remaining := GachaShopDailyLimit
	for _, used := range state.Daily.ShopBought {
		if used < 0 {
			return 0, ErrGachaRunState
		}
		remaining = max(0, remaining-used)
	}
	return remaining, nil
}

func restoreMarketStamina(state *GachaGameState, amount, capacity int, now time.Time) error {
	if amount < 1 || state.Stamina < 0 || state.Stamina > capacity-amount {
		return ErrGachaCapacity
	}
	state.Stamina += amount
	if state.Stamina >= state.StaminaMax {
		state.StaminaTs = now.UnixMilli()
	}
	return nil
}

func buyGachaShopItem(state *GachaGameState, id string, count int, now time.Time) error {
	item := gachaShopItem(id)
	if item == nil {
		return ErrGachaIntent
	}
	order, err := item.purchase(count, state.Market.Bought[item.ID])
	if err != nil {
		return err
	}
	if item.Shop == "token" {
		remaining, err := gachaTokenShopRemaining(state)
		if err != nil {
			return err
		}
		if remaining < count {
			return ErrGachaShopLimit
		}
	}
	currency := item.Currency
	if currency == "" {
		currency = gachaShopCurrency(item.Shop)
	}
	if item.Shop == "card" || strings.HasPrefix(currency, "card_stone_") {
		girl := gachaGirl(item.Resource)
		if item.Shop != "card" || !gachaCardShopEligible(girl) || item.Amount != gachaCardOfferShards || currency != cardStone(girl.Rarity) || item.Price != gachaCardExchange.ShopPrice[girl.Rarity] || !slices.Contains(state.Market.Cards, id) {
			return ErrGachaCardSource
		}
		if girl.Rarity == "S" {
			if state.Market.CardSlot+1 >= state.Market.Next {
				return ErrGachaShopLimit
			}
			if state.Market.CardSExtra {
				order.Price++
			}
		}
	}
	balance, ok := gachaMailResource(state, currency)
	if !ok || balance < order.Price {
		return ErrGachaFunds
	}
	if item.Shop == "card" {
		key := "shard:" + item.Resource
		value, known := gachaIssuedResource(state, key)
		if !known || value < 0 || value > gachaMaxResource-order.Amount {
			return ErrGachaCapacity
		}
		setGachaMailResource(state, key, value+order.Amount)
		if currency == "card_stone_s" {
			state.Market.CardSExtra = !state.Market.CardSExtra
			state.Market.CardSlot++ // invalidate every outstanding S quote
		}
	} else if item.Resource == "stamina" {
		if err := restoreMarketStamina(state, order.Amount, state.StaminaMax, now); err != nil {
			return err
		}
	} else if _, carry := gachaCarry.Items[item.Resource]; carry {
		if err := grantGachaCarry(state, item.Resource, order.Amount); err != nil {
			return err
		}
	} else {
		value, known := gachaMailResource(state, item.Resource)
		if !known || value < 0 || value > gachaResourceLimit(item.Resource)-order.Amount {
			return ErrGachaCapacity
		}
		setGachaMailResource(state, item.Resource, value+order.Amount)
	}
	setGachaMailResource(state, currency, balance-order.Price)
	if item.Shop == "token" {
		if state.Daily.ShopBought == nil {
			state.Daily.ShopBought = map[string]int{}
		}
		state.Daily.ShopBought[item.ID] += count
	} else {
		if state.Market.Bought == nil {
			state.Market.Bought = map[string]int{}
		}
		state.Market.Bought[item.ID] += count
	}
	return nil
}

func validateGachaMarketIntent(intent GachaActionIntent) error {
	if intent.ItemID == nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil || intent.Config != nil || intent.Materials != nil {
		return ErrGachaIntent
	}
	if intent.Action == "use_gold_pouch" || intent.Action == "use_gear_material_box" || intent.Action == "use_breakthrough_pack" {
		if intent.Choice != nil || intent.Count == nil || *intent.Count < 1 || *intent.Count > 100 {
			return ErrGachaIntent
		}
		if intent.Action == "use_gear_material_box" && *intent.ItemID != "gear_material_box" ||
			intent.Action == "use_breakthrough_pack" && *intent.ItemID != gachaBreakthroughPack90 ||
			intent.Action == "use_gold_pouch" && gachaItems.Items[*intent.ItemID].GoldValue <= 0 {
			return ErrGachaIntent
		}
		return nil
	}
	if intent.Count != nil && (intent.Action != "shop" || intent.Choice == nil || *intent.Count < 1 || *intent.Count > GachaShopDailyLimit) {
		return ErrGachaIntent
	}
	if intent.Action == "use_stamina_pack" && intent.Choice == nil && gachaMarket.Packs[*intent.ItemID] > 0 {
		return nil
	}
	if intent.Action == "shop" {
		if item := gachaShopItem(*intent.ItemID); item == nil || item.Shop == "card" && intent.Choice == nil {
			return ErrGachaIntent
		}
	}
	// Old clients remain valid; new clients pin the displayed stock window.
	if intent.Action == "shop" && intent.Choice == nil {
		return nil
	}
	if (intent.Action == "shop" || intent.Action == "shop_refresh" && slices.Contains(gachaMarket.RestockShops, *intent.ItemID)) && intent.Choice != nil {
		slot, err := strconv.ParseInt(*intent.Choice, 10, 64)
		if err == nil && slot > 0 && strconv.FormatInt(slot, 10) == *intent.Choice {
			return nil
		}
	}
	return ErrGachaIntent
}

func applyGachaMarketIntent(state *GachaGameState, intent GachaActionIntent, result *GachaActionResult, now time.Time) error {
	id := *intent.ItemID
	if intent.Action == "use_gold_pouch" || intent.Action == "use_gear_material_box" || intent.Action == "use_breakthrough_pack" {
		if err := validateGachaMarketIntent(intent); err != nil {
			return err
		}
		count, value := *intent.Count, gachaItems.Items[id].GoldValue
		if state.Mats[id] < count {
			return ErrGachaFunds
		}
		resources := map[string]int{}
		switch intent.Action {
		case "use_breakthrough_pack":
			for material, amount := range gachaItems.Items[id].PackContents {
				if amount <= 0 || amount > gachaMaxResource/count {
					return ErrGachaCapacity
				}
				resources[material] = amount * count
			}
		case "use_gear_material_box":
			// One roll per box, equally weighted by material, independent of slot count.
			materials := [...]string{"forge_ore", "gear_plate", "gear_thread"}
			for range count {
				idx, err := gachaRandom(len(materials))
				if err != nil {
					return err
				}
				resources[materials[idx]]++
			}
		default:
			if value > gachaMaxGold/count {
				return ErrGachaCapacity
			}
			resources["gold"] = count * value
		}
		if err := grantGachaDirectResources(state, resources, result, now); err != nil {
			return err
		}
		state.Mats[id] -= count
		return nil
	}
	quote := state.Market.Slot
	item := gachaShopItem(id)
	if intent.Action == "shop" && item != nil && item.Shop == "token" {
		quote = state.Market.TokenSlot
	} else if intent.Action == "shop" && item != nil && item.Shop == "card" || intent.Action == "shop_refresh" && id == "card" {
		quote = state.Market.CardSlot
		if intent.Choice == nil {
			return ErrGachaIntent
		}
	}
	if intent.Choice != nil && *intent.Choice != strconv.FormatInt(quote, 10) {
		return ErrGachaShopLimit
	}
	if intent.Action == "shop" {
		count := gachaShopQuantity(intent.Count)
		if err := buyGachaShopItem(state, id, count, now); err != nil {
			return err
		}
		if item.Shop == "card" {
			result.Drops = append(result.Drops, fmt.Sprintf("%s碎片 +%d", gachaGirl(item.Resource).Name, item.Amount*count))
		} else if count > 1 {
			result.Drops = append(result.Drops, fmt.Sprintf("%s +%d", gachaMailResourceName(item.Resource), item.Amount*count))
		}
		return nil
	}
	if intent.Action == "use_stamina_pack" {
		amount := gachaMarket.Packs[id]
		if amount <= 0 || state.Mats[id] < 1 {
			return ErrGachaFunds
		}
		if err := restoreMarketStamina(state, amount, gachaMaxResource, now); err != nil {
			return err
		}
		state.Mats[id]--
		result.Drops = append(result.Drops, fmt.Sprintf("体力 +%d", amount))
		return nil
	}
	if !slices.Contains(gachaMarket.RestockShops, id) {
		return ErrGachaIntent
	}
	if intent.Choice == nil {
		return ErrGachaShopLimit
	}
	price := gachaMarket.RefreshPrice
	if id == "card" {
		price = state.Market.cardRefreshPrice()
	}
	if state.Token < price {
		return ErrGachaFunds
	}
	used := false
	if id == "card" {
		if state.Market.CardSlot+1 >= state.Market.Next {
			return ErrGachaShopLimit
		}
		cards, err := drawGachaCardShelf(gachaRandom)
		if err != nil {
			return err
		}
		state.Market.CardRefreshExtra = !state.Market.CardRefreshExtra
		state.Market.Cards = cards
		state.Market.CardSlot++
		used = true
	}
	if id == "guild" {
		if state.Guild == nil {
			return ErrGachaGuild
		}
		progress := guildProgress(state, now)
		for _, count := range progress.Bought {
			used = used || count > 0
		}
		if used {
			clear(progress.Bought)
		}
	} else {
		for key, count := range state.Market.Bought {
			if item := gachaShopItem(key); item != nil && item.Shop == id && count > 0 {
				used = true
				delete(state.Market.Bought, key)
			}
		}
	}
	if !used {
		return ErrGachaShopLimit
	}
	state.Token -= price
	if id == "card" {
		result.Drops = append(result.Drops, fmt.Sprintf("卡牌碎片已随机刷新 · 代币 -%d", price))
	} else {
		result.Drops = append(result.Drops, fmt.Sprintf("本店个人库存已补满 · 代币 -%d", price))
	}
	return nil
}
