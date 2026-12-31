package model

import (
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
)

var (
	ErrGachaMailUnavailable = errors.New("mail attachment unavailable")
	ErrGachaMailboxFull     = errors.New("mailbox has too many unclaimed attachments")
	ErrGachaRedeemCode      = errors.New("gift code unavailable")
)

type GachaMailMessage struct {
	ID        string         `json:"id"`
	Title     string         `json:"title"`
	Body      string         `json:"body"`
	Sender    string         `json:"sender"`
	CreatedAt int64          `json:"created_at"`
	Resources map[string]int `json:"resources"`
	CaptainXP int            `json:"captain_xp,omitempty"`
	Read      bool           `json:"read"`
	Claimed   bool           `json:"claimed"`
}

type GachaMailbox struct {
	Messages      []*GachaMailMessage `json:"messages"`
	Redeemed      map[string]bool     `json:"redeemed"`
	DailyRedeemed map[string]string   `json:"daily_redeemed,omitempty"`
}

type gachaGiftCode struct {
	Daily     bool           `json:"daily,omitempty"`
	ID        string         `json:"id"`
	Code      string         `json:"code"`
	Name      string         `json:"name"`
	Starts    string         `json:"starts"`
	Ends      string         `json:"ends"`
	Resources map[string]int `json:"resources"`
}

//go:embed catalogs/gacha_mail.json
var gachaGiftJSON []byte

var gachaGiftCodes = func() []gachaGiftCode {
	var codes []gachaGiftCode
	if err := common.Unmarshal(gachaGiftJSON, &codes); err != nil {
		panic(err)
	}
	for _, gift := range codes {
		scaleGachaGold(gift.Resources)
		for id := range gift.Resources {
			if strings.HasPrefix(id, "shard:") {
				panic("gift codes cannot replace card acquisition sources")
			}
		}
	}
	return codes
}()

func syncGachaMailbox(state *GachaGameState) error {
	if state.Mailbox == nil {
		state.Mailbox = &GachaMailbox{Messages: []*GachaMailMessage{}, Redeemed: map[string]bool{}}
	}
	if state.Mailbox.Messages == nil || state.Mailbox.Redeemed == nil || len(state.Mailbox.Messages) > 400 {
		return ErrGachaRunState
	}
	if state.Mailbox.DailyRedeemed == nil {
		state.Mailbox.DailyRedeemed = map[string]string{}
	}
	seen := map[string]bool{}
	for _, message := range state.Mailbox.Messages {
		if message == nil || message.ID == "" || seen[message.ID] || message.CreatedAt <= 0 || message.CaptainXP < 0 || message.CaptainXP > gachaMaxResource {
			return ErrGachaRunState
		}
		seen[message.ID] = true
		// 首关后用未领取的启航赠礼补足召唤等级，伙伴也能在第二战前升级。
		// 兼容已发出的旧邮件，不重发已领取或删除的礼包。
		if message.ID == "welcome:v1" && !message.Claimed && message.CaptainXP == 0 &&
			state.Cleared[gachaVoyage.Chapters[0].Routes["story"][0]] && state.Captain != nil && state.Captain.Level < gachaFeatureLevels["gacha"] {
			xp := -state.Captain.XP
			for level := state.Captain.Level; level < gachaFeatureLevels["gacha"]; level++ {
				xp += gachaCaptainCost(level)
			}
			message.CaptainXP = xp
		}
		for resource, amount := range message.Resources {
			if _, ok := gachaIssuedResource(state, resource); !ok || amount < 1 || amount > gachaResourceLimit(resource) {
				return ErrGachaRunState
			}
		}
	}
	return nil
}

// The delivery receipt and message are persisted together under the player lock.
// Claimed messages may be deleted, while the account's delivery receipt survives.
func deliverGachaAnnouncement(state *GachaGameState, now time.Time, starts, id, title, body string, resources map[string]int) (bool, error) {
	if gachaDay(now) < starts {
		return false, nil
	}
	if err := syncGachaMailbox(state); err != nil {
		return false, err
	}
	if state.Mailbox.Redeemed[id] {
		return false, nil
	}
	for _, message := range state.Mailbox.Messages {
		if message.ID == id {
			state.Mailbox.Redeemed[id] = true
			return true, nil
		}
	}
	if err := sendGachaMail(state, id, title, body, resources, 0, now); err != nil {
		if errors.Is(err, ErrGachaMailboxFull) {
			// Preserve the announcement and retry after the player frees space.
			return false, nil
		}
		return false, err
	}
	state.Mailbox.Redeemed[id] = true
	return true, nil
}

