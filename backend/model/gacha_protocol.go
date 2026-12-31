package model

type GachaActionIntent struct {
	WhaleOrder     *WhaleOrder             `json:"whale_order,omitempty"`
	StopOnContract *bool                   `json:"stop_on_contract,omitempty"`
	Materials      map[string]int          `json:"materials,omitempty"`
	RequestID      string                  `json:"request_id"`
	Action         string                  `json:"action"`
	Count          *int                    `json:"count,omitempty"`
	GirlID         *string                 `json:"girl_id,omitempty"`
	Squad          *[]string               `json:"squad,omitempty"`
	Enabled        *bool                   `json:"enabled,omitempty"`
	ItemID         *string                 `json:"item_id,omitempty"`
	OpponentID     *int                    `json:"opponent_id,omitempty"`
	StakeE         *int                    `json:"stake_e,omitempty"`
	QueueID        *string                 `json:"queue_id,omitempty"`
	RoomID         *string                 `json:"room_id,omitempty"`
	Choice         *string                 `json:"choice,omitempty"`
	Config         *GachaProgressionConfig `json:"config,omitempty"`
}
type GachaPullResult struct {
	GirlID string `json:"girl_id"`
	IsNew  bool   `json:"is_new"`
	Dup    bool   `json:"dup"`
	Shards int    `json:"shards"`
}
type GachaActionResult struct {
	Practice         []*GachaBattleReport       `json:"practice,omitempty"`
	GoldRebate       int                        `json:"gold_rebate,omitempty"`
	Sweep            *GachaVoyageSweepReceipt   `json:"sweep,omitempty"`
	TrialDiagnosis   *GachaContractDiagnosis    `json:"trial_diagnosis,omitempty"`
	ContractPreview  *GachaContractPreview      `json:"contract_preview,omitempty"`
	ActivityBattle   *GachaActivityBattle       `json:"activity_battle,omitempty"`
	GoldDraw         *GachaGoldDrawReceipt      `json:"gold_draw,omitempty"`
	Adventure        *GachaAdventureReceipt     `json:"adventure,omitempty"`
	Exchange         *GachaTokenExchangeReceipt `json:"exchange,omitempty"`
	Ladder           *GachaLadderResult         `json:"ladder,omitempty"`
	Feed             *GachaFeedReceipt          `json:"feed,omitempty"`
	ArtifactLoot     []GachaArtifactLoot        `json:"artifact_loot,omitempty"`
	ArtifactPayment  *GachaArtifactPayment      `json:"artifact_payment,omitempty"`
	Save             *GachaGameState            `json:"save,omitempty"`
	Revision         int64                      `json:"revision"`
	BaseRevision     *int64                     `json:"base_revision,omitempty"`
	ETag             string                     `json:"etag,omitempty"`
	FullSave         *bool                      `json:"full_save,omitempty"`
	Patch            map[string]any             `json:"patch,omitempty"`
	Deleted          *GachaStateDeleted         `json:"deleted,omitempty"`
	ReceiptSlim      bool                       `json:"receipt_slim,omitempty"`
	StarPassGranted  bool                       `json:"star_pass_granted,omitempty"`
	Drops            []string                   `json:"drops,omitempty"`
	Guild            *GachaGuildView            `json:"guild,omitempty"`
	GuildBattle      *GachaGuildBattleResult    `json:"guild_battle,omitempty"`
	Results          []GachaPullResult          `json:"results,omitempty"`
	Arena            *GachaArenaResult          `json:"arena,omitempty"`
	Queue            *GachaArenaQueueView       `json:"queue,omitempty"`
	Room             *GachaArenaRoomView        `json:"room,omitempty"`
	Decomposition    *GachaShardDecomposition   `json:"decomposition,omitempty"`
	Sigil            *GachaSigil                `json:"sigil,omitempty"`
	ProgressionRules *GachaProgressionConfig    `json:"progression_rules,omitempty"`
	WorldBoss        *GachaWorldBossResult      `json:"world_boss,omitempty"`
}

