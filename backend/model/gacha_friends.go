package model

import (
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Relationships belong to the game; host identities are only read. All friend
// mutations/borrow starts take the friends gate before any player row lock.
type GachaFriendLink struct {
	Low       int   `gorm:"primaryKey;autoIncrement:false;index:idx_gacha_friend_high_low,priority:2" json:"low"`
	High      int   `gorm:"primaryKey;autoIncrement:false;index:idx_gacha_friend_high_low,priority:1" json:"high"`
	Requester int   `json:"requester"`
	Accepted  bool  `json:"accepted"`
	CreatedAt int64 `json:"created_at"`
}
type GachaAssistDay struct {
	Day    string `gorm:"type:varchar(10);primaryKey"`
	UserID int    `gorm:"primaryKey;autoIncrement:false"`
	Used   bool
	Paid   int
}
type GachaFriendState struct {
	Lease       *GachaBorrowReceipt   `json:"lease,omitempty"`
	Support     string                `json:"support,omitempty"`
	Borrower    *GachaBorrowSelection `json:"borrow,omitempty"`
	Frame       bool                  `json:"frame,omitempty"`
	FrameActive bool                  `json:"frame_active,omitempty"`
}
type GachaBorrowSelection struct {
	FriendID int    `json:"friend_id"`
	GirlID   string `json:"girl_id"`
	Day      string `json:"day"`
}
type GachaFriendEntry struct {
	ID         int              `json:"id"`
	Name       string           `json:"name"`
	Accepted   bool             `json:"accepted"`
	Incoming   bool             `json:"incoming"`
	Girl       *GachaPublicGirl `json:"girl,omitempty"`
	Borrowable bool             `json:"borrowable"`
}
type GachaFriendView struct {
	Entries    []GachaFriendEntry `json:"entries"`
	Self       int                `json:"self"`
	BorrowUsed bool               `json:"borrow_used"`
	Save       *GachaGameState    `json:"save,omitempty"`
	Revision   int64              `json:"revision"`
}

func normalizeGachaFriends(s *GachaGameState, now time.Time) error {
	if s.Friends == nil {
		s.Friends = &GachaFriendState{}
	}
	f := s.Friends
	if f.Support != "" && !gachaCardOwned(s.Girls[f.Support]) || f.FrameActive && !f.Frame {
		return ErrGachaRunState
	}
	if v := f.Borrower; v != nil {
		if v.FriendID <= 0 || gachaGirl(v.GirlID) == nil {
			return ErrGachaRunState
		}
		if v.Day != gachaDay(now) {
			f.Borrower = nil
		}
	}
	if lease := f.Lease; lease != nil {
		// A loan belongs to the signed contract, whose grace period crosses
		// midnight. The daily usage row resets independently of this receipt.
		signed := dispatchContractForDay(s, lease.ContractDay, now)
		if signed == nil || signed.Revision != lease.Revision || signed.Leader != lease.GirlID || signed.Claimed || signed.Progress >= signedDispatchRule(signed).Target {
			f.Lease = nil
		}
	}
	return nil
}
func curioAllowsBorrow(own *GachaOwnedGirl) bool {
	if own == nil {
		return false
	}
	i, ok := parseGachaCurio(own.Curio)
	// Registered curios cannot leave their owner's account once awakened.
	return !ok || !curioAwake(i) || gachaCurios.Templates[i.Template].Seal != "register"
}
func friendLink(tx *gorm.DB, a, b int) (*GachaFriendLink, error) {
	var link GachaFriendLink
	err := tx.Where("low = ? AND high = ?", min(a, b), max(a, b)).First(&link).Error
	return &link, err
}

func loadUserFriendLinks(tx *gorm.DB, userID int, acceptedOnly bool) ([]GachaFriendLink, error) {
	var lowLinks []GachaFriendLink
	lowQuery := tx.Where("low = ?", userID)
	if acceptedOnly {
		lowQuery = lowQuery.Where("accepted = ?", true)
	}
	if err := lowQuery.Order("created_at ASC").Limit(100).Find(&lowLinks).Error; err != nil {
		return nil, err
	}
	var highLinks []GachaFriendLink
	highQuery := tx.Where("high = ?", userID)
	if acceptedOnly {
		highQuery = highQuery.Where("accepted = ?", true)
	}
	if err := highQuery.Order("created_at ASC").Limit(100).Find(&highLinks).Error; err != nil {
		return nil, err
	}
	links := make([]GachaFriendLink, 0, len(lowLinks)+len(highLinks))
	links = append(links, lowLinks...)
	links = append(links, highLinks...)
	slices.SortFunc(links, func(a, b GachaFriendLink) int {
		if a.CreatedAt != b.CreatedAt {
			if a.CreatedAt < b.CreatedAt {
				return -1
			}
			return 1
		}
		if a.Low != b.Low {
			return a.Low - b.Low
		}
		return a.High - b.High
	})
	if len(links) > 100 {
		links = links[:100]
	}
	return links, nil
}
func friendSource(tx *gorm.DB, id int) (*GachaGameState, string, error) {
	var user User
	if err := tx.Select("id", "status", "display_name").Where("id = ? AND deleted_at IS NULL", id).First(&user).Error; err != nil {
		return nil, "", ErrGachaOpponent
	}
	if user.Status != common.UserStatusEnabled {
		return nil, "", ErrGachaOpponent
	}
	var p GachaPlayer
	if err := tx.Where("user_id = ?", id).First(&p).Error; err != nil {
		return nil, "", ErrGachaOpponent
	}
	var s GachaGameState
	if err := decodeGachaCipherDocument([]byte(p.State), &s); err != nil {
		return nil, "", err
	}
	return &s, user.DisplayName, nil
}
func validateGachaFriendIntent(in GachaActionIntent) error {
	if in.Config != nil || in.Materials != nil || in.Squad != nil || in.StakeE != nil || in.QueueID != nil || in.RoomID != nil || in.Count != nil || in.Choice != nil || in.StopOnContract != nil {
		return ErrGachaIntent
	}
	switch in.Action {
	case "friend_request", "friend_accept", "friend_remove":
		if in.OpponentID == nil || *in.OpponentID <= 0 || in.GirlID != nil || in.ItemID != nil || in.Enabled != nil {
			return ErrGachaIntent
		}
	case "friend_support":
		if in.GirlID == nil || *in.GirlID != "" && gachaGirl(*in.GirlID) == nil || in.OpponentID != nil || in.ItemID != nil || in.Enabled != nil {
			return ErrGachaIntent
		}
	case "friend_borrow":
		if in.OpponentID == nil || *in.OpponentID <= 0 || in.GirlID == nil || gachaGirl(*in.GirlID) == nil || in.ItemID == nil || in.Enabled != nil {
			return ErrGachaIntent
		}
	case "friend_borrow_cancel":
		if in.OpponentID != nil || in.GirlID != nil || in.ItemID != nil || in.Enabled != nil {
			return ErrGachaIntent
		}
	case "friend_frame":
		if in.OpponentID != nil || in.GirlID != nil || in.ItemID != nil || in.Enabled == nil {
			return ErrGachaIntent
		}
	default:
		return ErrGachaIntent
	}
	return nil
}
func applyGachaFriendAction(userID int, in GachaActionIntent, now time.Time) (*GachaActionResult, error) {
	in.RequestID = strings.ToLower(in.RequestID)
	hash, err := gachaIntentHash(in)
	if err != nil {
		return nil, err
	}
	out := &GachaActionResult{}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if _, err := lockGachaCompetition(tx, "friends", now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		if replay, err := gachaReplayResult(tx, userID, in.RequestID, hash, out); replay || err != nil {
			return err
		}
		if err := checkGachaAccess(s, in); err != nil {
			return err
		}
		f := s.Friends
		switch in.Action {
		case "friend_support":
			if *in.GirlID != "" && (!gachaCardOwned(s.Girls[*in.GirlID]) || !curioAllowsBorrow(s.Girls[*in.GirlID])) {
				return ErrGachaCultivationLocked
			}
			f.Support = *in.GirlID
		case "friend_borrow_cancel":
			f.Borrower = nil
			f.Lease = nil
		case "friend_frame":
			if !f.Frame {
				return ErrGachaCultivationLocked
			}
			f.FrameActive = *in.Enabled
		default:
			peer := *in.OpponentID
			if peer == userID {
				return ErrGachaIntent
			}
			link, err := friendLink(tx, userID, peer)
			if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			switch in.Action {
			case "friend_request":
				if !errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrGachaCultivationLocked
				}
				if _, _, err := friendSource(tx, peer); err != nil {
					return err
				}
				for _, id := range []int{userID, peer} {
					var count int64
					if err := tx.Model(&GachaFriendLink{}).Where("low = ? OR high = ?", id, id).Count(&count).Error; err != nil {
						return err
					}
					if count >= 100 {
						return ErrGachaCapacity
					}
				}
				if err := tx.Create(&GachaFriendLink{Low: min(userID, peer), High: max(userID, peer), Requester: userID, CreatedAt: now.UnixMilli()}).Error; err != nil {
					return err
				}
			case "friend_accept":
				if err != nil || link.Accepted || link.Requester == userID {
					return ErrGachaCultivationLocked
				}
				if err := tx.Model(link).Update("accepted", true).Error; err != nil {
					return err
				}
			case "friend_remove":
				if err != nil {
					return ErrGachaCultivationLocked
				}
				if err := tx.Delete(link).Error; err != nil {
					return err
				}
				if f.Borrower != nil && f.Borrower.FriendID == peer {
					f.Borrower = nil
				}
			case "friend_borrow":
				if !contractFeature(s, "borrow") || err != nil || !link.Accepted || *in.ItemID != gachaDay(now) {
					return ErrGachaCultivationLocked
				}
				if signed, day := activeGachaContract(s); signed != nil && f.Lease != nil && f.Lease.ContractDay == day && f.Lease.Revision == signed.Revision {
					return ErrGachaCultivationLocked
				}
				var day GachaAssistDay
				if err := tx.Where("day = ? AND user_id = ?", gachaDay(now), userID).Find(&day).Error; err != nil {
					return err
				}
				if day.Used {
					return ErrGachaProgressionLimit
				}
				source, _, err := friendSource(tx, peer)
				if err != nil {
					return err
				}
				if source.Friends == nil || source.Friends.Support != *in.GirlID || !gachaCardOwned(source.Girls[*in.GirlID]) || !curioAllowsBorrow(source.Girls[*in.GirlID]) {
					return ErrGachaCultivationLocked
				}
				f.Borrower = &GachaBorrowSelection{FriendID: peer, GirlID: *in.GirlID, Day: gachaDay(now)}
			}
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		out.Save, out.Revision = s, p.Revision
		out.Drops = []string{"好友配置已保存"}
		return recordGachaAction(tx, userID, in.RequestID, hash, out, now)
	})
	return out, err
}
func GetGachaFriends(userID int, now time.Time) (*GachaFriendView, error) {
	return GetGachaFriendsWithOptions(userID, false, now)
}