func syncGachaUpdateMailbox(state *GachaGameState, now time.Time) (bool, error) {
	const title = "版本更新公告与全服好礼"
	const body = "亲爱的船长，本次游戏更新已完成！新增试炼之塔、公会战与赏金竞技场，扩展冒险之路与「百骸迁居录」副本内容，新增伙伴卡牌，并更新主页、公会、编队与培养等界面。试炼商店每周提供4位随机英雄的精选碎片，培养物资独立展示。已修复部分页面无法拖动或滚动、抽奖与领取奖励后不显示结果，以及缺失战斗函数导致对战卡死、异常判为平局的问题。感谢各位船长的支持！现向全体玩家赠送：限定券×5、120体力礼包×1、代币×300。请领取邮件附件，体力礼包领取后保存在背包中，可按需使用。祝各位船长冒险顺利！"
	resources := map[string]int{"limited_ticket": 5, "stamina_pack_120": 1, "token": 300}
	return deliverGachaAnnouncement(state, now, "2026-12-08", "system:update:2026-12-08", title, body, resources)
}

func syncGachaMobileUIMaintenanceMailbox(state *GachaGameState, now time.Time) (bool, error) {
	const title = "移动端界面修复致歉与维护补偿"
	const body = "亲爱的船长：\n近期游戏在手机上出现首页布局拥挤、部分按钮遮挡、页面超出屏幕等问题，影响了大家的游玩体验。对此我们深表歉意，也感谢各位船长的反馈与耐心等待。\n本次已针对首页资源栏、快捷入口、看板与编队入口、底部导航、赏金竞技场、试炼之塔和培养界面完成适配修复，并检查了其他页面在手机竖屏、横屏下的布局与操作。\n现向全体船长发放维护补偿：120体力礼包×1、初级万能宝石强化石×10、初级万能芯片强化石×10、初级万能奇物强化石×10、限定券×5、招募券×10。\n请领取本邮件附件。120体力礼包领取后保存在背包中，可按需使用。再次为此次不便向大家道歉，感谢大家对星霜少女的支持！"
	resources := map[string]int{"stamina_pack_120": 1, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10, "limited_ticket": 5, "permits": 10}
	return deliverGachaAnnouncement(state, now, "2026-12-09", "system:maintenance:2026-12-09:mobile-ui", title, body, resources)
}

func syncGachaShopUIMaintenanceMailbox(state *GachaGameState, now time.Time) (bool, error) {
	const title = "界面维护更新与补给好礼"
	const body = "亲爱的船长：\n本次维护优化了部分界面的布局与操作，修复了商店商品详情与品质边框的显示问题。现在可以按名称查找伙伴，也可以在兑换前核对消耗和剩余库存。我们会继续根据大家的反馈，调整按钮、提示和操作步骤，让日常补给更方便。感谢各位船长的耐心与支持！\n随信送上限定召唤券×5、常驻召唤券×10、120体力礼包×3，以及初级万能宝石强化石、初级万能芯片强化石、初级万能奇物强化石各10个。请在邮箱领取附件，体力礼包可在需要时打开。"
	resources := map[string]int{"limited_ticket": 5, "permits": 10, "stamina_pack_120": 3, "gem_xp_1": 10, "chip_xp_1": 10, "curio_xp_1": 10}
	return deliverGachaAnnouncement(state, now, "2026-12-10", "system:maintenance:2026-12-10:shop-ui", title, body, resources)
}

