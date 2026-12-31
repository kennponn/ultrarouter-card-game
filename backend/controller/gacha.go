package controller

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/gin-gonic/gin"
	"hash/fnv"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	gachaCachePrivateRevalidate = "private, no-cache"
	gachaCacheReplayImmutable   = "private, max-age=259200, immutable"
	gachaCacheStaticImmutable   = "public, max-age=31536000, immutable"
	gachaCacheStaticShort       = "public, max-age=60"
)

func gachaOmitSave(c *gin.Context) bool {
	raw := strings.TrimSpace(c.Query("omit_save"))
	return raw == "1" || strings.EqualFold(raw, "true")
}

func gachaCompactProfile(c *gin.Context) bool {
	raw := strings.TrimSpace(c.Query("compact"))
	if raw == "1" || strings.EqualFold(raw, "true") {
		return true
	}
	header := strings.TrimSpace(c.GetHeader("X-Gacha-Compact"))
	return header == "1" || strings.EqualFold(header, "true")
}

func gachaPatchOptions(c *gin.Context) model.GachaPatchOptions {
	raw := strings.TrimSpace(c.GetHeader("X-Gacha-Patch"))
	if raw != "1" && !strings.EqualFold(raw, "true") {
		return model.GachaPatchOptions{}
	}
	opts := model.GachaPatchOptions{Enabled: true}
	baseHeader := strings.TrimSpace(c.GetHeader("X-Gacha-Base-Revision"))
	if baseHeader != "" {
		if rev, err := strconv.ParseInt(baseHeader, 10, 64); err == nil && rev >= 0 {
			opts.BaseRevision = rev
			opts.HasBaseRev = true
		}
	}
	return opts
}

func gachaAcceptsGzip(header string) bool {
	for _, part := range strings.Split(header, ",") {
		item := strings.TrimSpace(part)
		if item == "" {
			continue
		}
		segments := strings.Split(item, ";")
		if !strings.EqualFold(strings.TrimSpace(segments[0]), "gzip") {
			continue
		}
		disabled := false
		for _, param := range segments[1:] {
			kv := strings.SplitN(strings.TrimSpace(param), "=", 2)
			if len(kv) == 2 && strings.EqualFold(strings.TrimSpace(kv[0]), "q") {
				if q, err := strconv.ParseFloat(strings.TrimSpace(kv[1]), 64); err == nil && q <= 0 {
					disabled = true
				}
			}
		}
		if !disabled {
			return true
		}
	}
	return false
}

func normalizePollingSaveForETag(save *model.GachaGameState) *model.GachaGameState {
	if save == nil {
		return nil
	}
	copied := *save
	copied.StaminaTs = 0
	if copied.SkillPool != nil {
		pool := *copied.SkillPool
		pool.TickAt = 0
		copied.SkillPool = &pool
	}
	return &copied
}

func writeGachaPollingJSON(c *gin.Context, data any, etagTarget any) {
	h := fnv.New64a()
	_ = json.NewEncoder(h).Encode(model.GachaPlayerView(etagTarget))
	etag := fmt.Sprintf(`W/"%x"`, h.Sum64())
	c.Header("ETag", etag)
	c.Header("Cache-Control", gachaCachePrivateRevalidate)
	if model.GachaETagMatches(c.GetHeader("If-None-Match"), etag) {
		c.Status(http.StatusNotModified)
		c.Writer.WriteHeaderNow()
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(data)})
}

func writeGachaReplayResponse(c *gin.Context, data any, etag string, notModified bool) {
	c.Header("ETag", etag)
	c.Header("Cache-Control", gachaCacheReplayImmutable)
	if notModified {
		c.Status(http.StatusNotModified)
		c.Writer.WriteHeaderNow()
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(data)})
}

// Game state and rewards require a dashboard session, never a manually bound PAT.
func gachaSessionUser(c *gin.Context) (int, bool) {
	identity, ok := middleware.GetSessionAuthIdentity(c)
	if !ok {
		c.JSON(http.StatusForbidden, gin.H{"success": false, "code": "AUTH_SESSION_REQUIRED", "message": "请先登录站点"})
		return 0, false
	}
	return identity.UserID, true
}

