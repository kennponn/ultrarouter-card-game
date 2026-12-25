package model

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"maps"
	"slices"

	"github.com/QuantumNous/new-api/common"
)

var gachaAlmanacHiddenSeasonItems = []string{
	"season_ssr_choice",
	"season_a_choice",
	"season_paper_frame",
	"season_lamp_frame",
	"season_harbor_title",
}

type GachaProgressionStaticBundle struct {
	DualTiers    []GachaDualTier                   `json:"dual_tiers"`
	MarkOffers   []GachaContractOffer              `json:"mark_offers"`
	Branches     map[string][]GachaAwakeningBranch `json:"branches"`
	PowerWeights map[string]float64                `json:"power_weights"`
}

type GachaStaticBundle struct {
	CatalogVersion string                          `json:"catalog_version"`
	FeatureLevels  map[string]int                  `json:"feature_levels"`
	SevenDay       *GachaSevenDayRules             `json:"seven_day"`
	AdventureRules *GachaAdventureRules            `json:"adventure_rules"`
	CaptainRules   *GachaCaptainRules              `json:"captain_rules"`
	Voyage         *GachaVoyageCatalog             `json:"voyage"`
	Difficulty     *GachaDifficultyCatalog         `json:"difficulty"`
	Dispatch       *GachaDispatchRules             `json:"dispatch"`
	Vigil          *GachaVigilRules                `json:"vigil"`
	Cases          *GachaCaseRules                 `json:"cases"`
	StageRewards   map[string]GachaStageRewardView `json:"stage_rewards"`
	Progression    GachaProgressionStaticBundle    `json:"progression"`
	Cultivation    *GachaCultivationRules          `json:"cultivation"`
	Training       *GachaTrainingRules             `json:"training"`
	Equipment      *GachaEquipmentRules            `json:"equipment"`
	ArtifactGrades *GachaArtifactGradeRules        `json:"artifact_grades"`
	Gems           *GachaGemRules                  `json:"gems"`
	ChipsV4        *GachaChipRules                 `json:"chips_v4,omitempty"`
	Curios         *GachaCurioRules                `json:"curios,omitempty"`
	GoldDraw       *GachaGoldDrawRules             `json:"gold_draw"`
	Items          *GachaItemAtlas                 `json:"items"`
	Carry          *GachaCarryRules                `json:"carry"`
}

var (
	gachaStaticBundle              GachaStaticBundle
	gachaStaticCatalogVersion      string
	gachaStaticCatalogResponseRaw  []byte
	gachaStaticCatalogResponseGzip []byte
)

