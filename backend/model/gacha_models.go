package model

import (
	"gorm.io/gorm"
	"gorm.io/gorm/schema"
)

// Credentials and browser saves are never accepted as game state. All writes
// serialize on this user's row, with a revision CAS also protecting SQLite.
type GachaPlayer struct {
	OnlineMillis    int64         `gorm:"not null;default:0"`
	LastSeenAt      int64         `gorm:"not null;default:0"`
	UserID          int           `gorm:"primaryKey;autoIncrement:false"`
	State           GachaDocument `gorm:"not null"`
	Revision        int64         `gorm:"not null"`
	Power           int           `gorm:"not null;default:0;index:idx_gacha_power"`
	PowerPortrait   string        `gorm:"type:varchar(1024);not null;default:''"`
	PowerVersion    int           `gorm:"not null;default:0"`
	ArenaPoints     int           `gorm:"not null;default:0;index:idx_gacha_arena_points"`
	FleetIndexed    bool          `gorm:"not null;default:false"`
	FleetEdition    int           `gorm:"not null;default:0"`
	FleetStars      int           `gorm:"not null;default:0;index:idx_gacha_fleet_stars"`
	FleetWins       int           `gorm:"not null;default:0;index:idx_gacha_fleet_wins"`
	FleetPortrait   string        `gorm:"type:varchar(512);not null;default:''"`
	CollectionCount int           `gorm:"not null;default:0;index:idx_gacha_collection"`
	FleetLeader     int           `gorm:"not null;default:0"`
	FleetMembers    int           `gorm:"not null;default:0;index:idx_gacha_recruitment"`
	FleetName       string        `gorm:"type:varchar(64);not null;default:''"`
	FleetWeek       string        `gorm:"type:varchar(8);not null;default:'';index:idx_gacha_fleet_score,priority:1"`
	FleetScore      int           `gorm:"not null;default:0;index:idx_gacha_fleet_score,priority:2"`
	FleetListed     bool          `gorm:"not null;default:false"`
	FleetManualApproval bool      `gorm:"not null;default:false"`
	FleetGuildLevel int           `gorm:"not null;default:0"`
	FleetMemberLimit int          `gorm:"not null;default:0"`
	CreatedAt       int64
	UpdatedAt       int64
}

// Battle playback and player mailboxes may exceed MySQL TEXT's 64 KiB limit.
type GachaDocument string

func (GachaDocument) GormDataType() string { return "string" }
func (GachaDocument) GormDBDataType(db *gorm.DB, _ *schema.Field) string {
	if db.Dialector.Name() == "mysql" {
		return "LONGTEXT"
	}
	return "TEXT"
}

type GachaAction struct {
	UserID     int           `gorm:"primaryKey;autoIncrement:false"`
	RequestID  string        `gorm:"type:varchar(36);primaryKey"`
	IntentHash string        `gorm:"type:varchar(64);not null"`
	Result     GachaDocument `gorm:"not null"`
	CreatedAt  int64         `gorm:"index:idx_gacha_action_created_at"`
}

// GachaGuild stores shared guild state independently from the founder's player row
// so concurrent guild member actions do not contend on the leader's gacha_players lock.
type GachaGuild struct {
	Code           string        `gorm:"column:guild_code;type:varchar(16);primaryKey"`
	LeaderUserID   int           `gorm:"column:leader_user_id;not null;uniqueIndex:idx_gacha_guilds_leader"`
	Name           string        `gorm:"column:name;type:varchar(64);not null;default:'';index:idx_gacha_guilds_name"`
	MemberCount    int           `gorm:"column:member_count;not null;default:0;index:idx_gacha_guilds_directory,priority:2"`
	MemberLimit    int           `gorm:"column:member_limit;not null;default:10;index:idx_gacha_guilds_directory,priority:3"`
	GuildLevel     int           `gorm:"column:guild_level;not null;default:1"`
	Listed         bool          `gorm:"column:listed;not null;default:false;index:idx_gacha_guilds_directory,priority:1"`
	ManualApproval bool          `gorm:"column:manual_approval;not null;default:false"`
	Week           string        `gorm:"column:week;type:varchar(8);not null;default:'';index:idx_gacha_guilds_score,priority:1"`
	TotalPower     int64         `gorm:"column:total_power;not null;default:0"`
	ActivityScore  int           `gorm:"column:activity_score;not null;default:0;index:idx_gacha_guilds_score,priority:2"`
	GuildRevision  int64         `gorm:"column:guild_revision;not null;default:1"`
	State          GachaDocument `gorm:"column:state;not null"`
	CreatedAt      int64         `gorm:"column:created_at;not null;default:0"`
	UpdatedAt      int64         `gorm:"column:updated_at;not null;default:0;index:idx_gacha_guilds_updated"`
}

// GachaRun 是一局副本的凭证：签发时记下关卡，结算时校验状态与有效期。
type GachaRun struct {
	ID           string        `gorm:"type:varchar(40);primaryKey" json:"id"`
	UserID       int           `gorm:"index:idx_gacha_run_user;index" json:"user_id"`
	Stage        string        `gorm:"type:varchar(48);index" json:"stage"`
	Day          string        `gorm:"type:varchar(10);index" json:"day"`
	Status       string        `gorm:"type:varchar(16);index" json:"status"`
	StartedAt    int64         `json:"started_at"`
	ExpireAt     int64         `json:"expire_at"`
	FinishedAt   int64         `json:"finished_at"`
	Stars        int           `json:"stars"`
	Quota        int           `json:"quota"`
	CardID       string        `gorm:"type:varchar(40)" json:"card_id"`
	ReadyAt      int64         `json:"ready_at"`
	Snapshot     GachaDocument `json:"-"`
	BattleReport GachaDocument `json:"-"`
	Result       GachaDocument `json:"-"`
}

// GachaCard 是站点仓库里的一张倍率卡。
type GachaCard struct {
	ID          string `gorm:"type:varchar(40);primaryKey" json:"id"`
	UserID      int    `gorm:"index:idx_gacha_card_user;index" json:"user_id"`
	Kind        string `gorm:"type:varchar(24);index" json:"kind"`
	Name        string `gorm:"type:varchar(32)" json:"name"`
	Discount    int    `json:"discount"`
	DurationMin int    `json:"duration_min"`
	Status      string `gorm:"type:varchar(16);index" json:"status"` // stored / active / used
	Stage       string `gorm:"type:varchar(48)" json:"stage"`
	ObtainedAt  int64  `json:"obtained_at"`
	ActivatedAt int64  `json:"activated_at"`
	ExpireAt    int64  `gorm:"index:idx_gacha_card_expire" json:"expire_at"`
}

// GachaDaily 记录每日副本次数与实际额度产出，两者均不设每日上限。
type GachaDaily struct {
	Day       string `gorm:"type:varchar(10);primaryKey" json:"day"`
	UserID    int    `gorm:"primaryKey" json:"user_id"`
	Runs      int    `json:"runs"`
	Quota     int    `json:"quota"`
	Cards     int    `json:"cards"`
	UpdatedAt int64  `json:"updated_at"`
}