func decodeGachaIntent(c *gin.Context, body any, allowed []string) bool {
	raw, err := io.ReadAll(http.MaxBytesReader(c.Writer, c.Request.Body, 16*1024))
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "code": "GACHA_INVALID_INTENT", "message": "操作参数不正确"})
		return false
	}
	var fields map[string]common.RawMessage
	if err := common.Unmarshal(raw, &fields); err != nil || fields == nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "code": "GACHA_INVALID_INTENT", "message": "操作参数不正确"})
		return false
	}
	for field, value := range fields {
		if !slices.Contains(allowed, field) || string(value) == "null" {
			c.JSON(http.StatusBadRequest, gin.H{"success": false, "code": "GACHA_INVALID_INTENT", "message": "不接受存档、战斗结果或其他未知参数"})
			return false
		}
	}
	// Nested intent objects also use closed schemas. Card state and
	// derived attributes are always reconstructed from the server save.
	for _, key := range []string{"config", "whale_order"} {
		if nested, ok := fields[key]; ok {
			var dst any = &model.GachaProgressionConfig{}
			if key == "whale_order" {
				dst = &model.WhaleOrder{}
			}
			decoder := json.NewDecoder(bytes.NewReader(nested))
			decoder.DisallowUnknownFields()
			if decoder.Decode(dst) != nil {
				c.JSON(http.StatusBadRequest, gin.H{"success": false, "code": "GACHA_INVALID_INTENT", "message": "操作参数不正确"})
				return false
			}
		}
	}
	if err := common.Unmarshal(raw, body); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"success": false, "code": "GACHA_INVALID_INTENT", "message": "操作参数不正确"})
		return false
	}
	return true
}

