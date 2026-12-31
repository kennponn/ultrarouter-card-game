package model

import (
	"errors"
)

var (
	ErrGachaIntent        = errors.New("invalid game intent")
	ErrGachaChoiceChanged = errors.New("card ownership changed before confirmation")
	ErrGachaFunds         = errors.New("not enough game resources")
	ErrGachaLocked        = errors.New("dungeon stage is locked")
	ErrGachaTeam          = errors.New("invalid owned team")

	ErrGachaNotReady   = errors.New("dungeon battle has not finished")
	ErrGachaReplay     = errors.New("request id was reused for a different intent")
	ErrGachaConcurrent = errors.New("game state changed concurrently; retry with the same request id")
)

const gachaMaxResource = 1_000_000_000
const gachaGoldUnit = 1
const gachaMaxGold = 1_000_000_000_000_000
const gachaGoldUnitVersion = 2
const gachaLegacyGoldUnit = 10_000

func gachaResourceLimit(id string) int {
	if id == "gold" {
		return gachaMaxGold
	}
	return gachaMaxResource
}

func scaleGachaGold(resources map[string]int) {
	if amount, ok := resources["gold"]; ok {
		if amount < 0 || amount > gachaMaxResource {
			panic("invalid gold rule")
		}
		resources["gold"] = amount * gachaGoldUnit
	}
}

func convertGachaResourceGold(resources map[string]int, divisor int) error {
	amount, exists := resources["gold"]
	if !exists {
		return nil
	}
	if amount < 1 || amount > gachaMaxGold {
		return ErrGachaRunState
	}
	if gold := amount / divisor; gold > 0 {
		resources["gold"] = gold
	} else {
		delete(resources, "gold")
	}
	return nil
}
