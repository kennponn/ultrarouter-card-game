package model

import (
	"bytes"
	"encoding/json"
	"errors"
	"slices"
	"sort"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type GachaPatchOptions struct {
	Enabled      bool
	BaseRevision int64
	HasBaseRev   bool
}

type GachaStateDeleted struct {
	Fields        []string            `json:"fields,omitempty"`
	GirlIDs       []string            `json:"girl_ids,omitempty"`
	CardPowerIDs  []string            `json:"card_power_ids,omitempty"`
	SquadPowerIDs []string            `json:"squad_power_ids,omitempty"`
	SigilIDs      []string            `json:"sigil_ids,omitempty"`
	MailboxIDs    []string            `json:"mailbox_ids,omitempty"`
	MapKeys       map[string][]string `json:"map_keys,omitempty"`
	ReplaceKeys   []string            `json:"replace_keys,omitempty"`
}

func (d *GachaStateDeleted) isEmpty() bool {
	if d == nil {
		return true
	}
	return len(d.Fields) == 0 &&
		len(d.GirlIDs) == 0 &&
		len(d.CardPowerIDs) == 0 &&
		len(d.SquadPowerIDs) == 0 &&
		len(d.SigilIDs) == 0 &&
		len(d.MailboxIDs) == 0 &&
		len(d.MapKeys) == 0 &&
		len(d.ReplaceKeys) == 0
}

type GachaStatePatchResult struct {
	FullSave bool               `json:"full_save"`
	Patch    map[string]any     `json:"patch,omitempty"`
	Deleted  *GachaStateDeleted `json:"deleted,omitempty"`
}

var gachaPatchMapDomains = map[string]bool{
	"girls":           true,
	"card_power":      true,
	"squad_power":     true,
	"sigils":          true,
	"mats":            true,
	"cleared":         true,
	"stars":           true,
	"gem_inventory":   true,
	"chip_inventory":  true,
	"curio_inventory": true,
	"carry_inventory": true,
}

var gachaPatchAlwaysSyncFields = []string{
	"stamina",
	"staminaTs",
	"skill_pool",
}

func gachaJSONCompactEqual(left, right json.RawMessage) bool {
	if bytes.Equal(left, right) {
		return true
	}
	var a, b bytes.Buffer
	if json.Compact(&a, left) != nil || json.Compact(&b, right) != nil {
		return false
	}
	return bytes.Equal(a.Bytes(), b.Bytes())
}

func recordDeletedMapKeys(deleted *GachaStateDeleted, domain string, keys []string) {
	if len(keys) == 0 {
		return
	}
	sort.Strings(keys)
	switch domain {
	case "girls":
		deleted.GirlIDs = keys
	case "card_power":
		deleted.CardPowerIDs = keys
	case "squad_power":
		deleted.SquadPowerIDs = keys
	case "sigils":
		deleted.SigilIDs = keys
	default:
		if deleted.MapKeys == nil {
			deleted.MapKeys = map[string][]string{}
		}
		deleted.MapKeys[domain] = keys
	}
}

func diffGachaMailbox(before, after *GachaMailbox, afterRaw json.RawMessage, patch map[string]any, deleted *GachaStateDeleted) {
	if before == nil || after == nil {
		patch["mailbox"] = afterRaw
		return
	}
	if !mapsEqualBool(before.Redeemed, after.Redeemed) || !mapsEqualString(before.DailyRedeemed, after.DailyRedeemed) {
		patch["mailbox"] = afterRaw
		return
	}
	afterByID := make(map[string]*GachaMailMessage, len(after.Messages))
	for _, msg := range after.Messages {
		if msg == nil {
			patch["mailbox"] = afterRaw
			return
		}
		afterByID[msg.ID] = msg
	}
	var deletedIDs []string
	keptOrder := make([]*GachaMailMessage, 0, len(after.Messages))
	for _, msg := range before.Messages {
		if msg == nil {
			patch["mailbox"] = afterRaw
			return
		}
		next, ok := afterByID[msg.ID]
		if !ok {
			deletedIDs = append(deletedIDs, msg.ID)
			continue
		}
		keptOrder = append(keptOrder, next)
	}
	if len(deletedIDs) > 0 && len(keptOrder) == len(after.Messages) {
		pureDelete := true
		for i, next := range after.Messages {
			if keptOrder[i] != next {
				pureDelete = false
				break
			}
			var prev *GachaMailMessage
			for _, candidate := range before.Messages {
				if candidate != nil && candidate.ID == next.ID {
					prev = candidate
					break
				}
			}
			prevBytes, err1 := common.Marshal(prev)
			nextBytes, err2 := common.Marshal(next)
			if err1 != nil || err2 != nil || !bytes.Equal(prevBytes, nextBytes) {
				pureDelete = false
				break
			}
		}
		if pureDelete {
			sort.Strings(deletedIDs)
			deleted.MailboxIDs = deletedIDs
			return
		}
	}
	patch["mailbox"] = afterRaw
}

func mapsEqualBool(a, b map[string]bool) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

func mapsEqualString(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for k, v := range a {
		if bv, ok := b[k]; !ok || bv != v {
			return false
		}
	}
	return true
}

func ComputeGachaStatePatch(before, after *GachaGameState) (*GachaStatePatchResult, error) {
	if before == nil || after == nil {
		return &GachaStatePatchResult{FullSave: true}, nil
	}
	if before.Daily.Date != after.Daily.Date || before.FirstVoyage != after.FirstVoyage {
		return &GachaStatePatchResult{FullSave: true}, nil
	}
	return computeGachaPatchDocuments(before, after, before.Mailbox, after.Mailbox)
}

// Compare exactly what the player sees. This also avoids encoding all locked
// equipment twice for every mutation while an island route is active.
func computeGachaPatchDocuments(before, after any, beforeMailbox, afterMailbox *GachaMailbox) (*GachaStatePatchResult, error) {
	beforeBytes, err := common.Marshal(before)
	if err != nil {
		return nil, err
	}
	afterBytes, err := common.Marshal(after)
	if err != nil {
		return nil, err
	}
	var beforeMap map[string]json.RawMessage
	var afterMap map[string]json.RawMessage
	if err := json.Unmarshal(beforeBytes, &beforeMap); err != nil {
		return nil, err
	}
	if err := json.Unmarshal(afterBytes, &afterMap); err != nil {
		return nil, err
	}
	patch := map[string]any{}
	deleted := &GachaStateDeleted{}

	for key := range beforeMap {
		if _, ok := afterMap[key]; !ok {
			deleted.Fields = append(deleted.Fields, key)
		}
	}
	sort.Strings(deleted.Fields)

	for key, afterRaw := range afterMap {
		beforeRaw, existed := beforeMap[key]
		if existed && gachaJSONCompactEqual(beforeRaw, afterRaw) {
			continue
		}
		if key == "mailbox" {
			diffGachaMailbox(beforeMailbox, afterMailbox, afterRaw, patch, deleted)
			continue
		}
		if gachaPatchMapDomains[key] && existed {
			var bSub map[string]json.RawMessage
			var aSub map[string]json.RawMessage
			if json.Unmarshal(beforeRaw, &bSub) == nil && json.Unmarshal(afterRaw, &aSub) == nil && bSub != nil && aSub != nil {
				subPatch := map[string]json.RawMessage{}
				var subDeleted []string
				for subKey := range bSub {
					if _, ok := aSub[subKey]; !ok {
						subDeleted = append(subDeleted, subKey)
					}
				}
				for subKey, aVal := range aSub {
					bVal, ok := bSub[subKey]
					if !ok || !gachaJSONCompactEqual(bVal, aVal) {
						subPatch[subKey] = aVal
					}
				}
				recordDeletedMapKeys(deleted, key, subDeleted)
				if len(subPatch) > 0 {
					patch[key] = subPatch
				}
				continue
			}
			deleted.ReplaceKeys = append(deleted.ReplaceKeys, key)
		}
		patch[key] = afterRaw
	}

	for _, field := range gachaPatchAlwaysSyncFields {
		if raw, ok := afterMap[field]; ok {
			if _, already := patch[field]; !already {
				patch[field] = raw
			}
		}
	}
	sort.Strings(deleted.ReplaceKeys)

	var outDeleted *GachaStateDeleted
	if !deleted.isEmpty() {
		outDeleted = deleted
	}
	candidate := GachaStatePatchResult{
		FullSave: false,
		Patch:    patch,
		Deleted:  outDeleted,
	}
	candidateBytes, err := common.Marshal(candidate)
	if err != nil {
		return nil, err
	}
	if len(afterBytes) > 0 && len(candidateBytes)*2 > len(afterBytes) {
		return &GachaStatePatchResult{FullSave: true}, nil
	}
	return &candidate, nil
}

func ApplyGachaStatePatchToState(before *GachaGameState, patch map[string]any, deleted *GachaStateDeleted) (*GachaGameState, error) {
	if before == nil {
		return nil, ErrGachaRunState
	}
	baseBytes, err := common.Marshal(before)
	if err != nil {
		return nil, err
	}
	var doc map[string]any
	if err := json.Unmarshal(baseBytes, &doc); err != nil {
		return nil, err
	}
	replaceSet := map[string]bool{}
	if deleted != nil {
		for _, k := range deleted.ReplaceKeys {
			replaceSet[k] = true
		}
		for _, field := range deleted.Fields {
			delete(doc, field)
		}
		deleteFromMap := func(domain string, keys []string) {
			if len(keys) == 0 {
				return
			}
			if sub, ok := doc[domain].(map[string]any); ok {
				for _, k := range keys {
					delete(sub, k)
				}
			}
		}
		deleteFromMap("girls", deleted.GirlIDs)
		deleteFromMap("card_power", deleted.CardPowerIDs)
		deleteFromMap("squad_power", deleted.SquadPowerIDs)
		deleteFromMap("sigils", deleted.SigilIDs)
		for domain, keys := range deleted.MapKeys {
			deleteFromMap(domain, keys)
		}
		if len(deleted.MailboxIDs) > 0 {
			if mb, ok := doc["mailbox"].(map[string]any); ok {
				if msgs, ok := mb["messages"].([]any); ok {
					filtered := make([]any, 0, len(msgs))
					for _, raw := range msgs {
						msg, ok := raw.(map[string]any)
						id, _ := msg["id"].(string)
						if ok && slices.Contains(deleted.MailboxIDs, id) {
							continue
						}
						filtered = append(filtered, raw)
					}
					mb["messages"] = filtered
				}
			}
		}
	}
	if len(patch) > 0 {
		patchBytes, err := common.Marshal(patch)
		if err != nil {
			return nil, err
		}
		var patchDoc map[string]any
		if err := json.Unmarshal(patchBytes, &patchDoc); err != nil {
			return nil, err
		}
		for key, val := range patchDoc {
			if gachaPatchMapDomains[key] && !replaceSet[key] {
				if patchMap, ok := val.(map[string]any); ok {
					targetMap, ok := doc[key].(map[string]any)
					if !ok || targetMap == nil {
						targetMap = map[string]any{}
						doc[key] = targetMap
					}
					for subKey, subVal := range patchMap {
						targetMap[subKey] = subVal
					}
					continue
				}
			}
			doc[key] = val
		}
	}
	mergedBytes, err := common.Marshal(doc)
	if err != nil {
		return nil, err
	}
	var merged GachaGameState
	if err := common.Unmarshal(mergedBytes, &merged); err != nil {
		return nil, err
	}
	return &merged, nil
}

func captureGachaPatchBefore(db *gorm.DB, userID int, opts GachaPatchOptions) (*GachaGameState, int64, bool, error) {
	if !opts.Enabled || userID <= 0 {
		return nil, 0, false, nil
	}
	var player GachaPlayer
	err := db.Select("user_id", "revision", "state").Where("user_id = ?", userID).First(&player).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, 0, false, nil
	}
	if err != nil {
		return nil, 0, false, err
	}
	if opts.HasBaseRev && player.Revision != opts.BaseRevision {
		return nil, player.Revision, false, nil
	}
	var before GachaGameState
	if err := decodeGachaCipherDocument([]byte(player.State), &before); err != nil {
		return nil, player.Revision, false, nil
	}
	before.cipherSeed = ""
	return &before, player.Revision, true, nil
}