func syncGachaHarborExpansionMailbox(state *GachaGameState, now time.Time) (bool, error) {
	const title = "大型版本更新公告 · 极光晨港焕新与多玩法扩展"
	const body = "亲爱的船长：\n本次大型更新已完成，现为您汇总主要更新内容：\n" +
		"1. 全站 UI 焕新与美术升级：重构「极光晨港」母港与十余个核心功能界面，兼顾桌面端与手机端体验；重绘 40 余枚物品图标、龙音／星墙／织星／海璃高清立绘，以及前四章敌怪与新首领美术。\n" +
		"2. 新手引导与循序解锁：新增 1 级账号五步启航指引与新号迎新赠礼，上线 Lv.2–Lv.90 阶梯式功能解锁体系。\n" +
		"3. 世界首领「葬星讨伐」（30 级开放）：每日 08:00–23:00 全服迎战「万骸噬日皇·烬穹」，23:05 结算日榜发奖；支持每日 3 次挑战、快速追击、三阶段形态与双翼部位破坏，产出里程碑、排行、击杀尾刀及全服庆贺奖励。\n" +
		"4. 鲸背灯市（90 级开放）：上线八港二十四特产海上跑商，每日发放 10 张船票（上限 30 张），提供实盘航行、自由试航与教学航线。\n" +
		"5. 七日挑战与航季手册：2 级开启 14 天「七日挑战」成长线，25 级开启按自然月轮换的 60 级「航季手册 · 同舟归港」，可获限定召唤券、三系自选箱、归港心愿箱与纪念外观。\n" +
		"6. 剧情与主线扩充：前四章重制为「第十三声钟」剧情并实装 7 名全新首领（含双形态演出）；第 14–23 章主线扩充至每章 8 关（共新增 50 关），老存档通行资格不受影响。\n" +
		"7. 养成深化与福利减负：开放潜能节点升级（1–10 级）；公会战排位岛屿产出升级；卡牌商店万能石及刷新消耗减半，赏金商店改为每周 6 席轮换，每日签到、在线时长与竞技场榜首奖励同步优化。\n" +
		"感谢各位船长的陪伴与支持！随信送上更新好礼：限定召唤券×5、金币×10,000、装备强化随机礼包×1、120体力礼包×1。请点击下方「领取附件」查收，礼包类道具领取后保存在背包中，可按需开启。祝各位船长航程顺利！"
	resources := map[string]int{
		"limited_ticket":    5,
		"gold":              10_000 * gachaGoldUnit,
		"gear_material_box": 1,
		"stamina_pack_120":  1,
	}
	return deliverGachaAnnouncement(state, now, "2026-12-22", "system:update:2026-12-22:harbor-expansion", title, body, resources)
}

func gachaMailResource(state *GachaGameState, id string) (int, bool) {
	if strings.HasPrefix(id, "shard:") {
		return 0, false
	}
	return gachaIssuedResource(state, id)
}

func gachaIssuedResource(state *GachaGameState, id string) (int, bool) {
	switch id {
	case "gold":
		return state.Gold, true
	case "stamina":
		return state.Stamina, true
	case "token":
		return state.Token, true
	case "multi":
		return state.Multi, true
	case "permits":
		if state.Progression != nil {
			return state.Progression.Permits, true
		}
		return 0, true
	case "marks":
		if state.Progression != nil {
			return state.Progression.Marks, true
		}
		return 0, true
	}
	if cardID, shard := strings.CutPrefix(id, "shard:"); shard {
		if gachaGirl(cardID) == nil {
			return 0, false
		}
		if own := state.Girls[cardID]; own != nil {
			return own.Shards, true
		}
		return 0, true
	}
	_, exists := gachaItems.Items[id]
	return state.Mats[id], exists
}

func setGachaMailResource(state *GachaGameState, id string, amount int) {
	switch id {
	case "gold":
		state.Gold = amount
	case "stamina":
		state.Stamina = amount
	case "token":
		state.Token = amount
	case "multi":
		state.Multi = amount
	case "permits":
		state.Progression.Permits = amount
	case "marks":
		state.Progression.Marks = amount
	default:
		if cardID, shard := strings.CutPrefix(id, "shard:"); shard {
			if state.Girls[cardID] == nil {
				state.Girls[cardID] = &GachaOwnedGirl{Gems: newGachaGemSlots()}
			}
			state.Girls[cardID].Shards = amount
		} else {
			state.Mats[id] = amount
		}
	}
}

func gachaMailResourceName(id string) string {
	if name := map[string]string{"gold": "金币", "stamina": "体力", "token": "代币", "multi": "双倍卡", "permits": "招募券", "marks": "契约印"}[id]; name != "" {
		return name
	}
	if cardID, shard := strings.CutPrefix(id, "shard:"); shard {
		return gachaGirl(cardID).Name + "碎片"
	}
	if item := gachaItems.Items[id]; item.Name != "" {
		return item.Name
	}
	return id
}

