package model

import (
	_ "embed"

	"github.com/QuantumNous/new-api/common"
)

type GachaItemQuality struct {
	Rank   int    `json:"rank"`
	Name   string `json:"name"`
	Color  string `json:"color"`
	Emblem string `json:"emblem"`
}

type GachaItemCategory struct {
	Order int    `json:"order"`
	Name  string `json:"name"`
}

type GachaItemDesign struct {
	PackContents map[string]int          `json:"pack_contents,omitempty"`
	ChoiceChest  *GachaChoiceChestDesign `json:"choice_chest,omitempty"`
	GoldValue    int                     `json:"gold_value,omitempty"`
	Name         string                  `json:"name"`
	Category     string                  `json:"category"`
	Quality      string                  `json:"quality"`
	Icon         string                  `json:"icon"`
	Source       string                  `json:"source"`
	Use          string                  `json:"use"`
	Effect       string                  `json:"effect"`
}

type GachaChoiceChestDesign struct {
	Rarity          string   `json:"rarity,omitempty"`
	DuplicateShards int      `json:"duplicate_shards,omitempty"`
	Kind            string   `json:"kind"`
	Choices         []string `json:"choices"`
}

type GachaItemAtlas struct {
	Version    int                          `json:"version"`
	Qualities  map[string]GachaItemQuality  `json:"qualities"`
	Categories map[string]GachaItemCategory `json:"categories"`
	Items      map[string]GachaItemDesign   `json:"items"`
}

//go:embed catalogs/gacha_items.json
var gachaItemJSON []byte

var gachaItems = func() GachaItemAtlas {
	var atlas GachaItemAtlas
	if err := common.Unmarshal(gachaItemJSON, &atlas); err != nil {
		panic(err)
	}
	pack := atlas.Items[gachaBreakthroughPack90]
	pack.PackContents = gachaBreakthroughMaterialsThrough(90)
	atlas.Items[gachaBreakthroughPack90] = pack
	return atlas
}()