func GetGachaFriendsWithOptions(userID int, omitSave bool, now time.Time) (*GachaFriendView, error) {
	buildView := func(tx *gorm.DB, p *GachaPlayer, s *GachaGameState) (*GachaFriendView, error) {
		out := &GachaFriendView{Self: userID, Entries: []GachaFriendEntry{}, Revision: p.Revision}
		links, err := loadUserFriendLinks(tx, userID, false)
		if err != nil {
			return nil, err
		}
		for _, link := range links {
			id := link.Low
			if id == userID {
				id = link.High
			}
			source, name, err := friendSource(tx, id)
			if err != nil {
				if errors.Is(err, ErrGachaOpponent) {
					continue
				}
				return nil, err
			}
			e := GachaFriendEntry{ID: id, Name: name, Accepted: link.Accepted, Incoming: link.Requester != userID}
			if link.Accepted && source.Friends != nil {
				own := source.Girls[source.Friends.Support]
				if gachaCardOwned(own) {
					e.Girl = &GachaPublicGirl{ID: source.Friends.Support, Level: own.Level, Star: own.Star}
					e.Borrowable = curioAllowsBorrow(own)
				}
			}
			out.Entries = append(out.Entries, e)
		}
		var day GachaAssistDay
		if err := tx.Where("day = ? AND user_id = ?", gachaDay(now), userID).Find(&day).Error; err != nil {
			return nil, err
		}
		out.BorrowUsed = day.Used
		if !omitSave {
			out.Save = s
		}
		return out, nil
	}

	p, s, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
	if err != nil {
		return nil, err
	}
	if !dirty && !needsInit {
		return buildView(DB, p, s)
	}

	var out *GachaFriendView
	err = gachaTransaction(func(tx *gorm.DB) error {
		lockedPlayer, lockedState, err := loadGachaPlayerForUpdate(tx, userID, now)
		if err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, lockedPlayer, lockedState, now); err != nil {
			return err
		}
		out, err = buildView(tx, lockedPlayer, lockedState)
		return err
	})
	return out, err
}