func sendGachaMail(state *GachaGameState, id, title, body string, resources map[string]int, captainXP int, now time.Time) error {
	if err := syncGachaMailbox(state); err != nil {
		return err
	}
	if captainXP < 0 || captainXP > gachaMaxResource {
		return ErrGachaRunState
	}
	for resource, amount := range resources {
		if _, ok := gachaMailResource(state, resource); !ok || amount < 1 || amount > gachaResourceLimit(resource) {
			return ErrGachaRunState
		}
	}
	pending := 0
	for _, message := range state.Mailbox.Messages {
		if message.ID == id {
			return ErrGachaMailUnavailable
		}
		if !message.Claimed {
			pending++
		}
	}
	if pending >= 200 {
		if strings.HasPrefix(id, "daily:") || strings.HasPrefix(id, "battle:") || strings.HasPrefix(id, "ladder:") || strings.HasPrefix(id, "wb_dawn_") || strings.HasPrefix(id, "wb_rank_") {
			return mergeGachaAutomaticMail(state, resources, captainXP, now)
		}
		return ErrGachaMailboxFull
	}
	if len(state.Mailbox.Messages) >= 400 {
		for index, message := range state.Mailbox.Messages {
			if message.Claimed {
				state.Mailbox.Messages = slices.Delete(state.Mailbox.Messages, index, index+1)
				break
			}
		}
	}
	state.Mailbox.Messages = append(state.Mailbox.Messages, &GachaMailMessage{ID: id, Title: title, Body: body, Sender: "星霜港航务署", CreatedAt: now.UnixMilli(), Resources: maps.Clone(resources), CaptainXP: captainXP})
	return nil
}

func mergeGachaAutomaticMail(state *GachaGameState, resources map[string]int, captainXP int, now time.Time) error {
	var summary *GachaMailMessage
	for _, message := range state.Mailbox.Messages {
		if message.ID == "system:overflow" && !message.Claimed {
			summary = message
			break
		}
	}
	if summary == nil {
		state.Mailbox.Messages = slices.DeleteFunc(state.Mailbox.Messages, func(message *GachaMailMessage) bool { return message.ID == "system:overflow" && message.Claimed })
		if len(state.Mailbox.Messages) >= 400 {
			for index, message := range state.Mailbox.Messages {
				if message.Claimed {
					state.Mailbox.Messages = slices.Delete(state.Mailbox.Messages, index, index+1)
					break
				}
			}
		}
		summary = &GachaMailMessage{ID: "system:overflow", Title: "系统与排名奖励汇总", Body: "待领邮件较多，后续自动发放的奖励合并保存在此。跨日仍可收取。", Sender: "星霜港航务署", CreatedAt: now.UnixMilli(), Resources: map[string]int{}}
		state.Mailbox.Messages = append(state.Mailbox.Messages, summary)
	}
	if summary.CaptainXP > gachaMaxResource-captainXP {
		return ErrGachaCapacity
	}
	for resource, amount := range resources {
		if summary.Resources[resource] > gachaResourceLimit(resource)-amount {
			return ErrGachaCapacity
		}
	}
	for resource, amount := range resources {
		summary.Resources[resource] += amount
	}
	summary.CaptainXP += captainXP
	summary.Read = false
	return nil
}

func validateGachaMailIntent(intent GachaActionIntent) error {
	if intent.Count != nil || intent.GirlID != nil || intent.Squad != nil || intent.Enabled != nil || intent.OpponentID != nil || intent.StakeE != nil || intent.QueueID != nil || intent.RoomID != nil || intent.Config != nil || intent.Choice != nil || intent.Materials != nil {
		return ErrGachaIntent
	}
	if intent.Action == "mail_all" || intent.Action == "mail_delete_read" {
		if intent.ItemID == nil {
			return nil
		}
		return ErrGachaIntent
	}
	if intent.ItemID == nil || len(*intent.ItemID) < 1 {
		return ErrGachaIntent
	}
	if (intent.Action == "mail_read" || intent.Action == "mail_claim") && len(*intent.ItemID) <= 100 {
		return nil
	}
	if intent.Action == "redeem_code" && len(*intent.ItemID) <= gachaRedeemCodeLimit {
		code := strings.TrimSpace(*intent.ItemID)
		if len(code) <= 40 || strings.HasPrefix(code, gachaSealedGiftPrefix) || strings.HasPrefix(code, gachaLegacyGiftPrefix) {
			return nil
		}
	}
	return ErrGachaIntent
}

const gachaHarborGiftPrefix = "harbor-"
const gachaHarborSupplyID = gachaHarborGiftPrefix + "daily-supply"

var gachaHarborSupplyRecipient string

func gachaSupplyAccountRef(userID int) string {
	digest := sha256.Sum256([]byte(fmt.Sprintf("%s:%d", gachaHarborSupplyID, userID)))
	return hex.EncodeToString(digest[:])
}

func gachaSupplyLegacyID(userID int) string {
	return fmt.Sprintf("daily-choice-supply-account-%d", userID)
}