func writeGachaError(c *gin.Context, err error) {
	status, code, message := http.StatusInternalServerError, "GACHA_INTERNAL_ERROR", "游戏服务暂时不可用，请稍后重试"
	switch {
	case errors.Is(err, model.ErrGachaBattleBusy):
		c.Header("Retry-After", "1")
		status, code, message = http.StatusServiceUnavailable, "GACHA_BATTLE_BUSY", "战斗服务繁忙，本次操作已撤回，请稍后重试"
	case errors.Is(err, model.ErrGachaBattleInput):
		common.SysError("gacha battle input: " + err.Error())
		status, code, message = http.StatusConflict, "GACHA_BATTLE_INPUT", "战斗阵容数据不兼容，本场未结算，进度已保留。请刷新阵容，若仍失败请联系管理员"
	case errors.Is(err, model.ErrGachaBattleUnavailable):
		common.SysError("gacha battle worker: " + err.Error())
		status, code, message = http.StatusServiceUnavailable, "GACHA_BATTLE_UNAVAILABLE", "战斗服务暂时不可用，本次操作已撤回，请稍后重试"
	case errors.Is(err, model.ErrGachaWorldClosed):
		status, code, message = http.StatusConflict, "GACHA_WORLD_CLOSED", "强者世界本期已闭幕或已换期，请刷新；周末只开放领奖"
	case errors.Is(err, model.ErrGachaWorldTickets):
		status, code, message = http.StatusConflict, "GACHA_WORLD_TICKETS", "限定券不足；常驻招募券、金币和代币都不能用于强者世界"
	case errors.Is(err, model.ErrGachaWorldReward):
		status, code, message = http.StatusConflict, "GACHA_WORLD_REWARD", "积分、名次或领奖状态不符合条件，请刷新本期记录"
	case errors.Is(err, model.ErrGachaCardSource):
		status, code, message = http.StatusConflict, "GACHA_CARD_SOURCE", "此卡不在该途径的获取名单，请查看图鉴来源"
	case errors.Is(err, model.ErrGachaLadder):
		status, code, message = http.StatusConflict, "GACHA_LADDER_CHANGED", "排名或领取状态已变化，请刷新后重试"
	case errors.Is(err, model.ErrGachaAdventure):
		status, code, message = http.StatusConflict, "GACHA_ADVENTURE_CHANGED", "航程已变化或当前操作不可用，请重新查看海图"
	case errors.Is(err, model.ErrGachaAdventureTeam):
		status, code, message = http.StatusConflict, "GACHA_ADVENTURE_TEAM", "出战伙伴均已退场，请换上存活伙伴或重置航程"
	case errors.Is(err, model.ErrGachaLadderLimit):
		status, code, message = http.StatusConflict, "GACHA_LADDER_LIMIT", "挑战后冷却10秒，每天5次挑战于北京时间05:00重置"
	case errors.Is(err, model.ErrGachaIntent):
		status, code, message = http.StatusBadRequest, "GACHA_INVALID_INTENT", "操作参数不正确"
	case errors.Is(err, model.ErrGachaStage):
		status, code, message = http.StatusBadRequest, "GACHA_STAGE_UNKNOWN", "关卡不存在"
	case errors.Is(err, model.ErrGachaTeam):
		status, code, message = http.StatusBadRequest, "GACHA_TEAM_INVALID", "请先上阵已拥有的少女，队伍最多六人且不能重复"
	case errors.Is(err, model.ErrGachaLocked):
		status, code, message = http.StatusConflict, "GACHA_STAGE_LOCKED", "尚未满足关卡的前置通关或船长等级条件"
	case errors.Is(err, model.ErrGachaVoyageLimit):
		status, code, message = http.StatusConflict, "GACHA_VOYAGE_LIMIT", "此航点的今日次数已用完，北京时间零点刷新"
	case errors.Is(err, model.ErrGachaVoyagePurchase):
		status, code, message = http.StatusConflict, "GACHA_VOYAGE_PURCHASE_CHANGED", "本关购买次数已更新，请重新确认价格"
	case errors.Is(err, model.ErrGachaVoyageChest):
		status, code, message = http.StatusConflict, "GACHA_VOYAGE_CHEST", "本档星箱已寄送或本章此难度星数不足，请查看副本与邮箱"
	case errors.Is(err, model.ErrGachaSweepStars):
		status, code, message = http.StatusConflict, "GACHA_SWEEP_STARS", "先在此航点取得三星，才能扫荡"
	case errors.Is(err, model.ErrGachaSweepDate):
		status, code, message = http.StatusConflict, "GACHA_SWEEP_DATE", "已进入新的北京时间游戏日，请同步副本后再扫荡"
	case errors.Is(err, model.ErrGachaSweepBurst):
		status, code, message = http.StatusConflict, "GACHA_SWEEP_BATCH", "本批扫荡将跨过休整节点，请改为单次扫荡"
	case errors.Is(err, model.ErrGachaFunds):
		status, code, message = http.StatusConflict, "GACHA_RESOURCES_REQUIRED", "代币、体力、金币、碎片或材料不足"
	case errors.Is(err, model.ErrGachaExperience):
		status, code, message = http.StatusConflict, "GACHA_EXPERIENCE_REQUIRED", "等级需要真实经验，金币不能直升；请完成经验训练或挑战副本"
	case errors.Is(err, model.ErrGachaCaptainClaim):
		status, code, message = http.StatusConflict, "GACHA_CAPTAIN_CLAIM", "这份奖励不在可领取状态，请同步船长日志查看今日进度和补给时段"
	case errors.Is(err, model.ErrGachaArtifactFree):
		status, code, message = http.StatusConflict, "GACHA_ARTIFACT_FREE", "今日免费次数已用或已换日，请同步召唤池；本次没有扣券或代币"
	case errors.Is(err, model.ErrGachaArtifactFreeFirst):
		status, code, message = http.StatusConflict, "GACHA_ARTIFACT_FREE_FIRST", "本池今日首抽为免费单抽，请先领取。本次未抽取，也未扣除券或代币"
	case errors.Is(err, model.ErrGachaMailUnavailable):
		status, code, message = http.StatusConflict, "GACHA_MAIL_UNAVAILABLE", "附件已领取或邮件已更新，请同步邮箱"
	case errors.Is(err, model.ErrGachaMailboxFull):
		status, code, message = http.StatusConflict, "GACHA_MAILBOX_FULL", "邮箱待领附件已达200封，请先收取邮件再继续"
	case errors.Is(err, model.ErrGachaSoldOut):
		status, code, message = http.StatusConflict, "GACHA_SOLD_OUT", "来晚一步，这份限量礼包已被抢完"
	case errors.Is(err, model.ErrGachaOnlineClaim):
		status, code, message = http.StatusConflict, "GACHA_ONLINE_CLAIM", "在线时长不足、已领取或日期已更新，请同步后再试"
	case errors.Is(err, model.ErrGachaCheckin):
		status, code, message = http.StatusConflict, "GACHA_CHECKIN", "今日已签到或日期已更新，请同步签到日历"
	case errors.Is(err, model.ErrGachaRedeemCode):
		status, code, message = http.StatusConflict, "GACHA_REDEEM_CODE", "兑换码无效、已过期或本账号已领取，请核对兑换码"
	case errors.Is(err, model.ErrGachaFestivalDate):
		status, code, message = http.StatusConflict, "GACHA_FESTIVAL_DATE", "活动轮值已更新，请同步日历查看今日的两场活动和本周集章册"
	case errors.Is(err, model.ErrGachaFestivalAttempt):
		status, code, message = http.StatusConflict, "GACHA_FESTIVAL_ATTEMPT", "本场已集章或可用次数已变化，请同步日历查看最新进度"
	case errors.Is(err, model.ErrGachaFestivalAlbum):
		status, code, message = http.StatusConflict, "GACHA_FESTIVAL_ALBUM", "本档航章尚未集齐或奖励已领取，请同步集章册查看进度"
	case errors.Is(err, model.ErrGachaPermits):
		status, code, message = http.StatusConflict, "GACHA_PERMITS_REQUIRED", "招募券不足，请到成长页面领取日常、周常或主线奖励"
	case errors.Is(err, model.ErrGachaProgressionLimit):
		status, code, message = http.StatusConflict, "GACHA_PROGRESSION_LIMIT", "该机会已使用、已过期或尚未满足条件，请查看成长页面"
	case errors.Is(err, model.ErrGachaAwakening):
		status, code, message = http.StatusConflict, "GACHA_AWAKENING_REQUIRED", "觉醒需要对应等级、星级和专属试炼；一至三阶分别需要40/50/60级与3/4/5星"
	case errors.Is(err, model.ErrGachaCultivationLocked):
		status, code, message = http.StatusConflict, "GACHA_CULTIVATION_LOCKED", "尚未满足培养条件、已达上限或铭刻未改变，本次不消耗材料"
	case errors.Is(err, model.ErrGachaDualTeam):
		status, code, message = http.StatusConflict, "GACHA_DUAL_TEAM_REQUIRED", "请保存两支角色不重复的队伍，每队4至6人；双队试炼要求每名角色至少40级3星"
	case errors.Is(err, model.ErrGachaProgressionAdmin):
		status, code, message = http.StatusForbidden, "GACHA_PROGRESSION_ADMIN", "只有管理员可以修改成长配置"
	case errors.Is(err, model.ErrGachaConfigVersion):
		status, code, message = http.StatusConflict, "GACHA_CONFIG_VERSION", "配置版本已更新，请同步成长页面后重新提交新版本"
	case errors.Is(err, model.ErrGachaShopLimit):
		status, code, message = http.StatusConflict, "GACHA_SHOP_LIMIT", "购买额度或库存不足，或报价已过期／无需刷新；代币店每日共20次，其他商店按各自规则补货，请同步商店"
	case errors.Is(err, model.ErrGachaArtifactFree), errors.Is(err, model.ErrGachaArtifactFreeFirst):
		status, code, message = http.StatusConflict, "GACHA_DRAW_PAYMENT", "请同步召唤池：每日先免费单抽一次，之后使用本池券或代币"
	case errors.Is(err, model.ErrGachaWalletFunds):
		status, code, message = http.StatusConflict, "GACHA_WALLET_FUNDS", "站点可用余额不足，请减少兑换数量"
	case errors.Is(err, model.ErrGachaExchangeUnavailable):
		status, code, message = http.StatusConflict, "GACHA_EXCHANGE_UNAVAILABLE", "余额兑换暂不可用，请稍后重试"
	case errors.Is(err, model.ErrGachaCapacity):
		status, code, message = http.StatusConflict, "GACHA_CAPACITY", "资源或灵印背包达到上限，请先使用或分解"
	case errors.Is(err, model.ErrGachaSigil):
		status, code, message = http.StatusConflict, "GACHA_SIGIL", "灵印不存在或已被其他少女装备，请先拆下；已装备的灵印不能分解"
	case errors.Is(err, model.ErrGachaRest):
		var rest *model.GachaRestError
		if errors.As(err, &rest) {
			retry := max(1, int((rest.Until-time.Now().UnixMilli()+999)/1000))
			c.Header("Retry-After", strconv.Itoa(retry))
			c.JSON(http.StatusTooManyRequests, gin.H{"success": false, "code": "GACHA_REST", "message": "连续挑战过快，休整后再出战；可继续编队、养成和整理背包", "retry_after": retry, "rest_until": rest.Until})
			return
		}
		status, code, message = http.StatusTooManyRequests, "GACHA_REST", "连续挑战过快，请稍作休整"
	case errors.Is(err, model.ErrGachaGuildWar):
		status, code, message = http.StatusConflict, "GACHA_GUILDWAR_CHANGED", "公会战届次、报名版本或领取额度已变化，请刷新后重试"
	case errors.Is(err, model.ErrGachaBounty):
		status, code, message = http.StatusConflict, "GACHA_BOUNTY_CHANGED", "比赛轮次、锁定时点或三队版本已变化，请刷新查看"
	case errors.Is(err, model.ErrGachaTower):
		status, code, message = http.StatusConflict, "GACHA_TOWER", "试炼轮次或进度已更新；失败后需重置，每日只能重置一次，请刷新查看"
	case errors.Is(err, model.ErrGachaMode):
		status, code, message = http.StatusConflict, "GACHA_MODE", "该玩法当前不可挑战，请先选择路线或等待下周刷新"
	case errors.Is(err, model.ErrGachaModeLimit):
		status, code, message = http.StatusConflict, "GACHA_MODE_LIMIT", "本周首领已击败或三次挑战已用完，下周一北京时间零点刷新"
	case errors.Is(err, model.ErrGachaTalentLocked):
		status, code, message = http.StatusConflict, "GACHA_TALENT_LOCKED", "角色升至12星后才能开启角色觉醒"
	case errors.Is(err, model.ErrGachaTalentPath):
		status, code, message = http.StatusConflict, "GACHA_TALENT_PATH", "请检查当前星环进度。两颗星辉满级后可突破星枢，换路线需整卡重生"
	case errors.Is(err, model.ErrGachaGuildNoticeConflict):
		status, code, message = http.StatusConflict, "GACHA_GUILD_NOTICE_CONFLICT", "公告已更新，请查看最新内容后再保存；本次输入已保留"
	case errors.Is(err, model.ErrGachaGuildNoticePermission):
		status, code, message = http.StatusForbidden, "GACHA_GUILD_NOTICE_PERMISSION", "你的公会职务已变更，暂时无法编辑公告"
	case errors.Is(err, model.ErrGachaGuildNoticeText):
		status, code, message = http.StatusBadRequest, "GACHA_GUILD_NOTICE_TEXT", "请输入公告内容，最多支持500个字符（按Unicode码点计数）"
	case errors.Is(err, model.ErrGachaGuildRequest):
		status, code, message = http.StatusConflict, "GACHA_GUILD_REQUEST", "入会申请或审核权限已变化，请刷新公会页面。已有待审申请时请先撤回。"
	case errors.Is(err, model.ErrGachaGuild):
		status, code, message = http.StatusConflict, "GACHA_GUILD", "公会不存在、邀请码无效，或你已加入公会"
	case errors.Is(err, model.ErrGachaGuildLimit):
		status, code, message = http.StatusConflict, "GACHA_GUILD_LIMIT", "公会名额、共建进度或今日次数已更新，请刷新港务厅查看；有其他成员时会长不能退出"
	case errors.Is(err, model.ErrGachaArenaLimit):
		status, code, message = http.StatusConflict, "GACHA_ARENA_LIMIT", "每日最多匹配五场，明天北京时间零点刷新"
	case errors.Is(err, model.ErrGachaOpponent):
		status, code, message = http.StatusConflict, "GACHA_OPPONENT", "对手阵容暂不可用，请刷新后选择其他玩家"
	case errors.Is(err, model.ErrGachaArenaPending):
		status, code, message = http.StatusConflict, "GACHA_ARENA_PENDING", "匹配暂不可用，请稍后重试；已预留金额仍可退回"
	case errors.Is(err, model.ErrGachaArenaWaiting):
		status, code, message = http.StatusConflict, "GACHA_ARENA_WAITING", "你已在队列或房间中，请先查看或退出当前对战"
	case errors.Is(err, model.ErrGachaRoom):
		status, code, message = http.StatusConflict, "GACHA_ROOM_UNAVAILABLE", "房间已满、已结束、尚未满员，或战力差超过20%，请刷新大厅"
	case errors.Is(err, model.ErrGachaArenaFunds):
		status, code, message = http.StatusConflict, "GACHA_ARENA_FUNDS", "站点可用余额不足，请选择较低的匹配金额"
	case errors.Is(err, model.ErrGachaNotReady):
		status, code, message = http.StatusConflict, "GACHA_RUN_NOT_READY", "战斗尚未结束，请等待服务端结算时间"
	case errors.Is(err, model.ErrGachaReplay):
		status, code, message = http.StatusConflict, "GACHA_REQUEST_REUSED", "该操作编号已用于其他操作"
	case errors.Is(err, model.ErrGachaChoiceChanged):
		status, code, message = http.StatusConflict, "GACHA_CHOICE_CHANGED", "伙伴持有状态已变化，宝箱已保留，请重新确认"
	case errors.Is(err, model.ErrGachaConcurrent):
		status, code, message = http.StatusConflict, "GACHA_STATE_CONFLICT", "状态已更新，请使用同一操作编号重试"
	case errors.Is(err, model.ErrGachaRunState):
		status, code, message = http.StatusConflict, "GACHA_RUN_INVALID", "副本已失效或上一局尚未结束"
	case errors.Is(err, model.ErrGachaCardState):
		status, code, message = http.StatusConflict, "GACHA_CARD_INVALID", "卡片不可用，或已有生效中的折扣卡"
	case errors.Is(err, model.ErrGachaWorldBossClosed):
		status, code, message = http.StatusConflict, "GACHA_WORLD_BOSS_CLOSED", "世界首领讨伐时段为每日 08:00–23:00，休整期可使用战术模拟"
	case errors.Is(err, model.ErrGachaWorldBossLimit):
		status, code, message = http.StatusConflict, "GACHA_WORLD_BOSS_LIMIT", "今日 3 次免费讨伐次数已用尽，明日 08:00 重置"
	case errors.Is(err, model.ErrGachaWorldBoss):
		status, code, message = http.StatusConflict, "GACHA_WORLD_BOSS_STATE", "世界首领状态已更新，请刷新后再试"
	default:
		common.SysError("gacha request failed: " + err.Error())
	}
	c.JSON(status, gin.H{"success": false, "code": code, "message": message})
}