func selectedBorrowLeader(s *GachaGameState, id string) bool {
	return s.Friends != nil && s.Friends.Borrower != nil && s.Friends.Borrower.GirlID == id && s.Friends.Borrower.Day == s.Daily.Date
}

func prepareGachaBorrow(tx *gorm.DB, userID int, s *GachaGameState, stage *GachaStage, snap *GachaRunSnapshot, now time.Time) (*gachaCombatUnit, bool, error) {
	if s.Friends == nil {
		return nil, false, nil
	}
	signed, day := activeGachaContract(s)
	// Selecting a future loan must not prevent unrelated game modes or
	// ordinary stages from using the player's own team.
	if signed == nil || signed.Claimed || signed.Progress >= signedDispatchRule(signed).Target || !contractStageMatches(signed, stage, snap) {
		return nil, false, nil
	}
	if lease := s.Friends.Lease; lease != nil && signed != nil && lease.ContractDay == day && lease.Revision == signed.Revision && signed.Leader == lease.GirlID && !signed.Claimed && signed.Progress < signedDispatchRule(signed).Target && snap.Mode == "" {
		if len(snap.Squad) == 0 || slices.Contains(snap.Squad[1:], lease.GirlID) {
			return nil, false, ErrGachaTeam
		}
		raw, err := common.Marshal(lease.Defense)
		if err != nil {
			return nil, false, err
		}
		var frozen GachaAdventureDefense
		if err := common.Unmarshal(raw, &frozen); err != nil {
			return nil, false, err
		}
		units, err := gachaSquadUnits(frozen.state(), "ally", "a")
		if err != nil {
			return nil, false, err
		}
		units[0].GachaBattleUnit = lease.Unit
		snap.Borrowed = lease
		snap.Squad = append([]string{lease.GirlID}, snap.Squad[1:]...)
		return units[0], false, nil
	}
	if s.Friends.Borrower == nil {
		return nil, false, nil
	}
	choice := s.Friends.Borrower
	if signed.Leader != choice.GirlID {
		return nil, false, nil
	}
	if !contractFeature(s, "borrow") || choice.Day != gachaDay(now) || len(snap.Squad) == 0 {
		return nil, false, ErrGachaCultivationLocked
	}
	link, err := friendLink(tx, userID, choice.FriendID)
	if err != nil || !link.Accepted {
		return nil, false, ErrGachaOpponent
	}
	source, _, err := friendSource(tx, choice.FriendID)
	if err != nil {
		return nil, false, err
	}
	if source.Friends == nil || source.Friends.Support != choice.GirlID || !gachaCardOwned(source.Girls[choice.GirlID]) || !curioAllowsBorrow(source.Girls[choice.GirlID]) {
		return nil, false, ErrGachaCultivationLocked
	}
	var usage GachaAssistDay
	if err := tx.Where("day = ? AND user_id = ?", gachaDay(now), userID).Find(&usage).Error; err != nil {
		return nil, false, err
	}
	if usage.Used {
		return nil, false, ErrGachaProgressionLimit
	}
	level := 0
	for _, id := range snap.Squad {
		if !gachaCardOwned(s.Girls[id]) {
			return nil, false, ErrGachaTeam
		}
		level += s.Girls[id].Level
	}
	capLevel := level/len(snap.Squad) + 5
	source.Squad = []string{choice.GirlID}
	source.Daily.GuildTreeBP = s.Daily.GuildTreeBP
	defense := adventureDefense(source)
	defense.Girls[choice.GirlID].Level = min(defense.Girls[choice.GirlID].Level, capLevel)
	units, err := gachaSquadUnits(defense.state(), "ally", "a")
	if err != nil {
		return nil, false, err
	}
	u := units[0]
	// Cap each final numeric stat by the borrower's current team's average,
	// scaled by the same five-level allowance. Equipment cannot bypass this.
	reference := *s
	reference.Squad = slices.Clone(snap.Squad)
	team, err := gachaSquadUnits(&reference, "ally", "a")
	if err != nil {
		return nil, false, err
	}
	capBorrowStats(u, team, capLevel, max(1, level/len(team)))
	squad := append([]string{choice.GirlID}, snap.Squad[1:]...)
	if slices.Contains(squad[1:], choice.GirlID) {
		return nil, false, ErrGachaTeam
	}
	snap.Squad, snap.ContractDay = squad, day
	snap.Borrowed = &GachaBorrowReceipt{FriendID: choice.FriendID, GirlID: choice.GirlID, LevelCap: capLevel, Unit: u.GachaBattleUnit, Defense: defense, Day: gachaDay(now), ContractDay: day, Revision: signed.Revision}
	return u, true, nil
}

