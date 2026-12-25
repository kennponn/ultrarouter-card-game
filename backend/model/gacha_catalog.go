package model

import (
	_ "embed"
	"crypto/sha256"
	"encoding/hex"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

type GachaStats struct {
	SpAtk int `json:"spAtk,omitempty"`
	SpDef int `json:"spDef,omitempty"`
	HP    int `json:"hp"`
	Atk   int `json:"atk"`
	Def   int `json:"def"`
	Spd   int `json:"spd"`
	CR    int `json:"cr"`
	CD    int `json:"cd"`
	EHR   int `json:"ehr"`
	Res   int `json:"res"`
}

type GachaGemSpec struct {
	Name   string
	Effect string
}

var gachaGemSpecs = map[string]GachaGemSpec{
	"ruby":     {Name: "赤曜石", Effect: "攻击 +5%"},
	"jade":     {Name: "生命翡翠", Effect: "生命 +5%"},
	"sapphire": {Name: "坚壁蓝宝石", Effect: "防御 +5%"},
	"wind":     {Name: "风灵晶", Effect: "速度 +3"},
	"amethyst": {Name: "紫晶", Effect: "暴击 +3%"},
}

type GachaSkill struct {
	Cooldown      int     `json:"cooldown,omitempty"`
	IgnoreSpDef   float64 `json:"ignoreSpDef,omitempty"`
	Name          string  `json:"name"`
	Target        string  `json:"target"`
	Mult          float64 `json:"mult"`
	HealMult      float64 `json:"healMult"`
	RescueHPRatio float64 `json:"rescueHpRatio,omitempty"`
	ShieldMult    float64 `json:"shieldMult"`
	StunChance    float64 `json:"stunChance"`
	GoldBonus     float64 `json:"goldBonus"`
	Hits          int     `json:"hits"`
	Slow          int     `json:"slow"`
	SlowTurns     int     `json:"slowTurns"`
	DefBreak      int     `json:"defBreak"`
	DefBreakTurns int     `json:"defBreakTurns"`
	StunTurns     int     `json:"stunTurns"`
	IgnoreDefPct  int     `json:"ignoreDefPct"`
	SelfDefUp     int     `json:"selfDefUp"`
	TeamAtkUp     int     `json:"teamAtkUp"`
	BuffTurns     int     `json:"buffTurns"`
	Taunt         bool    `json:"taunt"`
	ExtraTurn     bool    `json:"extraTurn"`
	Cleanse       int     `json:"cleanse,omitempty"`
	RageGain      int     `json:"rageGain,omitempty"`
	RageDrain     int     `json:"rageDrain,omitempty"`
	DotPct        float64 `json:"dotPct,omitempty"`
	DotCap        float64 `json:"dotCap,omitempty"`
	ShieldReflect float64 `json:"shieldReflect,omitempty"`
	LowHPBonus    float64 `json:"lowHPBonus,omitempty"`
	LowHPShield   float64 `json:"lowHPShield,omitempty"`
}
type GachaSkills struct {
	Normal          GachaSkill   `json:"normal"`
	Skill           GachaSkill   `json:"skill"`
	Ultimate        GachaSkill   `json:"ultimate,omitempty"`
	Passives        []GachaSkill `json:"passives,omitempty"`
	JoineryUltimate GachaSkill   `json:"xs039-skill-2,omitempty"`
}
type GachaGirl struct {
	CultivationRole  string      `json:"cultivationRole,omitempty"`
	CultivationSkill *GachaSkill `json:"cultivationSkill,omitempty"`
	InitialStars     int         `json:"initialStars,omitempty"`
	StatProfile      string      `json:"statProfile,omitempty"`
	CombatProfile    string      `json:"combatProfile,omitempty"`
	ID               string      `json:"id"`
	Sources          []string    `json:"sources,omitempty"`
	Name             string      `json:"name"`
	Rarity           string      `json:"rarity"`
	Elem             string      `json:"elem"`
	Role             string      `json:"role"`
	AtkType          string      `json:"atkType"`
	Img              string      `json:"img"`
	Base             GachaStats  `json:"base"`
	MatBonus         float64     `json:"matBonus"`
	DupGain          int         `json:"dupGain"`
	Skills           GachaSkills `json:"skills"`
}
type GachaStage struct {
	drill       int
	shore       int
	bridge      bool
	BellPool    []string `json:"bellPool,omitempty"`
	BellBoss    string   `json:"bellBoss,omitempty"`
	MonsterTeam []string `json:"monsterTeam,omitempty"`
	MainBoss    string   `json:"mainBoss,omitempty"`
	SubBoss     string   `json:"subBoss,omitempty"`
	MapChapter  string   `json:"mapChapter,omitempty"`
	MapArt      int      `json:"mapArt,omitempty"`
	difficulty  *GachaIssuedDifficulty
	ID          string  `json:"id"`
	Name        string  `json:"name"`
	Img         string  `json:"img"`
	Cost        int     `json:"cost"`
	EnemyLv     int     `json:"enemyLv"`
	Waves       int     `json:"waves"`
	EnemyCount  int     `json:"enemyCount"`
	StarRound   int     `json:"starRound"`
	Exp         int     `json:"exp"`
	HasBoss     bool    `json:"hasBoss"`
	TokenRange  [2]int  `json:"tokenRange"`
	Gold        [2]int  `json:"gold"`
	Mat         [2]int  `json:"mat"`
	ShardR      float64 `json:"shardR"`
	ShardSR     float64 `json:"shardSR"`
	ShardSSR    float64 `json:"shardSSR"`
	MatKey      string  `json:"matKey"`
	UnlockStage string  `json:"unlockStage"`
	BossElem    string  `json:"-"`
	BossName    string  `json:"-"`
	BossHPM     float64 `json:"-"`
	BossAtkM    float64 `json:"-"`
	LootFamily  string  `json:"lootFamily,omitempty"`
	Mechanic    string  `json:"mechanic,omitempty"`
	EnemyElem   string  `json:"enemyElem,omitempty"`
	Guard       string  `json:"guard,omitempty"`
	HPScale     float64 `json:"hpScale,omitempty"`
	AtkScale    float64 `json:"atkScale,omitempty"`
	DefScale    float64 `json:"defScale,omitempty"`
	EnemyRes    int     `json:"enemyRes,omitempty"`
	RelicTier   int     `json:"relicTier,omitempty"`
	RelicChance float64 `json:"relicChance,omitempty"`
	Essence     [2]int  `json:"essence,omitempty"`
}
type GachaRarity struct {
	BaseStar      int `json:"baseStar"`
	ShardToUnlock int `json:"shardToUnlock"`
}
type GachaStatGrowth struct {
	HP  float64 `json:"hp"`
	Atk float64 `json:"atk"`
	Def float64 `json:"def"`
	Spd float64 `json:"spd"`
}
type GachaGrowth struct {
	ExpPerLevel   int             `json:"expPerLevel"`
	MaxLevel      int             `json:"maxLevel"`
	StarMax       int             `json:"starMax"`
	StarCost      map[int]int     `json:"starCost"`
	LevelStatGrow GachaStatGrowth `json:"levelStatGrow"`
	StarStatGrow  GachaStatGrowth `json:"starStatGrow"`
}
type GachaFormula struct {
	DefK          int     `json:"defK"`
	DefLv         int     `json:"defLv"`
	RagePerNormal int     `json:"ragePerNormal"`
	RageMax       int     `json:"rageMax"`
	CritBase      float64 `json:"critBase"`
}
type GachaEnemyTemplate struct {
	NormalName string `json:"normalName"`
	Phase      *struct {
		SkillName  string `json:"skillName"`
		NormalName string `json:"normalName"`
	} `json:"phase"`
	ID        string   `json:"id"`
	SkillName string   `json:"skillName"`
	Escorts   []string `json:"escorts"`
	Name      string   `json:"name"`
	Img       string   `json:"img"`
	Elem      string   `json:"elem"`
	AtkType   string   `json:"atkType"`
	HPM       float64  `json:"hpM"`
	AtkM      float64  `json:"atkM"`
	DefM      float64  `json:"defM"`
	Spd       int      `json:"spd"`
	Boss      bool     `json:"boss"`
}
type GachaSummonConfig struct {
	GoldRates map[string]int `json:"goldRates"`
	Cost1     int            `json:"cost1"`
	Cost10    int            `json:"cost10"`
	WeightR   float64        `json:"weightR"`
	WeightSR  float64        `json:"weightSR"`
	WeightSSR float64        `json:"weightSSR"`
	PitySSR   int            `json:"pitySSR"`
}
type GachaCatalog struct {
	ActivityPayouts GachaActivityPayouts   `json:"ACTIVITY_PAYOUTS"`
	Girls           []GachaGirl            `json:"GIRLS"`
	Stages          []GachaStage           `json:"STAGES"`
	Rarity          map[string]GachaRarity `json:"RARITY"`
	Gacha           GachaSummonConfig      `json:"GACHA"`
	Growth          GachaGrowth            `json:"GROWTH"`
	Formula         GachaFormula           `json:"FORMULA"`
	Enemies         []GachaEnemyTemplate   `json:"ENEMY_TPL"`
	MatByRarity     map[string]string      `json:"MAT_BY_RARITY"`
	MatStarCost     map[string]int         `json:"MAT_STAR_COST"`
	StaminaRegenMin int                    `json:"STAMINA_REGEN_MIN"`
}

//go:embed catalogs/gacha_catalog.json
var gachaCatalogJSON []byte
var gachaCatalogVersion = func() string {
	sum := sha256.Sum256(gachaCatalogJSON)
	return hex.EncodeToString(sum[:6])
}()
var gachaGirlsByID map[string]*GachaGirl
var gachaCatalog = func() *GachaCatalog {
	var catalog GachaCatalog
	if err := common.Unmarshal(gachaCatalogJSON, &catalog); err != nil {
		panic(err)
	}
	if len(catalog.Girls) == 0 || len(catalog.Stages) != 24 || catalog.StaminaRegenMin < 1 || !validGachaCardSources(catalog.Girls) || !validGachaCardDefinitions(catalog.Girls) {
		panic("invalid gacha catalog")
	}
	catalog.Gacha.Cost1 *= gachaGoldUnit
	catalog.Gacha.Cost10 *= gachaGoldUnit
	goldWeight := 0
	for _, rarity := range []string{"B", "A", "R", "S"} {
		weight := catalog.Gacha.GoldRates[rarity]
		if weight < 1 || weight > 100 || !slices.ContainsFunc(catalog.Girls, func(g GachaGirl) bool { return g.Rarity == rarity && gachaCardHasSource(&g, "summon") }) {
			panic("invalid gold summon pool")
		}
		goldWeight += weight
	}
	if goldWeight != 100 || len(catalog.Gacha.GoldRates) != 4 {
		panic("invalid gold summon rates")
	}
	gachaGirlsByID = make(map[string]*GachaGirl, len(catalog.Girls))
	for i := range catalog.Girls {
		gachaGirlsByID[catalog.Girls[i].ID] = &catalog.Girls[i]
	}
	return &catalog
}()

func gachaGirl(id string) *GachaGirl {
	return gachaGirlsByID[id]
}

func gachaGem(id string) (GachaGemSpec, bool) {
	if item, ok := parseGachaGemKey(id); ok {
		if gachaGems.Families[item.Family].BasicOnly {
			return GachaGemSpec{Name: gachaGems.Families[item.Family].Name, Effect: "基础属性"}, true
		}
		return GachaGemSpec{Name: gachaGems.Families[item.Family].Name, Effect: "倾向与词条"}, true
	}
	id, _, valid := splitGachaRefinement(id)
	if !valid {
		return GachaGemSpec{}, false
	}
	spec, ok := gachaGemSpecs[id]
	return spec, ok
}

func gachaStage(id string) *GachaStage {
	if point := gachaVoyage.Stages[id]; point != nil {
		return &point.GachaStage
	}
	for i := range gachaCatalog.Stages {
		if gachaCatalog.Stages[i].ID == id {
			return &gachaCatalog.Stages[i]
		}
	}
	return nil
}
