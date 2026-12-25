package model

import (
	"errors"
	"slices"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// One row per player/tier/week. Freeze the accepted friends at first completion
// so deleting friends cannot improve the previous week's cosmetic eligibility.
type GachaDualScore struct {
	Week    string        `gorm:"type:varchar(8);primaryKey;index:idx_gacha_dual_score_pending,priority:3" json:"week"`
	Tier    string        `gorm:"type:varchar(16);primaryKey" json:"tier"`
	UserID  int           `gorm:"primaryKey;autoIncrement:false;index:idx_gacha_dual_score_pending,priority:1" json:"user_id"`
	Name    string        `gorm:"type:varchar(128)" json:"name"`
	Rounds  int           `json:"rounds"`
	Score   int           `json:"score"`
	Circle  GachaDocument `json:"-"`
	Awarded bool          `json:"awarded"`
	Settled bool          `gorm:"index:idx_gacha_dual_score_pending,priority:2" json:"settled"`
}
type GachaDualFriendView struct {
	Week     string           `json:"week"`
	Rows     []GachaDualScore `json:"rows"`
	Save     *GachaGameState  `json:"save"`
	Revision int64            `json:"revision"`
}

func acceptedFriendIDs(tx *gorm.DB, userID int) ([]int, error) {
	links, err := loadUserFriendLinks(tx, userID, true)
	if err != nil {
		return nil, err
	}
	ids := []int{userID}
	for _, l := range links {
		id := l.Low
		if id == userID {
			id = l.High
		}
		ids = append(ids, id)
	}
	slices.Sort(ids)
	return ids, nil
}
func recordGachaDualScore(tx *gorm.DB, userID int, s *GachaGameState) error {
	d := s.Progression.DualWings
	if d == nil || d.Phase != 2 {
		return nil
	}
	var row GachaDualScore
	if err := tx.Where("week = ? AND tier = ? AND user_id = ?", d.Week, d.Tier, userID).Find(&row).Error; err != nil {
		return err
	}
	if row.UserID == 0 {
		ids, err := acceptedFriendIDs(tx, userID)
		if err != nil {
			return err
		}
		raw, err := common.Marshal(ids)
		if err != nil {
			return err
		}
		var user User
		if err := tx.Select("id", "display_name").First(&user, userID).Error; err != nil {
			return err
		}
		row = GachaDualScore{Week: d.Week, Tier: d.Tier, UserID: userID, Name: user.DisplayName, Rounds: d.Rounds, Score: d.Score, Circle: GachaDocument(raw)}
	} else {
		row.Rounds = min(row.Rounds, d.Rounds)
		row.Score = max(row.Score, d.Score)
	}
	return tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "week"}, {Name: "tier"}, {Name: "user_id"}}, DoUpdates: clause.AssignmentColumns([]string{"rounds", "score"})}).Create(&row).Error
}
func dualFriendWinner(self GachaDualScore, rows []GachaDualScore) bool {
	if len(rows) < 2 {
		return false
	}
	fast, best := true, true
	for _, v := range rows {
		if v.UserID == self.UserID {
			continue
		}
		if v.Rounds < self.Rounds || v.Rounds == self.Rounds && v.UserID < self.UserID {
			fast = false
		}
		if v.Score > self.Score || v.Score == self.Score && v.UserID < self.UserID {
			best = false
		}
	}
	return fast || best
}
func GetGachaDualFriends(userID int, week string, now time.Time) (*GachaDualFriendView, error) {
	if week == "previous" {
		week = gachaWeekKey(now.AddDate(0, 0, -7))
	}
	if week == "" {
		week = gachaWeekKey(now)
	}
	if !validGachaWeek(week) || week > gachaWeekKey(now) {
		return nil, ErrGachaIntent
	}
	currentWeek := gachaWeekKey(now)
	p, s, dirty, needsInit, err := loadGachaPlayerReadOnly(DB, userID, now)
	if err != nil {
		return nil, err
	}
	if !dirty && !needsInit {
		var pendingCheck struct{ UserID int }
		pendingErr := DB.Model(&GachaDualScore{}).Select("user_id").
			Where("user_id = ? AND settled = ? AND week < ?", userID, false, currentWeek).
			Limit(1).Take(&pendingCheck).Error
		if errors.Is(pendingErr, gorm.ErrRecordNotFound) {
			ids, err := acceptedFriendIDs(DB, userID)
			if err != nil {
				return nil, err
			}
			out := &GachaDualFriendView{Week: week, Rows: []GachaDualScore{}, Save: s, Revision: p.Revision}
			if err := DB.Where("week = ? AND user_id IN ?", week, ids).Order("tier ASC, score DESC, rounds ASC, user_id ASC").Find(&out.Rows).Error; err != nil {
				return nil, err
			}
			return out, nil
		} else if pendingErr != nil {
			return nil, pendingErr
		}
	}
	out := &GachaDualFriendView{Week: week, Rows: []GachaDualScore{}}
	err = gachaTransaction(func(tx *gorm.DB) error {
		if _, err := lockGachaCompetition(tx, "friends", now); err != nil {
			return err
		}
		p, s, err := loadGachaPlayer(tx, userID, now)
		if err != nil {
			return err
		}
		// Every access settles all previously completed weeks, including offline gaps.
		var pending []GachaDualScore
		if err := tx.Where("user_id = ? AND settled = ? AND week < ?", userID, false, currentWeek).Order("week ASC").Limit(100).Find(&pending).Error; err != nil {
			return err
		}
		for _, self := range pending {
			var ids []int
			if err := common.Unmarshal([]byte(self.Circle), &ids); err != nil {
				return err
			}
			var rows []GachaDualScore
			if err := tx.Where("week = ? AND tier = ? AND user_id IN ?", self.Week, self.Tier, ids).Find(&rows).Error; err != nil {
				return err
			}
			award := dualFriendWinner(self, rows)
			if award {
				s.Friends.Frame = true
			}
			if err := tx.Model(&self).Updates(map[string]any{"settled": true, "awarded": award}).Error; err != nil {
				return err
			}
		}
		ids, err := acceptedFriendIDs(tx, userID)
		if err != nil {
			return err
		}
		if err := tx.Where("week = ? AND user_id IN ?", week, ids).Order("tier ASC, score DESC, rounds ASC, user_id ASC").Find(&out.Rows).Error; err != nil {
			return err
		}
		if err := storeGachaPlayer(tx, p, s, now); err != nil {
			return err
		}
		out.Save, out.Revision = s, p.Revision
		return nil
	})
	return out, err
}