func GetGachaProfile(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	profile, etag, notModified, err := model.GetGachaProfileIfModifiedWithOptions(userID, c.GetHeader("If-None-Match"), gachaCompactProfile(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	if etag != "" {
		c.Header("ETag", etag)
	}
	c.Header("Cache-Control", gachaCachePrivateRevalidate)
	if notModified {
		c.Status(http.StatusNotModified)
		c.Writer.WriteHeaderNow()
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(profile)})
}

func GetGachaStaticCatalog(c *gin.Context) {
	if _, ok := gachaSessionUser(c); !ok {
		return
	}
	version, raw, gz := model.GetGachaStaticCatalogPayload()
	etag := `"` + version + `"`
	c.Header("ETag", etag)
	c.Header("Vary", "Accept-Encoding")
	if strings.TrimSpace(c.Query("v")) == version {
		c.Header("Cache-Control", gachaCacheStaticImmutable)
	} else {
		c.Header("Cache-Control", gachaCacheStaticShort)
	}
	if model.GachaETagMatches(c.GetHeader("If-None-Match"), etag) {
		c.Status(http.StatusNotModified)
		c.Writer.WriteHeaderNow()
		return
	}
	if gachaAcceptsGzip(c.GetHeader("Accept-Encoding")) && len(gz) > 0 {
		c.Header("Content-Encoding", "gzip")
		c.Data(http.StatusOK, "application/json; charset=utf-8", gz)
		return
	}
	c.Data(http.StatusOK, "application/json; charset=utf-8", raw)
}

func decodeGachaAction(c *gin.Context) (model.GachaActionIntent, bool) {
	var body model.GachaActionIntent
	ok := decodeGachaIntent(c, &body, []string{"request_id", "action", "count", "girl_id", "squad", "enabled", "item_id", "stake_e", "queue_id", "room_id", "choice", "config", "materials", "opponent_id", "whale_order"})
	return body, ok
}

func writeGachaActionResponse(c *gin.Context, result *model.GachaActionResult) {
	statsOnly := c.GetHeader("X-Gacha-Guild-Stats") == "1"
	c.Header("Cache-Control", "no-store")
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaActionPlayerView(result, statsOnly)})
}

