package model

import (
	"errors"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"slices"
	"time"
)

type GachaContractShop struct {
	Week   string          `json:"week"`
	Shards int             `json:"shards"`
	Owned  map[string]bool `json:"owned"`
	Active map[string]bool `json:"active"`
}
type GachaContractOffer struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Cost int    `json:"cost"`
}

var gachaContractOffers = []GachaContractOffer{{"title", "守约之星", 150}, {"frame", "星约头像框", 300}, {"effect", "星约队伍光效", 500}, {"shard", "本卡碎片", 20}}

func normalizeContractShop(s *GachaGameState, now time.Time) error {
	shop := s.Progression.MarkShop
	if shop == nil {
		shop = &GachaContractShop{Week: gachaWeekKey(now), Owned: map[string]bool{}, Active: map[string]bool{}}
		s.Progression.MarkShop = shop
	}
	if !validGachaWeek(shop.Week) || shop.Shards < 0 || shop.Shards > 10 {
		return ErrGachaRunState
	}
	for _, entries := range []map[string]bool{shop.Owned, shop.Active} {
		for id := range entries {
			if !slices.Contains([]string{"title", "frame", "effect"}, id) {
				return ErrGachaRunState
			}
		}
	}
	for id, active := range shop.Active {
		if active && !shop.Owned[id] {
			return ErrGachaRunState
		}
	}
	if shop.Week != gachaWeekKey(now) {
		shop.Week = gachaWeekKey(now)
		shop.Shards = 0
	}
	if shop.Owned == nil {
		shop.Owned = map[string]bool{}
	}
	if shop.Active == nil {
		shop.Active = map[string]bool{}
	}
	return nil
}
func validateContractShopIntent(in GachaActionIntent) error {
	if in.Choice == nil || in.ItemID != nil || in.Squad != nil || in.Materials != nil || in.Config != nil || in.OpponentID != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil {
		return ErrGachaIntent
	}
	if in.Count != nil && (in.Action != "contract_shop" || *in.Choice != "shard" || *in.Count < 1 || *in.Count > 10) {
		return ErrGachaIntent
	}
	if in.Action == "contract_style" {
		if in.GirlID != nil || in.Enabled == nil || !slices.Contains([]string{"title", "frame", "effect"}, *in.Choice) {
			return ErrGachaIntent
		}
		return nil
	}
	if in.Action != "contract_shop" || in.Enabled != nil || !slices.ContainsFunc(gachaContractOffers, func(o GachaContractOffer) bool { return o.ID == *in.Choice }) {
		return ErrGachaIntent
	}
	if *in.Choice == "shard" {
		if in.GirlID == nil || !gachaCardHasSource(gachaGirl(*in.GirlID), "growth") {
			return ErrGachaCardSource
		}
	} else if in.GirlID != nil {
		return ErrGachaIntent
	}
	return nil
}
func applyContractShop(s *GachaGameState, in GachaActionIntent, out *GachaActionResult, now time.Time) error {
	if err := validateContractShopIntent(in); err != nil {
		return err
	}
	if err := normalizeContractShop(s, now); err != nil {
		return err
	}
	shop := s.Progression.MarkShop
	if in.Action == "contract_style" {
		if !shop.Owned[*in.Choice] {
			return ErrGachaIntent
		}
		shop.Active[*in.Choice] = *in.Enabled
		return nil
	}
	for _, offer := range gachaContractOffers {
		if offer.ID != *in.Choice {
			continue
		}
		count := gachaShopQuantity(in.Count)
		if s.Progression.Marks < offer.Cost*count {
			return ErrGachaFunds
		}
		if offer.ID == "shard" {
			if shop.Shards > 10-count || !gachaCardOwned(s.Girls[*in.GirlID]) {
				return ErrGachaProgressionLimit
			}
			if err := grantGachaSourceShards(s, gachaGirl(*in.GirlID), "growth", count); err != nil {
				return err
			}
			shop.Shards += count
		} else {
			if shop.Owned[offer.ID] {
				return ErrGachaProgressionLimit
			}
			shop.Owned[offer.ID] = true
			shop.Active[offer.ID] = true
		}
		s.Progression.Marks -= offer.Cost * count
		out.Drops = append(out.Drops, fmt.Sprintf("%s ×%d，契约印 -%d", offer.Name, count, offer.Cost*count))
		return nil
	}
	return ErrGachaIntent
}

// Trusted host option; game clients cannot set rollout flags. Existing issued
// contracts, weekly entitlements and frozen combat results retain their rules.
func loadContractFeatures(tx *gorm.DB) (map[string]bool, error) {
	return loadContractFeaturesCached(tx)
}

func loadContractFeaturesDB(tx *gorm.DB) (map[string]bool, error) {
	flags := map[string]bool{"seven": true, "contracts": true, "orders": true, "preview": true, "diagnosis": true, "secondary": true, "shop": true, "dual": true, "borrow": true}
	var option Option
	err := tx.Select("value").Where(&Option{Key: "GachaContractFeatures"}).First(&option).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return flags, nil
	}
	if err != nil {
		return nil, err
	}
	var override map[string]bool
	if err := common.UnmarshalJsonStr(option.Value, &override); err != nil {
		return nil, err
	}
	for k, v := range override {
		if _, ok := flags[k]; !ok {
			return nil, ErrGachaRunState
		}
		flags[k] = v
	}
	return flags, nil
}
func contractFeature(s *GachaGameState, key string) bool {
	v, ok := s.ContractFeatures[key]
	return !ok || v
}
func allowContractAction(s *GachaGameState, in GachaActionIntent) bool {
	key := ""
	switch in.Action {
	case "contract_sign", "contract_resign":
		key = "contracts"
	case "contract_exclusive_sign", "contract_order_reroll":
		key = "orders"
	case "contract_preview", "awakening_preview":
		key = "preview"
	case "trial_diagnosis":
		key = "diagnosis"
	case "secondary_train", "secondary_branch":
		key = "secondary"
	case "contract_shop":
		key = "shop"
	}
	return key == "" || contractFeature(s, key)
}