type GachaVoyageSweepReceipt struct {
	Count       int            `json:"count"`
	Quota       int            `json:"quota"`
	WalletQuota *int           `json:"wallet_quota,omitempty"`
	Today       GachaDailyView `json:"today"`
}
type GachaShardDecomposition struct {
	GirlID string `json:"girl_id"`
	Shards int    `json:"shards"`
	Dust   int    `json:"dust,omitempty"`
	Rarity string `json:"rarity,omitempty"`
	ItemID string `json:"item_id,omitempty"`
	Amount int    `json:"quantity,omitempty"`
}
type GachaRunResult struct {
	// Persisted with start receipts. Older receipts default to protected health bars.
	OwnSquadOnly bool `json:"own_squad_only,omitempty"`

	ID           string                 `json:"id"`
	Stage        string                 `json:"stage"`
	ReadyAt      int64                  `json:"ready_at"`
	ExpireAt     int64                  `json:"expire_at"`
	Result       *GachaBattleReport     `json:"result"`
	Save         *GachaGameState        `json:"save,omitempty"`
	Revision     int64                  `json:"revision"`
	BaseRevision *int64                 `json:"base_revision,omitempty"`
	ETag         string                 `json:"etag,omitempty"`
	FullSave     *bool                  `json:"full_save,omitempty"`
	Patch        map[string]any         `json:"patch,omitempty"`
	Deleted      *GachaStateDeleted     `json:"deleted,omitempty"`
	ReceiptSlim  bool                   `json:"receipt_slim,omitempty"`
	Scene        *GachaRunScene         `json:"scene,omitempty"`
	Difficulty   *GachaIssuedDifficulty `json:"difficulty,omitempty"`
}
type GachaRunScene struct {
	Name      string `json:"name"`
	Img       string `json:"img"`
	StarRound int    `json:"star_round"`
}
type GachaRunSnapshot struct {
	Borrowed            *GachaBorrowReceipt          `json:"borrowed,omitempty"`
	ContractRevision    int                          `json:"contract_revision,omitempty"`
	ContractMembers     []GachaContractMember        `json:"contract_members,omitempty"`
	ContractStageKind   string                       `json:"contract_stage_kind,omitempty"`
	ContractSweep       bool                         `json:"contract_sweep,omitempty"`
	SquadSource         string                       `json:"squad_source,omitempty"`
	ContractRuleVersion int                          `json:"contract_rule_version,omitempty"`
	Difficulty          *GachaIssuedDifficulty       `json:"difficulty,omitempty"`
	StaminaDrops        []string                     `json:"stamina_drops,omitempty"`
	VoyageVersion       int                          `json:"voyage_version,omitempty"`
	ContractDay         string                       `json:"contract_day,omitempty"`
	ContractID          string                       `json:"contract_id,omitempty"`
	Witnesses           map[string]GachaVigilWitness `json:"witnesses,omitempty"`
	Version             int                          `json:"version"`
	Squad               []string                     `json:"squad"`
	MultiUsed           bool                         `json:"multi_used"`
	Mode                string                       `json:"mode,omitempty"`
	Week                string                       `json:"week,omitempty"`
	Floor               int                          `json:"floor,omitempty"`
	Route               string                       `json:"route,omitempty"`
	RulesVersion        int                          `json:"rules_version,omitempty"`
	RelicEligible       bool                         `json:"relic_eligible,omitempty"`
	ProgressionVersion  int                          `json:"progression_version,omitempty"`
	ProgressionStage    *GachaStage                  `json:"progression_stage,omitempty"`
	ProgressionGirl     string                       `json:"progression_girl,omitempty"`
	ProgressionRank     int                          `json:"progression_rank,omitempty"`
	TrainingDay         string                       `json:"training_day,omitempty"`
	DualSquads          [][]string                   `json:"dual_squads,omitempty"`
}