func commitGachaBorrow(tx *gorm.DB, userID int, s *GachaGameState, receipt *GachaBorrowReceipt, now time.Time) error {
	if receipt == nil {
		return nil
	}
	if s.Friends == nil || s.Friends.Borrower == nil || s.Friends.Borrower.FriendID != receipt.FriendID || s.Friends.Borrower.GirlID != receipt.GirlID || s.Friends.Borrower.Day != gachaDay(now) {
		return ErrGachaConcurrent
	}
	if !contractFeature(s, "borrow") {
		return ErrGachaCultivationLocked
	}
	link, err := friendLink(tx, userID, receipt.FriendID)
	if err != nil || !link.Accepted {
		return ErrGachaOpponent
	}
	source, _, err := friendSource(tx, receipt.FriendID)
	if err != nil {
		return err
	}
	if source.Friends == nil || source.Friends.Support != receipt.GirlID || !gachaCardOwned(source.Girls[receipt.GirlID]) || !curioAllowsBorrow(source.Girls[receipt.GirlID]) {
		return ErrGachaCultivationLocked
	}
	var usage GachaAssistDay
	if err := tx.Where("day = ? AND user_id = ?", gachaDay(now), userID).Find(&usage).Error; err != nil {
		return err
	}
	if usage.Used {
		return ErrGachaProgressionLimit
	}
	if err := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "day"}, {Name: "user_id"}}, DoUpdates: clause.Assignments(map[string]any{"used": true})}).Create(&GachaAssistDay{Day: gachaDay(now), UserID: userID, Used: true}).Error; err != nil {
		return err
	}
	var lender GachaAssistDay
	if err := tx.Where("day = ? AND user_id = ?", gachaDay(now), receipt.FriendID).Find(&lender).Error; err != nil {
		return err
	}
	if lender.Paid < 5 {
		lender.Day, lender.UserID = gachaDay(now), receipt.FriendID
		lender.Paid++
		if err := tx.Save(&lender).Error; err != nil {
			return err
		}
		if err := queueGachaCompetitionMail(tx, receipt.FriendID, fmt.Sprintf("assist:%s:%d", gachaDay(now), userID), "好友助战酬谢", 0, map[string]int{"gold": 200 * gachaGoldUnit}, now); err != nil {
			return err
		}
	}
	s.Friends.Borrower = nil
	s.Friends.Lease = receipt
	return nil
}

