/* ============================================================
   葬星讨伐 · 世界首领 (01 Lobby / 04 Grand Ranking & Rewards / 05 Bespoke Battle HUD)
   ============================================================ */
(() => {
  const WB_ASSETS = {
    bossPhase1: "content/bosses/world-sovereign-jinqiong/assets/portrait-cut.webp",
    bossEnrage: "content/bosses/world-sovereign-jinqiong/assets/phase-two-cut.webp",
    crest: "assets/ui/world-boss/crest.webp",
    wingLeft: "assets/ui/world-boss/wing-left.webp",
    wingRight: "assets/ui/world-boss/wing-right.webp",
    slayerCrown: "assets/ui/world-boss/slayer-crown.webp",
  };

  const WB_DEFAULT_CFG = {
    schedule: {
      openHour: 8,
      closeHour: 23,
      dailyFreeAttempts: 3,
      quickChaseDamageRatio: 0.92,
    },
    boss: {
      id: "world-sovereign-jinqiong",
      name: "万骸噬日皇 · 烬穹",
      title: "葬星原罪 · 世界首领",
      maxRounds: 20,
      enrageRound: 15,
      frenzyHpPercent: 10,
      dynamicTierScaling: { visualHpBars: 100, rewardBonusPerLevel: 0.05 },
      parts: [
        { id: "left_wing_eclipse_ring", name: "左翼 · 蚀日星环", respawnRounds: 5 },
        { id: "right_wing_abyss_bellbone", name: "右翼 · 归墟钟骨", respawnRounds: 5 },
      ],
    },
    rewards: {
      perAttempt: { gear_material_box: 3, mat_r: 15, forge_ore: 6, gold: 25000 },
      dailyDamageMilestones: [
        { tier: 1, damage: 100000, items: { gear_material_box: 4, mat_r: 20, forge_ore: 8, gold: 30000 } },
        { tier: 2, damage: 500000, items: { gear_material_box: 6, mat_r: 30, mat_sr: 10, forge_ore: 12, gear_plate: 6, gear_thread: 6 } },
        { tier: 3, damage: 1500000, items: { gear_material_box: 8, mat_r: 40, mat_sr: 15, forge_ore: 16, gold: 60000 } },
        { tier: 4, damage: 3000000, items: { gear_material_box: 10, mat_r: 50, mat_sr: 20, mat_ssr: 5, forge_ore: 20, gear_plate: 12, gear_thread: 12 } },
        { tier: 5, damage: 6000000, items: { gear_material_box: 12, mat_r: 60, mat_sr: 25, mat_ssr: 10, forge_ore: 25, weapon_core: 1, gold: 100000 } },
        { tier: 6, damage: 10000000, items: { gear_material_box: 15, mat_r: 75, mat_sr: 30, mat_ssr: 15, forge_ore: 30, gear_plate: 20, gear_thread: 20 } },
        { tier: 7, damage: 16000000, items: { gear_material_box: 18, mat_r: 90, mat_sr: 40, mat_ssr: 20, forge_ore: 40, stellar_core: 1, gold: 150000 } },
        { tier: 8, damage: 25000000, items: { gear_material_box: 22, mat_r: 110, mat_sr: 50, mat_ssr: 30, forge_ore: 50, stellar_core: 1, weapon_core: 2 } },
      ],
      dailyRankTiers: [
        { from: 1, to: 1, label: "第 1 名 · 讨伐魁首", items: { gear_material_box: 60, mat_r: 260, mat_sr: 140, mat_ssr: 90, forge_ore: 120, gear_plate: 45, gear_thread: 45, stellar_core: 4, weapon_core: 4, gold: 5000 } },
        { from: 2, to: 2, label: "第 2 名 · 星海次席", items: { gear_material_box: 50, mat_r: 220, mat_sr: 115, mat_ssr: 75, forge_ore: 100, gear_plate: 38, gear_thread: 38, stellar_core: 1, weapon_core: 1, gold: 4000 } },
        { from: 3, to: 3, label: "第 3 名 · 破晓季军", items: { gear_material_box: 42, mat_r: 190, mat_sr: 95, mat_ssr: 62, forge_ore: 85, gear_plate: 32, gear_thread: 32, stellar_core: 1, weapon_core: 1, gold: 3200 } },
        { from: 4, to: 10, label: "第 4–10 名", items: { gear_material_box: 34, mat_r: 155, mat_sr: 75, mat_ssr: 48, forge_ore: 68, gear_plate: 24, gear_thread: 24, weapon_core: 1, gold: 2400 } },
        { from: 11, to: 20, label: "第 11–20 名", items: { gear_material_box: 26, mat_r: 120, mat_sr: 58, mat_ssr: 36, forge_ore: 52, gear_plate: 18, gear_thread: 18, gold: 1800 } },
        { from: 21, to: 50, label: "第 21–50 名", items: { gear_material_box: 20, mat_r: 95, mat_sr: 42, mat_ssr: 24, forge_ore: 38, gear_plate: 14, gear_thread: 14, gold: 1400 } },
        { from: 51, to: 100, label: "第 51–100 名", items: { gear_material_box: 15, mat_r: 70, mat_sr: 30, mat_ssr: 15, forge_ore: 28, gear_plate: 10, gear_thread: 10, gold: 1000 } },
        { from: 101, to: 300, label: "第 101–300 名", items: { gear_material_box: 10, mat_r: 50, mat_sr: 20, mat_ssr: 8, forge_ore: 20, gear_plate: 6, gear_thread: 6, gold: 700 } },
        { from: 301, to: 999999, label: "301 名以后 · 上榜参与", items: { gear_material_box: 6, mat_r: 30, mat_sr: 10, mat_ssr: 4, forge_ore: 12, gear_plate: 4, gear_thread: 4, gold: 450 } },
      ],
      killingBlowBonus: {
        items: { stellar_core: 3, gear_material_box: 40, forge_ore: 80, gear_plate: 30, gear_thread: 30, mat_r: 180, mat_sr: 90, mat_ssr: 50, weapon_core: 3, gold_pouch: 1 },
        firstKillKeepsakes: ["title_worldboss_slayer", "frame_eclipse_slayer"],
      },
      dawnAssistBonus: {
        windowSecondsBeforeKill: 60,
        items: { stellar_core: 1, gear_material_box: 12, mat_r: 60, mat_sr: 25, mat_ssr: 12, forge_ore: 24, gold: 120000 },
      },
      serverKillCelebrationBonus: {
        items: { gear_material_box: 10, mat_r: 50, mat_sr: 20, mat_ssr: 10, forge_ore: 20, gold: 100000 },
      },
    },
  };

  const WB = {
    view: null,
    etag: "",
    viewEpoch: null,
    loading: false,
    busy: false,
    modalTab: "ranks",
    countdownTimer: 0,
    squadDraft: [],
    battle: null,
    renderedDigest: "",
    lastFetchedAt: 0,
  };

  function wbEsc(value) {
    if (typeof esc === "function") return esc(value);
    return String(value ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
  }

  function wbFmtNum(num) {
    const val = Math.max(0, Math.round(Number(num) || 0));
    return val.toLocaleString("en-US");
  }

  function wbFmtCompact(num) {
    const val = Math.max(0, Number(num) || 0);
    if (val >= 1e8) return (val / 1e8).toFixed(2).replace(/\.00$/, "") + "亿";
    if (val >= 1e4) return (val / 1e4).toFixed(1).replace(/\.0$/, "") + "万";
    return wbFmtNum(val);
  }

  let wbGirlSource = null;
  let wbGirlMap = new Map();
  function wbGirl(id) {
    if (!id) return null;
    if (typeof GIRLS_BY_ID !== "undefined") return GIRLS_BY_ID.get(id) || null;
    if (typeof GIRLS !== "undefined" && Array.isArray(GIRLS)) {
      if (wbGirlSource !== GIRLS) {
        wbGirlSource = GIRLS;
        wbGirlMap = new Map(GIRLS.map(girl => [girl.id, girl]));
      }
      return wbGirlMap.get(id) || null;
    }
    return null;
  }

  function wbGirlImg(id) {
    const girl = wbGirl(id);
    if (!girl) return WB_ASSETS.crest;
    const raw = girl.img || "";
    return typeof unitAsset === "function" ? unitAsset(raw) : raw;
  }

  function wbRewardTokens(items, level = 1, applyScale = false) {
    if (!items || typeof items !== "object") return "";
    const mult = applyScale ? (1 + Math.max(0, level - 1) * 0.05) : 1;
    return Object.entries(items)
      .filter(([, count]) => Number(count) > 0)
      .map(([id, count]) => {
        const scaled = (!applyScale || id === "stellar_core" || id === "weapon_core" || id === "gold_pouch")
          ? Math.round(count)
          : Math.max(1, Math.round(count * mult));
        if (typeof itemToken === "function") return itemToken(id, scaled);
        return `<span class="wb-pill">${wbEsc(id)} ×${wbFmtNum(scaled)}</span>`;
      }).join("");
  }

  function wbCurrentSquad() {
    const viewSquad = WB.view?.me?.squad;
    if (Array.isArray(viewSquad) && viewSquad.length) return viewSquad.slice(0, 6);
    if (typeof SAVE !== "undefined" && SAVE) {
      const modeSquad = SAVE.modeSquads?.world_boss || SAVE.mode_squads?.world_boss;
      if (Array.isArray(modeSquad) && modeSquad.length) return modeSquad.slice(0, 6);
      if (Array.isArray(SAVE.squad) && SAVE.squad.length) return SAVE.squad.slice(0, 6);
    }
    return [];
  }

  function wbSquadPower(ids) {
    if (typeof powerOf === "function") {
      return ids.reduce((sum, id) => sum + (Number(powerOf(id)) || 0), 0);
    }
    return 0;
  }

  function wbClaimableMilestones(view) {
    const cfg = view?.config || WB_DEFAULT_CFG;
    const total = Number(view?.me?.total_damage || 0);
    const claimed = new Set(view?.me?.claimed_milestones || []);
    return (cfg.rewards?.dailyDamageMilestones || []).filter(ms => total >= ms.damage && !claimed.has(ms.tier));
  }

  function wbFormatCountdown(targetMs) {
    const now = (typeof Store !== "undefined" && typeof Store.serverNow === "function") ? Store.serverNow() : Date.now();
    const diff = Math.max(0, Math.floor((Number(targetMs || 0) - now) / 1000));
    const hrs = String(Math.floor(diff / 3600)).padStart(2, "0");
    const mins = String(Math.floor((diff % 3600) / 60)).padStart(2, "0");
    const secs = String(diff % 60).padStart(2, "0");
    return `${hrs}:${mins}:${secs}`;
  }

  function wbSyncBadges() {
    const view = WB.view;
    const claimable = view ? wbClaimableMilestones(view).length + (view.me?.can_claim_celebration ? 1 : 0) : 0;
    const remaining = view ? Math.max(0, (view.me?.max_attempts || 3) - (view.me?.attempts || 0)) : 0;
    const count = claimable > 0 ? claimable : (view && view.is_open_window ? remaining : 0);
    const nextText = count > 0 ? String(count) : "";
    const nextHidden = count <= 0;
    document.querySelectorAll("[data-world-boss-badge]").forEach(el => {
      if (el.textContent !== nextText) el.textContent = nextText;
      if (el.hidden !== nextHidden) el.hidden = nextHidden;
    });
  }

  function wbViewDigest(view) {
    if (!view) return "";
    const viewSquad = Array.isArray(view.me?.squad) && view.me.squad.length
      ? view.me.squad.slice(0, 6)
      : wbCurrentSquad();
    const ranks = (view.leaderboard || view.top_ranks || view.ranks || view.rankings || []).map(row => [
      row.rank,
      row.user_id,
      row.name,
      row.total_damage,
      row.best_damage,
      row.share_pct,
      row.squad,
    ]);
    return JSON.stringify([
      Store.revision,
      view.day,
      view.level,
      view.phase,
      view.current_hp,
      view.max_hp,
      view.hp_percent,
      view.is_open_window,
      view.phantom_mode,
      view.killed,
      view.killer_name,
      view.open_at,
      view.close_at,
      view.me?.attempts,
      view.me?.max_attempts,
      view.me?.total_damage,
      view.me?.best_damage,
      view.me?.can_claim_celebration,
      view.me?.can_quick_chase,
      view.me?.claimed_milestones,
      viewSquad,
      ranks,
    ]);
  }

  function stopWorldBossUpdates() {
    clearTimeout(WB.countdownTimer);
    WB.countdownTimer = 0;
  }

  async function refreshWorldBoss(silent = false) {
    if (!Store.ready() || WB.busy || WB.loading) return;
    const epoch = Store.sessionEpoch;
    const request = WB.loading = {};
    WB.error = '';
    let shouldRender = true;
    try {
      const path = SITE.ep.worldBoss + '?omit_save=1';
      const cached = WB.view, revision = Store.revision;
      const tag = cached && WB.viewEpoch === epoch && cached.revision === revision && !Store.isDayChanged?.() ? WB.etag : '';
      const response = typeof Store.apiWithMeta === 'function'
        ? await Store.apiWithMeta(path, 'GET', null, tag ? {'If-None-Match':tag} : null)
        : {status:200, data:await Store.api(path, 'GET')};
      if (request !== WB.loading || epoch !== Store.sessionEpoch) return;
      if (response.status === 304) {
        if (!tag) throw new Error('世界首领数据不完整');
        if (cached !== WB.view || revision !== Store.revision || Store.isDayChanged?.()) {
          WB.etag = '';
          WB.loading = false;
          return refreshWorldBoss(silent);
        }
        WB.lastFetchedAt = Date.now();
        shouldRender = !document.querySelector('#worldboss-body .wb-life');
        return;
      }
      const data = response.data;
      if (!data?.me || !data.config) throw new Error('世界首领数据不完整');
      if (Number.isSafeInteger(data.revision) && data.revision < Store.revision) return;
      const nextDigest = wbViewDigest(data);
      const hasLobby = Boolean(document.querySelector('#worldboss-body .wb-lobby'));
      shouldRender = !silent || !hasLobby || nextDigest !== WB.renderedDigest;
      WB.view = data;
      WB.etag = response.etag || '';
      WB.viewEpoch = epoch;
      WB.lastFetchedAt = Date.now();
    } catch (err) {
      if (request !== WB.loading || epoch !== Store.sessionEpoch) return;
      WB.error = err.message || '讨伐情报同步失败';
      if (!silent || WB.view) toast(WB.error);
    } finally {
      if (request === WB.loading) {
        WB.loading = false;
        wbSyncBadges();
        if (document.body.dataset.page === 'page-worldboss') {
          if (shouldRender) renderWorldBoss();
          else if (WB.view && !document.hidden) wbStartCountdown();
        }
      }
    }
  }

  function nextBoundary(view) {
    if (view.is_open_window) return view.close_at;
    return view.open_at + (view.server_now >= view.close_at ? 86400000 : 0);
  }

  function wbStartCountdown() {
    stopWorldBossUpdates();
    if (document.hidden || document.body.dataset.page !== 'page-worldboss' || !WB.view) return;
    let elapsed = 0;
    const tick = () => {
      if (document.hidden || document.body.dataset.page !== 'page-worldboss' || !WB.view) {
        stopWorldBossUpdates();
        return;
      }
      const target = nextBoundary(WB.view);
      const clock = document.getElementById('wb-countdown-val');
      const formatted = wbFormatCountdown(target);
      if (clock && clock.textContent !== formatted) clock.textContent = formatted;
      if (!WB.battle && !document.querySelector('#modal-mask:not(.hidden)') &&
          (++elapsed >= 30 || (!WB.error && Store.serverNow() >= target))) {
        elapsed = 0;
        refreshWorldBoss(true);
      }
      if (!document.hidden && document.body.dataset.page === 'page-worldboss' && WB.view) {
        WB.countdownTimer = setTimeout(tick, 1000);
      }
    };
    WB.countdownTimer = setTimeout(tick, 1000);
  }

  const wbArt = name => `assets/ui/world-boss/${name}.webp`;
  function wbRank(row, full = false) {
    const ids = (row.squad || []).slice(0, full ? 6 : 1);
    const art = ids.length ? ids.map(id => wbGirlImg(id)) : [WB_ASSETS.crest];
    return `<div class="wb-row rank-${row.rank}" title="最高 ${wbFmtNum(row.best_damage)} · ${Number(row.share_pct || 0).toFixed(1)}%">
      <strong>${row.rank}</strong><div class="wb-mini-squad">${art.map(src => `<img src="${wbEsc(src)}" alt="">`).join('')}</div>
      <b>${wbEsc(row.name)}</b><span>${wbFmtNum(row.total_damage)}${full ? `<small>单场 ${wbFmtCompact(row.best_damage)}</small>` : ""}</span>${full ? '' : `<small>${Number(row.share_pct || 0).toFixed(1)}%</small>`}</div>`;
  }

  function renderWorldBoss() {
    const container = document.getElementById('worldboss-body');
    if (!container) return;
    const view = WB.view;
    const back = `<div class="wb-back"><button aria-label="返回" onclick="navigateBackFromSubpage()"><img src="${wbArt('back')}" alt=""></button>世界首领<button onclick="openWorldBossRulesModal()" aria-label="规则">?</button></div>`;
    if (!view) {
      WB.renderedDigest = "";
      WB.renderedStructure = "";
      container.innerHTML = `<div class="wb-lobby">${back}<div class="wb-wait">${WB.error ? `${wbEsc(WB.error)} <button class="wb-mini-btn" onclick="refreshWorldBoss()">重新同步</button>` : '正在读取讨伐情报…'}</div></div>`;
      return;
    }
    const nextDigest = wbViewDigest(view);
    const me = view.me;
    const squad = wbCurrentSquad();
    const hp = Math.max(0, Math.min(100, Number(view.hp_percent)));
    const remaining = Math.max(0, me.max_attempts - me.attempts);
    const ready = view.is_open_window && remaining && squad.length;
    const rewards = wbClaimableMilestones(view).length;
    const lobbyEl = container.querySelector('.wb-lobby');
    const hasLobby = Boolean(lobbyEl && lobbyEl.querySelector('.wb-life'));
    if (hasLobby && WB.renderedDigest === nextDigest) {
      wbStartCountdown();
      wbSyncBadges();
      return;
    }
    const structureKey = JSON.stringify([
      view.config?.boss?.name || '',
      view.level,
      squad.map(id => [id, SAVE?.girls?.[id]?.level || 0, SAVE?.girls?.[id]?.star || 0]),
      wbSquadPower(squad),
      Boolean(me.can_quick_chase && ready),
    ]);
    if (hasLobby && WB.renderedStructure === structureKey) {
      WB.renderedDigest = nextDigest;
      lobbyEl.classList.toggle('is-enraged', view.phase === 3);
      const hpFill = lobbyEl.querySelector('.wb-hp-track i');
      const hpWidth = `${hp}%`;
      if (hpFill && hpFill.style.width !== hpWidth) hpFill.style.width = hpWidth;
      const hpLabel = lobbyEl.querySelector('.wb-hp-track b');
      const hpText = `${wbFmtNum(view.current_hp)} / ${wbFmtNum(view.max_hp)}　×${Math.ceil(hp)}`;
      if (hpLabel && hpLabel.textContent !== hpText) hpLabel.textContent = hpText;
      const phaseMarks = [100, 60, 20, 10];
      lobbyEl.querySelectorAll('.wb-phase-line span').forEach((span, idx) => {
        const lit = hp <= phaseMarks[idx];
        if (span.classList.contains('lit') !== lit) span.classList.toggle('lit', lit);
      });
      const clockLabel = lobbyEl.querySelector('.wb-clock > span');
      const expectedClockPrefix = view.is_open_window ? '讨伐剩余' : '距离开战';
      if (clockLabel?.firstChild?.nodeType === 3 && clockLabel.firstChild.nodeValue !== expectedClockPrefix) {
        clockLabel.firstChild.nodeValue = expectedClockPrefix;
      }
      const clockVal = document.getElementById('wb-countdown-val');
      const formattedClock = wbFormatCountdown(nextBoundary(view));
      if (clockVal && clockVal.textContent !== formattedClock) clockVal.textContent = formattedClock;
      const topThree = lobbyEl.querySelector('.wb-top-three');
      if (topThree) {
        const nextTopHtml = (view.leaderboard || []).slice(0, 3).map(r => wbRank(r)).join('') || '<span>虚位以待<br>点击查看战功榜与赏格</span>';
        if (topThree.dataset.topSig !== nextTopHtml) {
          topThree.dataset.topSig = nextTopHtml;
          topThree.innerHTML = nextTopHtml;
        }
      }
      const msBtn = lobbyEl.querySelector('[data-wb-milestones-btn]');
      if (msBtn) {
        let sup = msBtn.querySelector('sup');
        if (rewards > 0) {
          if (!sup) { sup = document.createElement('sup'); msBtn.append(sup); }
          if (sup.textContent !== String(rewards)) sup.textContent = String(rewards);
        } else if (sup) {
          sup.remove();
        }
      }
      const fightBtn = lobbyEl.querySelector('.wb-fight');
      if (fightBtn) {
        const nextDisabled = !ready;
        if (fightBtn.disabled !== nextDisabled) fightBtn.disabled = nextDisabled;
        const fightText = view.phantom_mode ? '残影演武' : '出战讨伐';
        if (fightBtn.firstChild?.nodeType === 3 && fightBtn.firstChild.nodeValue !== fightText) {
          fightBtn.firstChild.nodeValue = fightText;
        }
        const small = fightBtn.querySelector('small');
        const smallText = !squad.length ? '请先编队' : !view.is_open_window ? '未开放' : `(${remaining}/${me.max_attempts})`;
        if (small && small.textContent !== smallText) small.textContent = smallText;
      }
      wbStartCountdown();
      wbSyncBadges();
      return;
    }
    WB.renderedDigest = nextDigest;
    WB.renderedStructure = structureKey;
    const cards = Array.from({length:6}, (_,i) => {
      const id = squad[i], girl = wbGirl(id), own = SAVE.girls[id];
      if (!girl || !own) return '<span class="wb-squad-card">＋</span>';
      return `<span class="wb-squad-card"><img src="${wbEsc(wbGirlImg(id))}" alt="${wbEsc(girl.name)}"><small>${wbEsc(girl.rarity)}</small><b>Lv.${own.level}<br><em>${own.star > 6 ? '★ ×'+own.star : '★'.repeat(own.star)}</em></b></span>`;
    }).join('');
    const topHtml = (view.leaderboard||[]).slice(0,3).map(r=>wbRank(r)).join('') || '<span>虚位以待<br>点击查看战功榜与赏格</span>';
    container.innerHTML = `<div class="wb-lobby ${view.phase === 3 ? 'is-enraged' : ''}">
      ${back}
      <div class="wb-life"><img src="${wbArt('dragon')}" alt=""><div>${wbEsc(view.config.boss.name)} <small>Lv.${view.level} 永劫灾厄</small></div>
        <div class="wb-hp-track"><i style="width:${hp}%"></i><b>${wbFmtNum(view.current_hp)} / ${wbFmtNum(view.max_hp)}　×${Math.ceil(hp)}</b></div>
        <div class="wb-phase-line">${[100,60,20,10].map(n => `<span class="${hp<=n ? 'lit':''}">${n}%${n===10?' 狂暴':''}</span>`).join('')}</div>
      </div>
      <button class="wb-clock" onclick="refreshWorldBoss()" aria-label="更新讨伐情报"><span>${view.is_open_window?'讨伐剩余':'距离开战'}<b id="wb-countdown-val">${wbFormatCountdown(nextBoundary(view))}</b></span><img src="${wbArt('dial')}" alt=""></button>
      ${['left','core','right'].map((p,i)=>`<button class="wb-weakpoint" style="left:${[20,48,62][i]}%;top:${[32,42,58][i]}%" onclick="openWorldBossWeakpoint('${p}')" aria-label="${['蚀日星环','星骨核心','归墟钟骨'][i]}">✧</button>`).join('')}
      <aside class="wb-rank-panel wb-frame">
        <button data-wb-ranking-btn onclick="openWorldBossRankingModal()">✧　伤害排行榜　✧</button>
        <button class="wb-top-three" onclick="openWorldBossRankingModal()">${topHtml}</button>
        <div class="wb-prizes">
          <button data-wb-milestones-btn onclick="openWorldBossRankingModal('milestones')"><img src="${wbArt('ranks')}" alt="">伤害奖励${rewards?`<sup>${rewards}</sup>`:''}</button>
          <button onclick="openWorldBossRankingModal('monument')"><img src="${wbArt('saber')}" alt="">击杀悬赏${me.can_claim_celebration?'<sup>!</sup>':''}</button>
          <button onclick="openWorldBossRulesModal()"><img src="${wbArt('rules')}" alt="">讨伐规则</button>
        </div>
      </aside>
      <button class="wb-formation wb-frame" onclick="openWorldBossSquadModal()">✥ 我方阵容　⚔ 战力 · ${wbFmtNum(wbSquadPower(squad))}<span>${cards}</span></button>
      ${me.can_quick_chase && ready ? '<button class="wb-chase wb-mini-btn" onclick="startWorldBossQuickChase()">一键追击</button>' : ''}
      <div class="wb-actions"><button class="wb-fight" onclick="startWorldBossChallenge()" ${ready?'':'disabled'}>${view.phantom_mode?'残影演武':'出战讨伐'}<small>${!squad.length?'请先编队':!view.is_open_window?'未开放':`(${remaining}/${me.max_attempts})`}</small></button>
        <button onclick="startWorldBossPractice()" ${squad.length?'':'disabled'}><img src="${wbArt('knight')}" alt="">战术模拟</button>
        <button onclick="openWorldBossSquadModal()"><img src="${wbArt('squad')}" alt="">编队</button></div>
      </div>`;
    const topThreeEl = container.querySelector('.wb-top-three');
    if (topThreeEl) topThreeEl.dataset.topSig = topHtml;
    window.UI?.enhanceContainer?.(container);
    wbStartCountdown();
    wbSyncBadges();
  }

  function openWorldBossWeakpoint(part) {
    const info = {
      left: {
        title: "左翼 · 蚀日星环",
        img: WB_ASSETS.wingLeft,
        lines: [
          "存活光环：本体获得 25% 最终减伤；每回合结束吸取我方全体 8 点怒气。",
          "部位击破：立即削减 Boss 10 点星骨韧性，我方全体恢复 30 怒气并净化 2 层异常。",
          "重组周期：被击破 5 回合后自星骸重新凝聚，建议优先点杀！",
        ],
      },
      right: {
        title: "右翼 · 归墟钟骨",
        img: WB_ASSETS.wingRight,
        lines: [
          "存活光环：Boss 速度 +20，且每次攻击额外施加 1 层「星蚀」。",
          "部位击破：立即削减 Boss 10 点星骨韧性，并使 Boss 防御降低 35%（持续 3 回合）。",
          "重组周期：被击破 5 回合后重组，破翼后衔接大招可打出爆发窗口！",
        ],
      },
      core: {
        title: "星骨核心 · 四大专属机制",
        img: WB_ASSETS.crest,
        lines: [
          "北京时 08:00–23:00 讨伐，每日 3 次，23:05 邮件结算排名奖励。战术模拟不消耗次数。点击大厅龙翼可查看部位情报。",
          "【星骨韧性 BREAK】打空青色韧性条击退 Boss 行动条并进入 2 回合易伤（防御 -55%、承伤 +60%/狂暴+85%、受暴伤 +40%），全队回怒 +25、攻击 +20%。",
          "【黑日凝视】第 3/7/11/15 回合点名累计伤害最高少女（伤害 +45%、获能 +20、承伤 +60%）；若 2 回合内未破韧将触发 320% 倍率日蚀处决！",
          "【噬星过载 0/12】累计受击 12 次触发：单回合暴击≥4次或破防大招≥3次触发「熵逆反噬」重创 Boss，否则 Boss 触发黑日反震并窃怒。",
          "【猩红狂暴 & 终焉狂热】第 15 回合狂暴递增攻穿；Boss 血量 ≤10% 全服触发「终焉狂热」我方最终伤害 +35%！",
        ],
      },
    }[part];
    if (!info || typeof showModal !== "function") return;
    showModal(`
      <div class="wb-squad-modal" style="max-width:520px;">
        <div style="display:flex;align-items:center;gap:12px;">
          <img src="${info.img}" alt="" style="width:48px;height:48px;border-radius:10px;border:1.5px solid #ffe49c;">
          <div>
            <h3 style="margin:0;color:#ffe6a0;">${wbEsc(info.title)}</h3>
            <small style="color:#a9c4e6;">葬星讨伐 · 战术情报</small>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px;font-size:13px;line-height:1.55;">
          ${info.lines.map(line => `<div style="padding:8px 10px;border-radius:9px;background:rgba(255,255,255,0.05);border:1px solid rgba(236,198,120,0.22);">${wbEsc(line)}</div>`).join("")}
        </div>
        <div style="text-align:right;">
          <button type="button" class="wb-mini-btn" onclick="closeModal()">明白了</button>
        </div>
      </div>
    `);
  }

  function openWorldBossRulesModal() {
    openWorldBossWeakpoint("core");
  }

  /* ============================================================
     04 GRAND RANKING, REWARDS & MILESTONES MODAL
     ============================================================ */
  function openWorldBossRankingModal(tab = "ranks") {
    WB.modalTab = tab || "ranks";
    const view = WB.view;
    const cfg = view.config || WB_DEFAULT_CFG;
    const rewards = cfg.rewards || WB_DEFAULT_CFG.rewards;
    const me = view.me || {};
    const claimedSet = new Set(me.claimed_milestones || []);
    const claimable = wbClaimableMilestones(view);
    const board = view.leaderboard || [];
    const myRank = me.rank || 0;

    let rightBody = "";
    if (WB.modalTab === "ranks") {
      rightBody = (rewards.dailyRankTiers || []).map(tier => {
        const isCurrent = myRank > 0 && myRank >= tier.from && myRank <= tier.to;
        return `
          <div class="wb-tier-card ${isCurrent ? "is-current" : ""}">
            <div class="wb-tier-hdr">
              <span>${wbEsc(tier.label)}</span>
              <span>${isCurrent ? "★ 当前预计档位" : (view.reward_bonus_pct > 0 ? `含灾厄 +${view.reward_bonus_pct}%` : "23:05 邮件发放")}</span>
            </div>
            <div class="wb-reward-chips">${wbRewardTokens(tier.items, view.level || 1, true)}</div>
          </div>`;
      }).join("");
    } else if (WB.modalTab === "milestones") {
      rightBody = `
        <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 10px;border-radius:10px;background:rgba(217,168,78,0.14);border:1px solid rgba(240,200,118,0.34);">
          <span style="font-size:12px;">今日累计伤害：<b style="color:#ffe59e;">${wbFmtNum(me.total_damage || 0)}</b></span>
          <button type="button" class="wb-mini-btn" onclick="claimWorldBossMilestone(0)" ${claimable.length ? "" : "disabled"} style="background:linear-gradient(180deg,#ffe496,#cf8420);color:#2a1502;border-color:#fff;">一键领取全部 (${claimable.length})</button>
        </div>
        ${(rewards.dailyDamageMilestones || []).map(ms => {
          const reached = (me.total_damage || 0) >= ms.damage;
          const claimed = claimedSet.has(ms.tier);
          const btn = claimed
            ? `<span class="wb-pill" style="opacity:0.65;">已领取</span>`
            : reached
              ? `<button type="button" class="wb-mini-btn" onclick="claimWorldBossMilestone(${ms.tier})" style="background:#ffe08a;color:#2b1502;border-color:#fff;">领取</button>`
              : `<span class="wb-pill" style="opacity:0.6;">未达成</span>`;
          return `
            <div class="wb-tier-card ${reached && !claimed ? "is-current" : ""}">
              <div class="wb-tier-hdr">
                <span>第 ${ms.tier} 档 · 累计 ${wbFmtCompact(ms.damage)} 伤害</span>
                ${btn}
              </div>
              <div class="wb-reward-chips">${wbRewardTokens(ms.items, 1, false)}</div>
            </div>`;
        }).join("")}`;
    } else {
      const renderSlayerCard = (title, slayer) => {
        if (!slayer) return `<div class="wb-tier-card"><div class="wb-tier-hdr"><span>${title}</span><span>虚位以待</span></div><div style="font-size:12px;color:#b8c7e0;">尚未诞生弑皇绝杀者</div></div>`;
        const imgs = (slayer.squad || []).slice(0, 6).map(id => `<img src="${wbEsc(wbGirlImg(id))}" alt="">`).join("");
        return `
          <div class="wb-tier-card is-current">
            <div class="wb-tier-hdr">
              <span>👑 ${title} · ${wbEsc(slayer.name)}</span>
              <span>灾厄 Lv.${slayer.level || 1} · ${wbFmtCompact(slayer.damage)}</span>
            </div>
            <div class="wb-mini-squad">${imgs}</div>
          </div>`;
      };
      rightBody = `
        ${renderSlayerCard("今日弑皇碑", view.slayer)}
        ${renderSlayerCard("昨日弑皇碑", view.yesterday_slayer)}
        <div class="wb-tier-card">
          <div class="wb-tier-hdr"><span>全服击杀 · 普天同庆奖</span>${me.can_claim_celebration ? `<button type="button" class="wb-mini-btn" onclick="claimWorldBossCelebration()" style="background:#ffe08a;color:#2b1502;">立即领取</button>` : `<span class="wb-pill">${view.current_hp <= 0 ? (me.celebration_claimed ? "已领取" : "可领取") : "击杀后解锁"}</span>`}</div>
          <div class="wb-reward-chips">${wbRewardTokens(rewards.serverKillCelebrationBonus?.items, view.level || 1, true)}</div>
        </div>
        <div class="wb-tier-card">
          <div class="wb-tier-hdr"><span>破晓协击补偿（绝杀前 60 秒内交卷）</span><span>自动邮件发放</span></div>
          <div class="wb-reward-chips">${wbRewardTokens(rewards.dawnAssistBonus?.items, 1, false)}</div>
        </div>
        <div class="wb-tier-card" style="font-size:12px;line-height:1.65;color:#dbe4f4;">
          <div class="wb-tier-hdr"><span>讨伐时间与规则</span><span>北京时间</span></div>
          <div>• 每日 <b>08:00–23:00</b> 开放全服共斗；每人每日 <b>3 次</b>免费挑战，不可额外购买次数，确保公平竞技。</div>
          <div>• <b>残血溢出保护</b>：即便首领仅剩残血，本局打出的完整伤害依然 100% 计入个人伤害榜与里程碑。</div>
          <div>• <b>提前击杀残影演武</b>：首领被绝杀后，未用完次数的舰长仍可挑战残影打满 3 次冲榜。</div>
          <div>• 每日 <b>23:05</b> 自动锁定最终榜单并通过邮箱发放排名奖励；6 小时内速通次日灾厄阶位 +1（最高 Lv.10，奖励最高 +45%）。</div>
        </div>`;
    }

    const keepsakeChips = (rewards.killingBlowBonus?.firstKillKeepsakes || []).map(id => typeof itemToken === "function" ? itemToken(id, 1) : `<span class="wb-pill">${wbEsc(id)}</span>`).join("");

    if (typeof showModal !== "function") return;
    showModal(`<div class="wb-grand-modal" data-wb-grand-modal>
      <header>✧　葬星讨伐 · 战功榜与赏格　✧</header>
      <nav>${[['ranks','伤害排行'],['milestones','奖励一览'],['monument','弑皇碑']].map(([id,title])=>`<button aria-pressed="${tab===id}" onclick="openWorldBossRankingModal('${id}')">${title}</button>`).join('')}</nav>
      <div class="wb-table-box wb-frame">
        <div class="wb-table-hdr"><span>排名</span><span>单场最高阵容</span><span>累计伤害</span></div>
        <div class="wb-table-scroll">${board.map(row=>wbRank(row,true)).join('') || '今日暂无战绩'}</div>
        <div class="wb-rank-me-foot">✧ 我的排名 <b>${myRank || '未上榜'}</b> 累计伤害 ${wbFmtNum(me.total_damage)}</div>
      </div>
      <section class="wb-slayer-hero wb-frame"><strong>♛　弑皇绝杀 · 击杀者专属额外大奖</strong>
        <div class="wb-reward-chips">${wbRewardTokens(rewards.killingBlowBonus?.items)}${keepsakeChips}</div></section>
      <section class="wb-tiers wb-frame"><strong>✧　${tab==='ranks'?'排名奖励一览':tab==='milestones'?'累计伤害里程碑':'弑皇碑 · 全服共庆'}</strong><div>${rightBody}</div></section>
    </div>`);
    // The upper reward strip is clipped during the modal's opening transition.
    document.querySelectorAll('.wb-slayer-hero img[loading="lazy"]').forEach(img => { img.loading = 'eager'; });
  }

  function openWorldBossSquadModal() {
    WB.squadDraft = wbCurrentSquad().slice(0, 6);
    paintWorldBossSquadModal();
  }

  function paintWorldBossSquadModal() {
    const owned = (typeof SAVE !== "undefined" && SAVE && SAVE.girls) ? Object.keys(SAVE.girls).filter(id => SAVE.girls[id] && (SAVE.girls[id].star > 0 || SAVE.girls[id].level > 0) && wbGirl(id)) : [];
    owned.sort((a, b) => (typeof powerOf === "function" ? (powerOf(b) - powerOf(a)) : 0));
    const draftHtml = Array.from({ length: 6 }, (_, idx) => {
      const id = WB.squadDraft[idx];
      const girl = id ? wbGirl(id) : null;
      if (!girl) return `<div class="wb-squad-card" style="display:grid;place-items:center;opacity:0.45;">${idx < 3 ? "前" : "后"}${idx + 1}</div>`;
      return `<button type="button" class="wb-squad-card" onclick="toggleWorldBossDraft('${wbEsc(id)}')" title="点击移出"><img src="${wbEsc(wbGirlImg(id))}" alt=""><span class="wb-squad-rowtag">${idx < 3 ? "前" : "后"}</span><span class="wb-squad-lv">${wbEsc(girl.name)}</span></button>`;
    }).join("");
    const cardsHtml = owned.map(id => {
      const girl = wbGirl(id);
      const own = SAVE.girls[id];
      const idx = WB.squadDraft.indexOf(id);
      return `
        <button type="button" class="wb-pick-card ${idx >= 0 ? "is-picked" : ""}" onclick="toggleWorldBossDraft('${wbEsc(id)}')">
          <img src="${wbEsc(wbGirlImg(id))}" alt="${wbEsc(girl.name)}">
          <strong>${wbEsc(girl.name)}</strong>
          <small>Lv.${own.level || 1} · ${idx >= 0 ? (idx < 3 ? `前排${idx + 1}` : `后排${idx - 2}`) : (girl.rarity || "")}</small>
        </button>`;
    }).join("");
    if (typeof showModal !== "function") return;
    showModal(`
      <div class="wb-squad-modal" data-wb-squad-modal>
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <h3 style="margin:0;color:#ffe6a0;">世界首领专属讨伐队（前 3 后 3）</h3>
          <button type="button" class="wb-grand-close" onclick="closeModal()">×</button>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <button type="button" class="wb-mini-btn" onclick="applyWorldBossHomeSquad()">主页编队</button>
          ${draftHtml}
          <div style="margin-left:auto;font-size:12px;color:#ffe39e;">已选 ${WB.squadDraft.length}/6 · 战力 ${wbFmtNum(wbSquadPower(WB.squadDraft))}</div>
        </div>
        <div class="wb-picker-grid">${cardsHtml || "<div style='padding:20px;'>暂无已拥有少女</div>"}</div>
        <div style="display:flex;justify-content:flex-end;gap:8px;">
          <button type="button" class="wb-mini-btn" onclick="closeModal()">取消</button>
          <button type="button" class="wb-mini-btn" onclick="saveWorldBossSquad()" style="background:linear-gradient(180deg,#ffe496,#cf8420);color:#2a1502;border-color:#fff;" ${WB.squadDraft.length ? "" : "disabled"}>保存专属编队</button>
        </div>
      </div>
    `);
  }

  window.applyWorldBossHomeSquad = () => {
    const modal = document.querySelector("[data-wb-squad-modal]");
    if (!WB.busy) chooseHomeSquad(ids => {
      if (WB.busy || !modal?.isConnected) return;
      WB.squadDraft = ids;
      paintWorldBossSquadModal();
    });
  };
  function toggleWorldBossDraft(id) {
    const idx = WB.squadDraft.indexOf(id);
    if (idx >= 0) {
      WB.squadDraft.splice(idx, 1);
    } else {
      if (WB.squadDraft.length >= 6) {
        if (typeof toast === "function") toast("讨伐队最多上阵 6 名少女");
        return;
      }
      WB.squadDraft.push(id);
    }
    paintWorldBossSquadModal();
  }

  async function saveWorldBossSquad() {
    if (!WB.squadDraft.length || WB.busy) return;
    const result = await runWorldBossAction({ action:'world_boss_squad', squad:WB.squadDraft.slice(0,6) });
    if (!result?.world_boss?.view) return;
    closeModal();
    renderWorldBoss();
    toast('世界首领专属编队已保存');
  }

  async function runWorldBossAction(payload) {
    if (WB.busy) return null;
    if (typeof requireGame === "function" && !requireGame()) return null;
    if (payload.action === "world_boss_challenge" || payload.action === "world_boss_quick_chase") {
      const view = WB.view, me = view?.me;
      if (!view?.is_open_window || Store.serverNow() >= view.close_at || !me || me.attempts >= me.max_attempts ||
          !wbCurrentSquad().length || (payload.action === "world_boss_quick_chase" && !me.can_quick_chase)) {
        if (typeof toast === "function") toast("当前无法挑战，请查看开放时间、出战阵容和剩余次数");
        return null;
      }
    }
    WB.busy = true;
    try {
      const {action, ...fields} = payload;
      const epoch = Store.sessionEpoch;
      WB.loading = false;
      WB.etag = '';
      const res = await Store.mutate(action, fields);
      if (epoch !== Store.sessionEpoch || !res || res.revision < Store.revision) return null;
      if (res?.world_boss?.view) WB.view = res.world_boss.view;
      if (typeof renderTopbar === "function") renderTopbar();
      wbSyncBadges();
      return res;
    } catch (err) {
      if (typeof toast === "function") toast(err?.message || "操作失败，请稍后重试");
      return null;
    } finally {
      WB.busy = false;
    }
  }

  async function startWorldBossChallenge() {
    const prevBest = Number(WB.view?.me?.best_damage || 0);
    const res = await runWorldBossAction({ action: "world_boss_challenge" });
    if (!res?.world_boss) return;
    if (res.world_boss.replay) {
      launchWorldBossBattle(res.world_boss.replay, { ...res.world_boss, prevBest });
    } else {
      renderWorldBoss();
    }
  }

  async function startWorldBossPractice() {
    const prevBest = Number(WB.view?.me?.best_damage || 0);
    const res = await runWorldBossAction({ action: "world_boss_practice" });
    if (!res?.world_boss?.replay) return;
    launchWorldBossBattle(res.world_boss.replay, { ...res.world_boss, practice: true, prevBest });
  }

  async function startWorldBossQuickChase() {
    const res = await runWorldBossAction({ action: "world_boss_quick_chase" });
    if (!res?.world_boss) return;
    renderWorldBoss();
    const wb = res.world_boss;
    if (typeof showModal === "function") {
      showModal(`
        <div class="wb-squad-modal" style="max-width:480px;text-align:center;">
          <h3 style="margin:0;color:#ffe6a0;">${wb.killing_blow ? "👑 弑皇绝杀！一键追击完成" : "一键追击结算完成"}</h3>
          <div class="wb-settle-total">${wbFmtNum(wb.damage || 0)}</div>
          <div style="font-size:12px;color:#c9d8f2;margin-bottom:8px;">已按今日最高单场伤害 92% 计入全服伤害与个人榜</div>
          <div class="wb-reward-chips" style="justify-content:center;">${wbRewardTokens(wb.rewards, 1, false)}</div>
          <div style="margin-top:12px;"><button type="button" class="wb-mini-btn" onclick="closeModal()" style="background:#ffe28a;color:#2a1502;">收下奖励</button></div>
        </div>
      `);
    }
  }

  async function claimWorldBossMilestone(tier) {
    const res = await runWorldBossAction({ action: "world_boss_milestone", count: Number(tier || 0) });
    if (!res?.world_boss) return;
    if (typeof toast === "function") toast("已领取伤害里程碑宝箱！");
    renderWorldBoss();
    if (document.querySelector("[data-wb-grand-modal]")) openWorldBossRankingModal("milestones");
  }

  async function claimWorldBossCelebration() {
    const res = await runWorldBossAction({ action: "world_boss_celebration" });
    if (!res?.world_boss) return;
    if (typeof toast === "function") toast("已领取全服击杀普天同庆奖！");
    renderWorldBoss();
    if (document.querySelector("[data-wb-grand-modal]")) openWorldBossRankingModal("monument");
  }

  /* ============================================================
     05 BESPOKE WORLD BOSS BATTLE PANEL (BETA EXCLUSIVE)
     ============================================================ */
  function ensureBattleOverlay() {
    let el = document.getElementById("wb-battle-overlay");
    if (!el) {
      el = document.createElement("div");
      el.id = "wb-battle-overlay";
      el.className = "hidden";
      el.setAttribute("role", "dialog");
      el.setAttribute("aria-modal", "true");
      el.setAttribute("aria-label", "世界首领专属战场");
      document.body.appendChild(el);
    }
    return el;
  }

  function launchWorldBossBattle(replay, meta = {}) {
    const overlay = ensureBattleOverlay();
    if (WB.battle && WB.battle.vfx) WB.battle.vfx.stop();
    if (WB.battle && WB.battle.timer) clearTimeout(WB.battle.timer);

    const boss = replay.boss || {};
    const wings = replay.wings || [
      { id: "left_wing_eclipse_ring", name: "左翼 · 蚀日星环", max_hp: 100000, hp: 100000 },
      { id: "right_wing_abyss_bellbone", name: "右翼 · 归墟钟骨", max_hp: 100000, hp: 100000 },
    ];
    const allies = (replay.allies || []).map(a => ({ ...a, hp: a.max_hp, rage: a.rage ?? 50, erosion: 0, gazed: false }));
    const openingOrder = replay.order?.length ? replay.order : [...allies.map(a => a.uid), "boss"];
    const orderIcons = openingOrder.map(uid => {
      if (uid === "boss") return `<img src="${wbArt("emperor")}" data-actor="boss" alt="烬穹">`;
      const ally = allies.find(a => a.uid === uid);
      return ally ? `<img data-actor="${wbEsc(uid)}" alt="${wbEsc(ally.name)}" src="${wbEsc(wbGirlImg(ally.girl_id))}">` : "";
    }).join("");
    const startPct = boss.server_max_hp > 0 ? Math.max(0, Math.min(100, (boss.server_start_hp / boss.server_max_hp) * 100)) : 100;
    const initLayers = boss.server_start_hp <= 0 ? 0 : Math.max(1, Math.ceil(startPct));

    overlay.innerHTML = `
      <div class="wb-arena-scene" id="wb-arena-scene">
        <header class="wb-b-top">
          <div class="wb-round"><button id="wb-ctrl-pause" onclick="toggleWorldBossBattlePause()" aria-label="暂停">Ⅱ</button>第 <span id="wb-b-round-txt">1</span> / ${replay.max_rounds || 20} 回合</div>
          <div class="wb-order">${orderIcons}</div>
          <div class="wb-b-bossbar"><img src="${wbArt('emperor')}" alt="">
            <div>${wbEsc(boss.name)} <span id="wb-b-layers">×${initLayers}</span></div>
            <div class="wb-hp-track"><i id="wb-b-hp-fill" style="width:${startPct}%"></i></div>
            <div id="wb-b-tough-track"><i id="wb-b-tough-fill"></i><b>星骸韧性　<span id="wb-b-tough-txt">${boss.max_toughness} / ${boss.max_toughness}</span></b></div>
            <div id="wb-b-buffs"></div>
          </div>
          <div class="wb-b-dmgbox">${replay.practice?'战术模拟':replay.phantom?'残影演武':'本局伤害'}<b id="wb-b-record-tag" hidden> 新纪录</b><strong id="wb-b-dmg-val">0</strong>
            <span id="wb-b-overload-ring">♨ 过载 <b id="wb-b-overload-txt">0/${boss.overload_cap || 12}</b></span></div>
        </header>
        <div class="wb-b-field">
        <canvas class="wb-vfx-canvas is-back" id="wb-vfx-back"></canvas>
        <canvas class="wb-vfx-canvas is-front" id="wb-vfx-front"></canvas>
        <div class="wb-dmg-layer" id="wb-dmg-layer"></div>
        <div class="wb-b-banner" id="wb-b-banner"></div>

        <div id="wb-b-allies">${allies.map((ally,index)=>{
          const girl = wbGirl(ally.girl_id);
          const src = girl?.battleImg || girl?.cut || (girl?.img || ally.img || '').replace('portrait.webp','portrait-cut.webp');
          const slot = index;
          return `<div class="wb-b-ally ${slot<3?'is-front':'is-back'}" style="--seat:${slot%3};--aura:${['#7ceaff','#df96ff','#ffbd61','#ff636a','#7fd4ff','#ffdd83'][slot]}" data-wb-ally="${wbEsc(ally.uid)}" title="${wbEsc(ally.name)} · Lv.${ally.level}">
              <img class="wb-b-ally-avatar" src="${wbEsc(src)}" alt="${wbEsc(ally.name)}">
              <div class="wb-b-ally-info"><div class="wb-mini-bar hp"><i data-wb-hp></i></div><div class="wb-mini-bar rage"><i data-wb-rage style="width:${Math.max(0,Math.min(100,ally.rage))}%"></i></div></div></div>`;
        }).join('')}</div>
        <div id="wb-b-boss-img"></div>
        ${['left','right'].map((side,i)=>`<div class="wb-b-wing is-${side}" id="wb-b-wing-${side}" data-wb-wing="${wbEsc(wings[i].id)}">
          ${i?'归墟钟骨':'蚀日星环'}<div class="wb-mini-bar"><i id="wb-b-w${side}-fill"></i></div><small id="wb-b-w${side}-txt"></small>
          <img src="${i?WB_ASSETS.wingRight:WB_ASSETS.wingLeft}" alt=""></div>`).join('')}
        </div>
        <footer class="wb-b-bottom">
          <span id="wb-b-ticker"></span>
          <button id="wb-ctrl-mute" onclick="toggleWorldBossBattleMute()">音效开</button>
          <button id="wb-ctrl-speed" onclick="cycleWorldBossBattleSpeed()" aria-label="倍速">×2</button>
          <button id="wb-ctrl-auto" onclick="toggleWorldBossBattlePause()" aria-label="自动播放" aria-pressed="true">▷</button>
          <button id="wb-ctrl-skip" onclick="skipWorldBossBattle()" aria-label="跳过">▷▏</button>
        </footer>
      </div>
    `;
    overlay.classList.remove("hidden");
    document.getElementById("app").inert = true;
    document.getElementById("wb-ctrl-pause").focus();

    const scene = document.getElementById("wb-arena-scene");
    const vfx = (window.WorldBossVFX && typeof window.WorldBossVFX.create === "function")
      ? window.WorldBossVFX.create(scene.querySelector(".wb-b-field"), document.getElementById("wb-vfx-back"), document.getElementById("wb-vfx-front"))
      : null;
    if (vfx) vfx.start();

    WB.battle = {
      replay,
      meta,
      vfx,
      allies: Object.fromEntries(allies.map(a => [a.uid, a])),
      wings,
      idx: 0,
      speed: 2,
      paused: false,
      finished: false,
      timer: 0,
      bannerTimer: 0,
      prevBest: Number(meta.prevBest || 0),
      recordShown: false,
    };
    wbStepBattle();
  }

  function wbShowBanner(text, cls = "") {
    const banner = document.getElementById("wb-b-banner");
    if (!banner || !WB.battle) return;
    banner.textContent = text;
    banner.className = "wb-b-banner is-show " + cls;
    if (WB.battle.bannerTimer) clearTimeout(WB.battle.bannerTimer);
    WB.battle.bannerTimer = setTimeout(() => {
      banner.classList.remove("is-show");
    }, Math.round(920 / WB.battle.speed));
  }

  function wbSpawnFloatDmg(targetEl, text, cls = "is-norm", fallbackX = 72, fallbackY = 42) {
    const layer = document.getElementById("wb-dmg-layer");
    const scene = document.getElementById("wb-arena-scene");
    if (!layer || !scene) return;
    let leftPct = fallbackX + (Math.random() - 0.5) * 8;
    let topPct = fallbackY + (Math.random() - 0.5) * 10;
    if (targetEl) {
      const sr = scene.getBoundingClientRect();
      const rect = targetEl.getBoundingClientRect();
      if (sr.width && rect.width) {
        leftPct = ((rect.left - sr.left + rect.width * 0.5) / sr.width) * 100 + (Math.random() - 0.5) * 5;
        topPct = ((rect.top - sr.top + rect.height * 0.35) / sr.height) * 100 + (Math.random() - 0.5) * 5;
      }
    }
    const node = document.createElement("div");
    node.className = "wb-float-dmg " + cls;
    node.style.left = leftPct.toFixed(1) + "%";
    node.style.top = topPct.toFixed(1) + "%";
    node.textContent = text;
    layer.appendChild(node);
    setTimeout(() => node.remove(), 980);
  }

  function wbUpdateBattleHud(ev) {
    const battle = WB.battle;
    if (!battle) return;
    const boss = battle.replay.boss || {};
    const actor = ev.type.startsWith('boss_') ? 'boss' : ev.actor;
    if (actor) document.querySelectorAll('[data-actor]').forEach(node => node.classList.toggle('current', node.dataset.actor === actor));
    for (const [uid,hp] of Object.entries(ev.team_hp || {})) {
      const unit = battle.allies[uid];
      const el = document.querySelector('[data-wb-ally="' + uid + '"]');
      if (!unit || !el) continue;
      el.classList.toggle('is-ko', hp <= 0);
      el.querySelector('[data-wb-hp]').style.width = Math.max(0,hp / unit.max_hp * 100) + '%';
    }
    const dmgVal = document.getElementById("wb-b-dmg-val");
    if (dmgVal) dmgVal.textContent = wbFmtNum(ev.total_damage || 0);
    if (!battle.recordShown && !battle.replay.practice && (ev.total_damage || 0) > battle.prevBest && battle.prevBest > 0) {
      battle.recordShown = true;
      const rec = document.getElementById("wb-b-record-tag");
      if (rec) rec.hidden = false;
    }

    const rNum = document.getElementById("wb-b-round-num");
    const rTxt = document.getElementById("wb-b-round-txt");
    if (ev.round) {
      if (rNum) rNum.textContent = String(ev.round);
      if (rTxt) rTxt.textContent = String(ev.round);
    }
    if (boss.server_max_hp > 0 && !battle.replay.practice && !battle.replay.phantom) {
      const cur = Math.max(0, (boss.server_start_hp || 0) - (ev.total_damage || 0));
      const pct = Math.max(0, Math.min(100, (cur / boss.server_max_hp) * 100));
      const fill = document.getElementById("wb-b-hp-fill");
      const pctEl = document.getElementById("wb-b-hp-pct");
      const layEl = document.getElementById("wb-b-layers");
      if (fill) fill.style.width = pct.toFixed(2) + "%";
      if (pctEl) pctEl.textContent = pct.toFixed(2) + "%";
      if (layEl) layEl.textContent = "×" + (cur <= 0 ? 0 : Math.max(1, Math.ceil(pct)));
    }

    const tMax = Math.max(1, ev.boss_max_tough || boss.max_toughness || 24);
    const tCur = Math.max(0, ev.boss_toughness ?? (ev.boss_max_tough ? 0 : tMax));
    const tFill = document.getElementById("wb-b-tough-fill");
    const tTxt = document.getElementById("wb-b-tough-txt");
    const tTrack = document.getElementById("wb-b-tough-track");
    if (tFill) tFill.style.width = ((tCur / tMax) * 100).toFixed(1) + "%";
    if (tTxt) tTxt.textContent = ev.broken_rounds > 0 ? `BREAK! (${ev.broken_rounds}回合)` : `${tCur} / ${tMax}`;
    if (tTrack) tTrack.classList.toggle("is-broken", ev.broken_rounds > 0);

    const rFill = document.getElementById("wb-b-rage-fill");
    const rVal = document.getElementById("wb-b-rage-txt");
    if (rFill) rFill.style.width = Math.min(100, ev.boss_rage || 0) + "%";
    if (rVal) rVal.textContent = `${Math.min(100, ev.boss_rage || 0)}%`;

    const ovCap = boss.overload_cap || 12;
    const ovCur = Math.min(ovCap, ev.overload || 0);
    const ovRing = document.getElementById("wb-b-overload-ring");
    const ovTxt = document.getElementById("wb-b-overload-txt");
    if (ovRing) ovRing.style.setProperty("--ov-pct", String(Math.round((ovCur / ovCap) * 100)));
    if (ovTxt) ovTxt.textContent = `${ovCur}/${ovCap}`;

    // Wings
    const w0 = battle.wings[0], w1 = battle.wings[1];
    if (w0) {
      const hp0 = Math.max(0, ev.left_wing_hp ?? (ev.boss_max_tough ? 0 : w0.hp));
      const el0 = document.getElementById("wb-b-wing-left");
      const f0 = document.getElementById("wb-b-wleft-fill");
      const t0 = document.getElementById("wb-b-wleft-txt");
      if (el0) el0.classList.toggle("is-broken", hp0 <= 0);
      if (f0) f0.style.width = Math.max(0, Math.min(100, (hp0 / Math.max(1, w0.max_hp)) * 100)).toFixed(1) + "%";
      if (t0) t0.textContent = hp0 <= 0 ? "已击破 · 重组中" : "存活 · 减伤25%";
    }
    if (w1) {
      const hp1 = Math.max(0, ev.right_wing_hp ?? (ev.boss_max_tough ? 0 : w1.hp));
      const el1 = document.getElementById("wb-b-wing-right");
      const f1 = document.getElementById("wb-b-wright-fill");
      const t1 = document.getElementById("wb-b-wright-txt");
      if (el1) el1.classList.toggle("is-broken", hp1 <= 0);
      if (f1) f1.style.width = Math.max(0, Math.min(100, (hp1 / Math.max(1, w1.max_hp)) * 100)).toFixed(1) + "%";
      if (t1) t1.textContent = hp1 <= 0 ? "已击破 · 降防35%" : "存活 · 加速+星蚀";
    }

    const buffs = [];
    if (ev.broken_rounds > 0) buffs.push(`<span class="wb-pill" style="border-color:#72f5ff;color:#9cf8ff;">BREAK 易伤 (${ev.broken_rounds}T)</span>`);
    if (ev.left_wing_hp > 0) buffs.push(`<span class="wb-pill">蚀日减伤 -25%</span>`);
    if (ev.right_wing_hp > 0) buffs.push(`<span class="wb-pill">钟骨加速 +20</span>`);
    if (ev.enraged) buffs.push(`<span class="wb-pill is-crimson">猩红狂暴</span>`);
    const buffBox = document.getElementById("wb-b-buffs");
    if (buffBox) buffBox.innerHTML = buffs.join("");

    const bossImg = document.getElementById("wb-b-boss-img");
    if (bossImg) bossImg.classList.toggle("is-broken", ev.broken_rounds > 0);
  }

  function wbStepBattle() {
    const battle = WB.battle;
    if (!battle || battle.finished || battle.paused) return;
    const events = battle.replay.events || [];
    if (battle.idx >= events.length) {
      wbFinishBattle();
      return;
    }
    const ev = events[battle.idx++];
    wbUpdateBattleHud(ev);

    const ticker = document.getElementById("wb-b-ticker");
    const bossImg = document.getElementById("wb-b-boss-img");
    const scene = document.getElementById("wb-arena-scene");
    const vfx = battle.vfx;
    const allyEl = uid => document.querySelector(`[data-wb-ally="${uid}"]`);
    let delayMs = 380;

    switch (ev.type) {
      case "round_start":
        if (ticker) ticker.textContent = `第 ${ev.round} 回合 · ${ev.note || ""}`;
        delayMs = 260;
        break;
      case "boss_enrage": {
        if (scene) scene.classList.add("is-enraged");
        
        const tag = document.getElementById("wb-b-enrage-tag");
        if (tag) tag.hidden = false;
        wbShowBanner("猩红日蚀 · 烬穹狂暴降临！", "is-danger");
        if (vfx) vfx.playEnrage(bossImg);
        if (ticker) ticker.textContent = ev.note || "烬穹进入猩红狂暴！";
        delayMs = 880;
        break;
      }
      case "ally_attack": {
        const src = allyEl(ev.actor);
        const targetEl = ev.target === "left_wing_eclipse_ring"
          ? document.getElementById("wb-b-wing-left")
          : ev.target === "right_wing_abyss_bellbone"
            ? document.getElementById("wb-b-wing-right")
            : bossImg;
        if (src) {
          src.classList.add(ev.ult ? "is-ulting" : "is-acting");
          const rageBar = src.querySelector("[data-wb-rage]");
          if (rageBar) rageBar.style.width = Math.min(100, ev.ally_rage || 0) + "%";
          setTimeout(() => src.classList.remove("is-acting", "is-ulting"), 280);
        }
        if (bossImg) {
          bossImg.classList.add("is-hit");
          setTimeout(() => bossImg.classList.remove("is-hit"), 180);
        }
        if (vfx) vfx.playAllyStrike(src, targetEl || bossImg, { elem: ev.elem, ult: ev.ult, crit: ev.crit, hits: ev.hits });
        const cls = ev.ult ? "is-ult" : ev.crit ? "is-crit" : "is-norm";
        const label = (ev.crit ? "CRIT " : "") + wbFmtNum(ev.damage || 0);
        wbSpawnFloatDmg(targetEl || bossImg, label, cls, 72, 42);
        if (ev.ult) wbShowBanner(`${ev.actor_name || ""} · ${ev.skill || "奥义释放"}！`);
        if (ticker) ticker.textContent = `${ev.actor_name || battle.allies[ev.actor]?.name || "伙伴"} 施放「${ev.skill || "攻击"}」造成 ${wbFmtNum(ev.damage)} 伤害${ev.crit ? "（暴击！）" : ""}`;
        delayMs = ev.ult ? 660 : 340;
        break;
      }
      case "ally_support": {
        const src = allyEl(ev.actor);
        if (src) {
          src.classList.add("is-ulting");
          setTimeout(() => src.classList.remove("is-ulting"), 320);
        }
        const target = ev.targets?.length === 1 ? allyEl(ev.targets[0]) : src;
        wbSpawnFloatDmg(target, ev.heal ? `+${wbFmtNum(ev.heal)}` : `护盾 +${wbFmtNum(ev.shield)}`, "is-heal", 25, 45);
        if (ticker) ticker.textContent = ev.note || `${ev.actor_name} 支援全队`;
        delayMs = 360;
        break;
      }
      case "wing_break": {
        const wEl = ev.target === "left_wing_eclipse_ring" ? document.getElementById("wb-b-wing-left") : document.getElementById("wb-b-wing-right");
        if (vfx) vfx.playWingBreak(wEl);
        wbShowBanner(`部位击破 · ${ev.target === "left_wing_eclipse_ring" ? "蚀日星环粉碎！" : "归墟钟骨粉碎！"}`, "is-break");
        if (ticker) ticker.textContent = ev.note || "双翼击破！";
        delayMs = 760;
        break;
      }
      case "boss_break":
        if (vfx) vfx.playToughnessBreak(bossImg);
        wbShowBanner("BREAK!! 星骨韧性击破 · 全队爆发！", "is-break");
        document.querySelectorAll(".wb-b-ally.is-gazed").forEach(el => el.classList.remove("is-gazed"));
        if (ticker) ticker.textContent = ev.note || "星骨韧性击破！";
        delayMs = 860;
        break;
      case "black_sun_gaze": {
        const gEl = allyEl(ev.gaze_target);
        document.querySelectorAll(".wb-b-ally.is-gazed").forEach(el => el.classList.remove("is-gazed"));
        if (gEl) gEl.classList.add("is-gazed");
        if (vfx) vfx.playGaze(bossImg, gEl, false);
        wbShowBanner(`黑日凝视锁定 · ${ev.actor_name || ""}`, "is-danger");
        if (ticker) ticker.textContent = ev.note || "黑日凝视降临！";
        delayMs = 640;
        break;
      }
      case "gaze_execute": {
        const gEl = allyEl(ev.target);
        if (gEl) {
          gEl.classList.remove("is-gazed");
          gEl.classList.add("is-hit");
          const hpBar = gEl.querySelector("[data-wb-hp]");
          if (hpBar && ev.ally_max_hp > 0) hpBar.style.width = Math.max(0, (ev.ally_hp / ev.ally_max_hp) * 100) + "%";
          if (ev.ally_hp <= 0) gEl.classList.add("is-ko");
          setTimeout(() => gEl.classList.remove("is-hit"), 340);
        }
        if (vfx) vfx.playGaze(bossImg, gEl, true);
        wbShowBanner("日蚀处决！", "is-danger");
        wbSpawnFloatDmg(gEl, `-${wbFmtNum(ev.damage || 0)}`, "is-ally", 25, 45);
        if (ticker) ticker.textContent = ev.note || "日蚀处决命中！";
        delayMs = 760;
        break;
      }
      case "overload_backlash":
        if (vfx) vfx.playOverload(bossImg, true);
        wbShowBanner("熵逆反噬 · 真伤破韧！", "is-break");
        wbSpawnFloatDmg(bossImg, `反噬 ${wbFmtNum(ev.damage || 0)}`, "is-ult", 70, 38);
        if (ticker) ticker.textContent = ev.note || "触发熵逆反噬！";
        delayMs = 700;
        break;
      case "overload_counter":
        if (vfx) vfx.playOverload(bossImg, false);
        wbShowBanner("噬星过载 · 黑日反震！", "is-danger");
        if (ticker) ticker.textContent = ev.note || "黑日反震！";
        delayMs = 640;
        break;
      case "boss_attack":
      case "boss_ult": {
        const tEls = (ev.targets || []).map(uid => allyEl(uid)).filter(Boolean);
        if (bossImg) {
          bossImg.classList.add("is-ult");
          setTimeout(() => bossImg.classList.remove("is-ult"), 320);
        }
        for (const el of tEls) {
          el.classList.add("is-hit");
          setTimeout(() => el.classList.remove("is-hit"), 260);
        }
        if (vfx) vfx.playBossAttack(bossImg, tEls, { ult: ev.type === "boss_ult" });
        if (ev.type === "boss_ult") wbShowBanner(ev.skill || "第零次星落 · 万骸归寂", "is-danger");
        if (ticker) ticker.textContent = `烬穹施放「${ev.skill || "攻击"}」${ev.note ? " · " + ev.note : ""}`;
        delayMs = ev.type === "boss_ult" ? 820 : 420;
        break;
      }
      default:
        if (ticker && ev.note) ticker.textContent = ev.note;
        delayMs = 280;
    }

    battle.timer = setTimeout(wbStepBattle, Math.max(90, Math.round(delayMs / battle.speed)));
  }

  function cycleWorldBossBattleSpeed() {
    if (!WB.battle) return;
    WB.battle.speed = WB.battle.speed === 1 ? 2 : WB.battle.speed === 2 ? 3 : 1;
    const btn = document.getElementById("wb-ctrl-speed");
    if (btn) btn.textContent = `×${WB.battle.speed}`;
  }

  function toggleWorldBossBattlePause() {
    if (!WB.battle || WB.battle.finished) return;
    WB.battle.paused = !WB.battle.paused;
    const btn = document.getElementById("wb-ctrl-pause");
    clearTimeout(WB.battle.timer);
    btn.textContent = WB.battle.paused ? '▷' : 'Ⅱ';
    btn.setAttribute('aria-label', WB.battle.paused ? '继续' : '暂停');
    document.getElementById('wb-ctrl-auto').setAttribute('aria-pressed', String(!WB.battle.paused));
    if (!WB.battle.paused) wbStepBattle();
  }

  function toggleWorldBossBattleMute() {
    if (!WB.battle || !WB.battle.vfx) return;
    WB.battle.vfx.audio.muted = !WB.battle.vfx.audio.muted;
    const btn = document.getElementById("wb-ctrl-mute");
    if (btn) btn.textContent = WB.battle.vfx.audio.muted ? "音效关" : "音效开";
  }

  function skipWorldBossBattle() {
    if (!WB.battle) return;
    if (WB.battle.timer) clearTimeout(WB.battle.timer);
    const events = WB.battle.replay.events || [];
    if (events.length) wbUpdateBattleHud(events[events.length - 1]);
    wbFinishBattle();
  }

  function wbFinishBattle() {
    const battle = WB.battle;
    if (!battle || battle.finished) return;
    battle.finished = true;
    if (battle.timer) clearTimeout(battle.timer);
    if (battle.vfx && battle.meta?.killing_blow) battle.vfx.audio.play("kill");

    const replay = battle.replay;
    const meta = battle.meta || {};
    const stats = typeof battleStatsMarkup === "function" ? battleStatsMarkup(replay, false, ["讨伐小队"]) : "";
    const sorted = [...(replay.allies || [])].sort((a, b) => (b.damage || 0) - (a.damage || 0));
    const topDmg = Math.max(1, sorted[0]?.damage || 1);
    const dpsRows = sorted.map((ally, idx) => `
      <div class="wb-dps-row">
        <img src="${wbEsc(typeof unitAsset === "function" ? unitAsset(ally.img) : ally.img)}" alt="">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${idx === 0 ? "👑" : ""}${wbEsc(ally.name)}</span>
        <div class="wb-dps-bar"><i style="width:${Math.max(4, Math.round(((ally.damage || 0) / topDmg) * 100))}%"></i></div>
        <b style="text-align:right;color:#ffe296;">${wbFmtCompact(ally.damage || 0)}</b>
      </div>
    `).join("");

    const scene = document.getElementById("wb-arena-scene");
    if (!scene) return;
    const settle = document.createElement("div");
    settle.className = "wb-settle-mask";
    settle.innerHTML = `
      <div class="wb-settle-card" data-wb-settlement>
        <h3>${meta.killing_blow ? "👑 弑皇绝杀！最后一击达成！" : replay.practice ? "战术模拟演练完成" : replay.phantom ? "星骸残影讨伐完成" : "葬星讨伐战果结算"}</h3>
        ${meta.new_record ? `<div style="margin-top:6px;"><span class="wb-pill is-lv">★ 刷新今日单场最高纪录！</span></div>` : ""}
        <div class="wb-settle-total">${wbFmtNum(replay.total_damage || 0)}</div>
        <div class="wb-settle-stats">
          <div class="wb-settle-stat"><small>最高单击</small><b>${wbFmtCompact(replay.peak_hit || 0)}</b></div>
          <div class="wb-settle-stat"><small>韧性击破</small><b>${replay.break_count || 0} 次</b></div>
          <div class="wb-settle-stat"><small>双翼粉碎</small><b>${replay.wing_breaks || 0} 次</b></div>
          <div class="wb-settle-stat"><small>坚持回合</small><b>${replay.rounds_played || 0}/${replay.max_rounds || 20}</b></div>
        </div>
        ${stats || `<div class="wb-dps-list">${dpsRows}</div>`}
        ${meta.rewards ? `<div class="wb-reward-chips" style="justify-content:center;margin-bottom:14px;">${wbRewardTokens(meta.rewards, 1, false)}${(meta.keepsakes || []).map(k => typeof itemToken === "function" ? itemToken(k, 1) : "").join("")}</div>` : ""}
        ${replay.events?.length ? '<button type="button" class="wb-mini-btn" data-wb-replay>战斗回放</button>' : ""}
        <button type="button" class="wb-btn-battle" onclick="closeWorldBossBattle()" style="height:48px;min-width:190px;">
          <strong>返回讨伐大厅</strong>
        </button>
      </div>
    `;
    settle.querySelector("[data-wb-replay]")?.addEventListener("click", () => {
      if (WB.battle !== battle || !battle.finished) return;
      clearTimeout(battle.bannerTimer);
      launchWorldBossBattle(replay, meta);
    });
    scene.appendChild(settle);
    settle.querySelector("button").focus();
  }

  function closeWorldBossBattle() {
    if (WB.battle && WB.battle.vfx) WB.battle.vfx.stop();
    if (WB.battle && WB.battle.timer) clearTimeout(WB.battle.timer);
    clearTimeout(WB.battle?.bannerTimer);
    WB.battle = null;
    document.getElementById("app").inert = false;
    const overlay = document.getElementById("wb-battle-overlay");
    if (overlay) {
      overlay.classList.add("hidden");
      overlay.innerHTML = "";
    }
    renderWorldBoss();
  }

  function worldBossBannerCard() {
    const view = WB.view;
    const hpText = view ? `Lv.${view.level} · 剩余血量 ${Number(view.hp_percent ?? 100).toFixed(1)}%` : "全服共斗 · 每日 3 次免费挑战";
    return `
      <section class="wb-entry-banner" role="button" tabindex="0" onclick="nav('page-worldboss')" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();nav('page-worldboss');}" data-world-boss-entry>
        <div class="wb-entry-left">
          <img src="${WB_ASSETS.crest}" alt="">
          <div>
            <h3>葬星讨伐 · 万骸噬日皇 烬穹 <span class="wb-pill is-lv" style="margin-left:6px;">世界首领</span></h3>
            <p>${hpText} · 排名递减重奖 + 弑皇绝杀专属称号与名片框</p>
          </div>
        </div>
        <button type="button" class="wb-mini-btn" style="background:linear-gradient(180deg,#ffe496,#cf8420);color:#2a1502;border-color:#fff;padding:8px 14px;font-size:13px;">前往讨伐 ›</button>
      </section>`;
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      stopWorldBossUpdates();
      return;
    }
    if (document.body.dataset.page === "page-worldboss" && WB.view) {
      wbStartCountdown();
      if (Date.now() - WB.lastFetchedAt >= 30000) refreshWorldBoss(true);
    }
  });

  window.resetWorldBoss = () => {
    WB.view = null;
    WB.etag = "";
    WB.viewEpoch = null;
    WB.loading = false;
    WB.renderedDigest = "";
    WB.renderedStructure = "";
    WB.lastFetchedAt = 0;
    if (WB.battle) closeWorldBossBattle();
    stopWorldBossUpdates();
    wbSyncBadges();
  };
  window.stopWorldBossUpdates = stopWorldBossUpdates;
  window.renderWorldBoss = renderWorldBoss;
  window.refreshWorldBoss = refreshWorldBoss;
  window.openWorldBossWeakpoint = openWorldBossWeakpoint;
  window.openWorldBossRulesModal = openWorldBossRulesModal;
  window.openWorldBossRankingModal = openWorldBossRankingModal;
  window.openWorldBossSquadModal = openWorldBossSquadModal;
  window.toggleWorldBossDraft = toggleWorldBossDraft;
  window.saveWorldBossSquad = saveWorldBossSquad;
  window.startWorldBossChallenge = startWorldBossChallenge;
  window.startWorldBossPractice = startWorldBossPractice;
  window.startWorldBossQuickChase = startWorldBossQuickChase;
  window.claimWorldBossMilestone = claimWorldBossMilestone;
  window.claimWorldBossCelebration = claimWorldBossCelebration;
  window.launchWorldBossBattle = launchWorldBossBattle;
  window.cycleWorldBossBattleSpeed = cycleWorldBossBattleSpeed;
  window.toggleWorldBossBattlePause = toggleWorldBossBattlePause;
  window.toggleWorldBossBattleMute = toggleWorldBossBattleMute;
  window.skipWorldBossBattle = skipWorldBossBattle;
  window.closeWorldBossBattle = closeWorldBossBattle;
  window.worldBossBannerCard = worldBossBannerCard;
  window.WORLD_BOSS_STATE = WB;
})();