func computeGachaCompactETag(db *gorm.DB, userID int, now time.Time) string {
	meta, err := loadGachaProfileMetaWithOptions(db, userID, true, now)
	if err != nil || meta.NeedsInit {
		return ""
	}
	return meta.ETag
}

func applyGachaPatchEnvelope(
	userID int,
	opts GachaPatchOptions,
	beforeState *GachaGameState,
	beforeRev int64,
	hasBefore bool,
	afterState *GachaGameState,
	afterRev int64,
	now time.Time,
) (baseRev *int64, etag string, fullSave *bool, patch map[string]any, deleted *GachaStateDeleted, keepSave bool) {
	if !opts.Enabled {
		return nil, "", nil, nil, nil, true
	}
	etag = computeGachaCompactETag(DB, userID, now)
	trueVal := true
	falseVal := false
	if hasBefore {
		revCopy := beforeRev
		baseRev = &revCopy
	}
	if !hasBefore || beforeState == nil || afterState == nil || afterRev != beforeRev+1 || (opts.HasBaseRev && opts.BaseRevision != beforeRev) {
		return baseRev, etag, &trueVal, nil, nil, true
	}
	if beforeState.Daily.Date != afterState.Daily.Date || beforeState.FirstVoyage != afterState.FirstVoyage {
		return baseRev, etag, &trueVal, nil, nil, true
	}
	computed, err := computeGachaPatchDocuments(displaySave(beforeState), displaySave(afterState), beforeState.Mailbox, afterState.Mailbox)
	if err != nil || computed == nil || computed.FullSave {
		return baseRev, etag, &trueVal, nil, nil, true
	}
	return baseRev, etag, &falseVal, computed.Patch, computed.Deleted, false
}