func GetGachaActionReceipt(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	body, ok := decodeGachaAction(c)
	if !ok {
		return
	}
	result, err := model.LoadGachaActionReceipt(userID, body)
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaActionResponse(c, result)
}

func ApplyGachaAction(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	body, ok := decodeGachaAction(c)
	if !ok {
		return
	}
	result, err := model.ApplyGachaActionWithOptions(userID, body, gachaPatchOptions(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	if result.ETag != "" {
		c.Header("ETag", result.ETag)
	}
	writeGachaActionResponse(c, result)
}

func GetGachaSocial(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, err := model.GetGachaSocial(userID)
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(result)})
}

func GetGachaFleet(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	after, err := strconv.Atoi(c.DefaultQuery("after", "0"))
	if err != nil || after < 0 {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	result, err := model.GetGachaFleet(userID, c.DefaultQuery("board", "directory"), after, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(result)})
}

func GetGachaArenaReplay(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, etag, notModified, err := model.GetGachaArenaReplayIfModified(userID, c.Query("request_id"), c.GetHeader("If-None-Match"))
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaReplayResponse(c, result, etag, notModified)
}

func GetGachaArenaQueue(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, err := model.GetGachaArenaQueue(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaPollingJSON(c, result, result)
}

func GetGachaActivityReplay(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, etag, notModified, err := model.GetGachaActivityReplayIfModified(userID, c.Query("request_id"), c.GetHeader("If-None-Match"))
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaReplayResponse(c, view, etag, notModified)
}

func GetGachaGuildWar(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	page := model.GachaGuildWarQuery{Filter: c.Query("filter")}
	for key, value := range map[string]*int{"history_page": &page.History, "board_page": &page.Board, "matches_page": &page.Matches} {
		if raw := c.Query(key); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < 1 || n > 100000 {
				writeGachaError(c, model.ErrGachaIntent)
				return
			}
			*value = n
		}
	}
	view, err := model.GetGachaGuildWarWithOptions(userID, c.Query("edition"), gachaOmitSave(c), time.Now(), page)
	if err != nil {
		writeGachaError(c, err)
		return
	}
	normalized := *view
	normalized.ServerNow = 0
	normalized.Save = normalizePollingSaveForETag(view.Save)
	writeGachaPollingJSON(c, view, &normalized)
}
func GetGachaGuildWarReport(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	round, err := strconv.Atoi(c.Query("round"))
	if err != nil {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	slot, err := strconv.Atoi(c.Query("slot"))
	if err != nil {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	page := 1
	if raw := c.Query("page"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 100000 {
			writeGachaError(c, model.ErrGachaIntent)
			return
		}
		page = n
	}
	view, err := model.GetGachaGuildWarReport(userID, c.Query("edition"), round, slot, time.Now(), page)
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(view)})
}
func GetGachaGuildWarReplay(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	values := make([]int, 4)
	for i, key := range []string{"round", "slot", "wave", "pair"} {
		value, err := strconv.Atoi(c.Query(key))
		if err != nil {
			writeGachaError(c, model.ErrGachaIntent)
			return
		}
		values[i] = value
	}
	view, etag, notModified, err := model.GetGachaGuildWarReplayIfModified(userID, c.Query("edition"), values[0], values[1], values[2], values[3], c.GetHeader("If-None-Match"), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaReplayResponse(c, view, etag, notModified)
}

func GetGachaTower(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaTower(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	normalized := *view
	normalized.ServerNow = 0
	normalized.Save = normalizePollingSaveForETag(view.Save)
	writeGachaPollingJSON(c, view, &normalized)
}

func GetGachaBounty(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaBountyWithOptions(userID, gachaOmitSave(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeBountyView(c, view)
}

func writeBountyView(c *gin.Context, view *model.GachaBountyView) {
	// Compare after any due settlement. A stale client receives the new save
	// in this same response. The header never participates in settlement.
	if view.Revision >= 0 && c.GetHeader("X-Gacha-Base-Revision") == strconv.FormatInt(view.Revision, 10) {
		slim := *view
		slim.Save = nil
		view = &slim
	}
	normalized := *view
	normalized.ServerNow = 0
	normalized.Save = normalizePollingSaveForETag(view.Save)
	writeGachaPollingJSON(c, view, &normalized)
}
func GetGachaBountyReplay(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	bout, err := strconv.Atoi(c.Query("bout"))
	if err != nil {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	round, err := strconv.Atoi(c.Query("round"))
	if err != nil {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	view, etag, notModified, err := model.GetGachaBountyReplayIfModified(userID, c.Query("day"), round, bout, c.GetHeader("If-None-Match"))
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaReplayResponse(c, view, etag, notModified)
}
func GachaPresence(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	now := time.Now()
	online, err := model.GachaOnlinePresence(userID, now)
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"server_now": now.UnixMilli(), "online": online}})
}

func GetGachaArenaRooms(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, err := model.GetGachaArenaRooms(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaPollingJSON(c, result, result)
}

func GetGachaLadder(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, err := model.GetGachaLadder(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(result)})
}

func GetGachaWorld(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaWorld(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(view)})
}

func GetGachaWorldBoss(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaWorldBoss(userID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	if gachaOmitSave(c) {
		slim := *view
		slim.Save = nil
		view = &slim
	}
	normalized := *view
	normalized.ServerNow = 0
	normalized.Save = normalizePollingSaveForETag(view.Save)
	writeGachaPollingJSON(c, view, &normalized)
}

func GetGachaLadderReplay(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	result, etag, notModified, err := model.GetGachaLadderReplayIfModified(userID, c.Query("request_id"), c.GetHeader("If-None-Match"))
	if err != nil {
		writeGachaError(c, err)
		return
	}
	writeGachaReplayResponse(c, result, etag, notModified)
}

func StartGachaRun(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	var body struct {
		Stage     string `json:"stage"`
		RequestID string `json:"request_id"`
	}
	if !decodeGachaIntent(c, &body, []string{"stage", "request_id"}) {
		return
	}
	run, err := model.StartGachaRunWithOptions(userID, body.Stage, body.RequestID, gachaPatchOptions(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	if run.ETag != "" {
		c.Header("ETag", run.ETag)
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(run)})
}

func FinishGachaRun(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	var body struct {
		RunID   string `json:"run_id"`
		Abandon bool   `json:"abandon"`
	}
	if !decodeGachaIntent(c, &body, []string{"run_id", "abandon"}) {
		return
	}
	result, err := model.FinishGachaRunWithOptions(userID, body.RunID, body.Abandon, gachaPatchOptions(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	if result.ETag != "" {
		c.Header("ETag", result.ETag)
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(result)})
}

func GetGachaWarehouse(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	cards, active := model.ListGachaCards(userID, time.Now())
	c.JSON(http.StatusOK, gin.H{"success": true, "data": gin.H{"cards": cards, "active": active}})
}

func ActivateGachaCard(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	var body struct {
		CardID string `json:"card_id"`
	}
	if !decodeGachaIntent(c, &body, []string{"card_id"}) {
		return
	}
	if len(body.CardID) == 0 || len(body.CardID) > 40 {
		writeGachaError(c, model.ErrGachaIntent)
		return
	}
	card, err := model.ActivateGachaCard(userID, body.CardID, time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": card})
}

func GetGachaFriends(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaFriendsWithOptions(userID, gachaOmitSave(c), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(view)})
}
func GetGachaDualFriends(c *gin.Context) {
	userID, ok := gachaSessionUser(c)
	if !ok {
		return
	}
	view, err := model.GetGachaDualFriends(userID, c.Query("week"), time.Now())
	if err != nil {
		writeGachaError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"success": true, "data": model.GachaPlayerView(view)})
}