func issueGachaBorrow(tx *gorm.DB, userID int, s *GachaGameState, stage *GachaStage, snap *GachaRunSnapshot, now time.Time) (*gachaCombatUnit, error) {
	unit, isNewBorrow, err := prepareGachaBorrow(tx, userID, s, stage, snap, now)
	if err != nil || !isNewBorrow {
		return unit, err
	}
	if err := commitGachaBorrow(tx, userID, s, snap.Borrowed, now); err != nil {
		return nil, err
	}
	return unit, nil
}

type GachaBorrowReceipt struct {
	Day         string                `json:"day"`
	ContractDay string                `json:"contract_day"`
	Revision    int                   `json:"revision"`
	FriendID    int                   `json:"friend_id"`
	GirlID      string                `json:"girl_id"`
	LevelCap    int                   `json:"level_cap"`
	Unit        GachaBattleUnit       `json:"unit"`
	Defense     GachaAdventureDefense `json:"defense"`
}

func capBorrowStats(u *gachaCombatUnit, team []*gachaCombatUnit, capLevel, average int) {
	cap := func(value int, get func(*gachaCombatUnit) int) int {
		sum := 0
		for _, v := range team {
			sum += get(v)
		}
		return min(value, max(1, sum*capLevel/(len(team)*average)))
	}
	u.MaxHP = cap(u.MaxHP, func(v *gachaCombatUnit) int { return v.MaxHP })
	u.HP = u.MaxHP
	u.Atk = cap(u.Atk, func(v *gachaCombatUnit) int { return v.Atk })
	u.SpAtk = cap(u.SpAtk, func(v *gachaCombatUnit) int { return v.SpAtk })
	u.Def = cap(u.Def, func(v *gachaCombatUnit) int { return v.Def })
	u.SpDef = cap(u.SpDef, func(v *gachaCombatUnit) int { return v.SpDef })
	u.Spd = cap(u.Spd, func(v *gachaCombatUnit) int { return v.Spd })
	u.CR = cap(u.CR, func(v *gachaCombatUnit) int { return v.CR })
	u.CD = cap(u.CD, func(v *gachaCombatUnit) int { return v.CD })
	u.EHR = cap(u.EHR, func(v *gachaCombatUnit) int { return v.EHR })
	u.Res = cap(u.Res, func(v *gachaCombatUnit) int { return v.Res })
	u.Shield = min(u.Shield, u.MaxHP*40/100)
}

func ownedRunSquad(snap *GachaRunSnapshot) []string {
	if snap.Borrowed == nil {
		return snap.Squad
	}
	return slices.DeleteFunc(slices.Clone(snap.Squad), func(id string) bool { return id == snap.Borrowed.GirlID })
}