func ApplyGachaActionWithOptions(userID int, intent GachaActionIntent, opts GachaPatchOptions, now time.Time) (*GachaActionResult, error) {
	if !opts.Enabled {
		return ApplyGachaAction(userID, intent, now)
	}
	beforeState, beforeRev, hasBefore, err := captureGachaPatchBefore(DB, userID, opts)
	if err != nil {
		return nil, err
	}
	result, err := ApplyGachaAction(userID, intent, now)
	if err != nil {
		return nil, err
	}
	baseRev, etag, fullSave, patch, deleted, keepSave := applyGachaPatchEnvelope(userID, opts, beforeState, beforeRev, hasBefore, result.Save, result.Revision, now)
	result.BaseRevision = baseRev
	result.ETag = etag
	result.FullSave = fullSave
	result.Patch = patch
	result.Deleted = deleted
	if !keepSave {
		result.Save = nil
	}
	return result, nil
}

func StartGachaRunWithOptions(userID int, stageID, requestID string, opts GachaPatchOptions, now time.Time) (*GachaRunResult, error) {
	if !opts.Enabled {
		return StartGachaRun(userID, stageID, requestID, now)
	}
	beforeState, beforeRev, hasBefore, err := captureGachaPatchBefore(DB, userID, opts)
	if err != nil {
		return nil, err
	}
	result, err := StartGachaRun(userID, stageID, requestID, now)
	if err != nil {
		return nil, err
	}
	baseRev, etag, fullSave, patch, deleted, keepSave := applyGachaPatchEnvelope(userID, opts, beforeState, beforeRev, hasBefore, result.Save, result.Revision, now)
	result.BaseRevision = baseRev
	result.ETag = etag
	result.FullSave = fullSave
	result.Patch = patch
	result.Deleted = deleted
	if !keepSave {
		result.Save = nil
	}
	return result, nil
}

func FinishGachaRunWithOptions(userID int, runID string, abandon bool, opts GachaPatchOptions, now time.Time) (*GachaFinishResult, error) {
	if !opts.Enabled {
		return FinishGachaRun(userID, runID, abandon, now)
	}
	beforeState, beforeRev, hasBefore, err := captureGachaPatchBefore(DB, userID, opts)
	if err != nil {
		return nil, err
	}
	result, err := FinishGachaRun(userID, runID, abandon, now)
	if err != nil {
		return nil, err
	}
	baseRev, etag, fullSave, patch, deleted, keepSave := applyGachaPatchEnvelope(userID, opts, beforeState, beforeRev, hasBefore, result.Save, result.Revision, now)
	result.BaseRevision = baseRev
	result.ETag = etag
	result.FullSave = fullSave
	result.Patch = patch
	result.Deleted = deleted
	if !keepSave {
		result.Save = nil
	}
	return result, nil
}