func applyGachaMail(state *GachaGameState, userID int, intent GachaActionIntent, receipt *GachaActionResult, now time.Time) error {
	if err := syncGachaMailbox(state); err != nil {
		return err
	}
	if intent.Action == "redeem_code" {
		code := strings.ToUpper(strings.TrimSpace(*intent.ItemID))
		for _, gift := range gachaGiftCodes {
			ledgerID := gift.ID
			if strings.HasPrefix(gift.ID, gachaHarborGiftPrefix) {
				if gift.ID != gachaHarborSupplyID || userID <= 0 || gachaSupplyAccountRef(userID) != gachaHarborSupplyRecipient {
					continue
				}
				if code != gift.Code && code != fmt.Sprintf("STARFROST%dDAILY", userID) {
					continue
				}
				// Retain the deployed ledger key so an upgrade cannot reset today's claim.
				ledgerID = gachaSupplyLegacyID(userID)
			} else if gift.Code != code {
				continue
			}
			day := gachaDay(now)
			if day < gift.Starts || day > gift.Ends || (!gift.Daily && state.Mailbox.Redeemed[gift.ID]) || (gift.Daily && state.Mailbox.DailyRedeemed[ledgerID] >= day) {
				return ErrGachaRedeemCode
			}
			if err := grantGachaDirectResources(state, gift.Resources, receipt, now); err != nil {
				return err
			}
			if gift.Daily {
				// One date per activity, bounded across years of daily redemption.
				state.Mailbox.DailyRedeemed[ledgerID] = day
			} else {
				state.Mailbox.Redeemed[gift.ID] = true
			}
			receipt.Drops = append(receipt.Drops, "兑换成功，礼包已直接到账")
			return nil
		}
		return ErrGachaRedeemCode
	}
	if intent.Action == "mail_delete_read" {
		state.Mailbox.Messages = slices.DeleteFunc(state.Mailbox.Messages, func(message *GachaMailMessage) bool {
			return message.Read && (message.Claimed || len(message.Resources) == 0 && message.CaptainXP == 0)
		})
		return nil
	}
	var selected []*GachaMailMessage
	for _, message := range state.Mailbox.Messages {
		if intent.ItemID != nil && message.ID != *intent.ItemID {
			continue
		}
		if intent.Action == "mail_read" {
			message.Read = true
			return nil
		}
		if !message.Claimed && (len(message.Resources) > 0 || message.CaptainXP > 0) {
			selected = append(selected, message)
		}
	}
	if len(selected) == 0 {
		return ErrGachaMailUnavailable
	}
	resources := map[string]int{}
	xp := 0
	for _, message := range selected {
		if xp > gachaMaxResource-message.CaptainXP {
			return ErrGachaCapacity
		}
		xp += message.CaptainXP
		for resource, amount := range message.Resources {
			if resources[resource] > gachaResourceLimit(resource)-amount {
				return ErrGachaCapacity
			}
			resources[resource] += amount
		}
	}
	if err := grantGachaIssuedResources(state, resources, receipt, now); err != nil {
		return err
	}
	grantGachaCaptainXP(state, xp, &receipt.Drops)
	for _, message := range selected {
		message.Claimed, message.Read = true, true
	}
	return nil
}

// Validate the whole bundle before changing any balance. Used by explicit
// claims and gift redemption; old mail attachments keep the same semantics.
func grantGachaDirectResources(state *GachaGameState, resources map[string]int, receipt *GachaActionResult, now time.Time) error {
	for resource := range resources {
		if strings.HasPrefix(resource, "shard:") {
			return ErrGachaCardSource
		}
	}
	return grantGachaIssuedResources(state, resources, receipt, now)
}

func grantGachaIssuedResources(state *GachaGameState, resources map[string]int, receipt *GachaActionResult, now time.Time) error {
	for resource, amount := range resources {
		current, ok := gachaIssuedResource(state, resource)
		if !ok || amount < 1 || amount > gachaResourceLimit(resource) || current < 0 || current > gachaResourceLimit(resource)-amount {
			return ErrGachaCapacity
		}
	}
	keys := make([]string, 0, len(resources))
	for resource := range resources {
		keys = append(keys, resource)
	}
	sort.Strings(keys)
	for _, resource := range keys {
		current, _ := gachaIssuedResource(state, resource)
		setGachaMailResource(state, resource, current+resources[resource])
		receipt.Drops = append(receipt.Drops, fmt.Sprintf("%s +%d", gachaMailResourceName(resource), resources[resource]))
	}
	if resources["stamina"] > 0 && state.Stamina >= state.StaminaMax {
		state.StaminaTs = now.UnixMilli()
	}
	return nil
}