func init() {
	dualTiers := slices.Clone(gachaDualTiers)
	for index := range dualTiers {
		dualTiers[index].Gold *= gachaGoldUnit
	}
	branches := make(map[string][]GachaAwakeningBranch, len(gachaCatalog.Girls))
	for _, girl := range gachaCatalog.Girls {
		branches[girl.ID] = GachaAwakeningBranches(girl.ID)
	}
	stageRewards := make(map[string]GachaStageRewardView, len(gachaCatalog.Stages))
	for index := range gachaCatalog.Stages {
		stage := &gachaCatalog.Stages[index]
		view := GachaStageRewardView{TokenMin: stage.TokenRange[0], TokenMax: stage.TokenRange[1]}
		if point := gachaVoyage.Stages[stage.ID]; point != nil {
			view.QuotaMin, view.QuotaMax = point.WinQuota, point.WinQuota
		}
		stageRewards[stage.ID] = view
	}
	bundle := GachaStaticBundle{
		FeatureLevels:  gachaFeatureLevels,
		SevenDay:       &gachaSevenDayRules,
		AdventureRules: &gachaAdventure,
		CaptainRules:   &gachaCaptainRules,
		Voyage:         &gachaVoyage,
		Difficulty:     &gachaDifficulty,
		Dispatch:       &gachaDispatch,
		Vigil:          &gachaVigil,
		Cases:          &gachaCases,
		StageRewards:   stageRewards,
		Progression: GachaProgressionStaticBundle{
			DualTiers:    dualTiers,
			MarkOffers:   slices.Clone(gachaContractOffers),
			Branches:     branches,
			PowerWeights: maps.Clone(gachaAwakeningPowerWeights),
		},
		Cultivation:    &gachaCultivation,
		Training:       &gachaTraining,
		Equipment:      &gachaEquipment,
		ArtifactGrades: &gachaArtifactGrades,
		Gems:           &gachaGems,
		ChipsV4:        &gachaChips,
		GoldDraw:       &gachaGoldDrawRules,
		Items:          &gachaItems,
		Carry:          &gachaCarry,
	}
	if gachaCurios.Enabled {
		bundle.Curios = &gachaCurios
	}
	contentBytes, err := common.Marshal(bundle)
	if err != nil {
		panic("failed to marshal gacha static bundle: " + err.Error())
	}
	sum := sha256.Sum256(contentBytes)
	gachaStaticCatalogVersion = hex.EncodeToString(sum[:6])
	bundle.CatalogVersion = gachaStaticCatalogVersion
	gachaStaticBundle = bundle

	dataBytes, err := common.Marshal(bundle)
	if err != nil {
		panic("failed to marshal versioned gacha static bundle: " + err.Error())
	}
	var envelope bytes.Buffer
	envelope.Grow(len(dataBytes) + 32)
	envelope.WriteString(`{"success":true,"data":`)
	envelope.Write(dataBytes)
	envelope.WriteByte('}')
	gachaStaticCatalogResponseRaw = envelope.Bytes()

	var compressed bytes.Buffer
	gzWriter, err := gzip.NewWriterLevel(&compressed, gzip.BestCompression)
	if err != nil {
		panic("failed to create gzip writer for gacha static catalog: " + err.Error())
	}
	if _, err := gzWriter.Write(gachaStaticCatalogResponseRaw); err != nil {
		panic("failed to gzip gacha static catalog: " + err.Error())
	}
	if err := gzWriter.Close(); err != nil {
		panic("failed to finalize gzip gacha static catalog: " + err.Error())
	}
	gachaStaticCatalogResponseGzip = compressed.Bytes()
}

func GachaCatalogVersion() string {
	return gachaStaticCatalogVersion
}

func GetGachaStaticCatalogPayload() (version string, raw []byte, gz []byte) {
	return gachaStaticCatalogVersion, gachaStaticCatalogResponseRaw, gachaStaticCatalogResponseGzip
}

func MergeGachaStaticCatalog(profile *GachaProfile, bundle *GachaStaticBundle) {
	if profile == nil || bundle == nil {
		return
	}
	profile.FeatureLevels = bundle.FeatureLevels
	profile.AdventureRules = bundle.AdventureRules
	profile.CaptainRules = bundle.CaptainRules
	profile.Voyage = bundle.Voyage
	profile.Difficulty = bundle.Difficulty
	profile.Dispatch = bundle.Dispatch
	profile.Vigil = bundle.Vigil
	profile.Cases = bundle.Cases
	profile.StageRewards = bundle.StageRewards
	profile.Cultivation = bundle.Cultivation
	profile.Training = bundle.Training
	profile.Equipment = bundle.Equipment
	profile.ArtifactGrades = bundle.ArtifactGrades
	profile.Gems = bundle.Gems
	profile.ChipsV4 = bundle.ChipsV4
	profile.Curios = bundle.Curios
	profile.GoldDraw = bundle.GoldDraw
	profile.Carry = bundle.Carry
	profile.Progression.DualTiers = bundle.Progression.DualTiers
	profile.Progression.MarkOffers = bundle.Progression.MarkOffers
	profile.Progression.Branches = bundle.Progression.Branches
	profile.Progression.PowerWeights = bundle.Progression.PowerWeights
	if profile.Save != nil && profile.Save.SevenDay != nil && !profile.Save.SevenDay.Expired {
		profile.SevenDay = bundle.SevenDay
	} else {
		profile.SevenDay = nil
	}
	if bundle.Items != nil {
		atlas := *bundle.Items
		if profile.Save != nil && profile.Save.Almanac != nil && len(profile.Save.Almanac.Claimed) == 1 {
			atlas.Items = maps.Clone(atlas.Items)
			for _, id := range gachaAlmanacHiddenSeasonItems {
				if profile.Save.Mats[id] == 0 && (profile.Save.Mailbox == nil || !slices.ContainsFunc(profile.Save.Mailbox.Messages, func(msg *GachaMailMessage) bool {
					return !msg.Claimed && msg.Resources[id] > 0
				})) {
					delete(atlas.Items, id)
				}
			}
		}
		profile.Items = &atlas
	}
}
