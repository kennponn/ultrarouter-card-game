(function (root) {
  'use strict';

  // Keep combat keys stable; additional design skills use their card-package IDs.
  function list(card) {
    if (!card) return [];
    if (!card.imported && card.combatStatus === 'configured' && !card.job10 && !card.job09 && !card.job25 && !card.job24 && !card.job23 && !card.job12 && !card.job08 && !card.job07 && !card.job06 && !card.job05 && !card.job20 && card.statProfile!=='atlas-initial') {
      return ['normal', 'skill'].filter(key => card.skills?.[key]).map(key => ({
        ...card.skills[key], key, type: key === 'normal' ? '普攻' : '主动技'
      }));
    }
    const basic = card.atlas?.basic;
    const skills = [];
    if (basic) skills.push({...basic, key: 'normal', desc: basic.text || ''});
    const seen = new Set(basic?.id ? [basic.id] : []);
    for (const skill of card.atlas?.skills || []) {
      if (!skill?.id || seen.has(skill.id)) continue;
      seen.add(skill.id);
      const primary = skill.name === card.skills?.skill?.name && !skills.some(item => item.key === 'skill');
      skills.push({...skill, key: primary ? 'skill' : skill.id, desc: skill.text || ''});
    }
    return skills;
  }

  const api = Object.freeze({list});
  root.FrostFxSkills = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window === 'undefined' ? globalThis : window);
