const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = name => fs.readFileSync(path.join(root, name), "utf8");
const json = name => JSON.parse(read(name));
const plain = value => JSON.parse(JSON.stringify(value));
const catalog = json("backend/model/catalogs/gacha_catalog.json");
const context = vm.createContext({});
vm.runInContext(read("frontend/js/data/data.js") + ";globalThis.units = { CODEX_STORY_VERSION, GIRLS, CODEX_PREVIEWS, ENEMY_TPL, UNIT_ASSET_ALIASES, unitAsset };", context);

test("card-owned definitions agree with the client and server catalogs and own their artwork", () => {
  const groups = {}, aliases = {}, identities = new Set();
  for (const [group, filename] of Object.entries({ cards: "card.json", enemies: "enemy.json", bosses: "boss.json" })) {
    const directory = `content/${group}`;
    const { schemaVersion, ids } = json(`${directory}/index.json`);
    assert.equal(schemaVersion, 1);
    groups[group] = ids.map(id => {
      assert(!identities.has(id), `duplicate ID: ${id}`);
      identities.add(id);
      const unit = json(`${directory}/${id}/${filename}`);
      assert.equal(unit.id, id);
      for (const image of [unit.img, unit.battleImg, ...Object.values(unit.legacyImages || {})]) {
        assert(image.startsWith(`${directory}/${id}/assets/`), image);
        assert(fs.statSync(path.join(root, image)).isFile(), image);
      }
      for (const [old, image] of Object.entries(unit.legacyImages || {})) {
        assert.equal(aliases[old], undefined, `duplicate alias: ${old}`);
        aliases[old] = image;
      }
      delete unit.legacyImages;
      return unit;
    });
    assert.deepEqual(fs.readdirSync(path.join(root, directory), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort(), [...ids].sort());
  }
  const enemies = [...groups.enemies, ...groups.bosses];
  const playable = groups.cards.filter(card => card.availability !== "preview");
  const backendPlayable = playable.map(({ atlas, ...rest }) => rest);
  const previews = groups.cards.filter(card => card.availability === "preview");
  assert.deepEqual(catalog.GIRLS, backendPlayable);
  assert.deepEqual(plain(context.units.CODEX_PREVIEWS), previews);
  for (const card of previews) {
    assert.deepEqual(card.sources, []);
    assert.equal(card.development.status, "reference-only");
    assert(!catalog.GIRLS.some(hero => hero.id === card.id));
  }
  assert.deepEqual(catalog.ENEMY_TPL, enemies);
  const stories = JSON.parse(read("frontend/js/data/atlas-stories.json"));
  assert.equal(stories.version, context.units.CODEX_STORY_VERSION);
  assert.deepEqual(Object.keys(stories.cards), playable.map(c => c.id));
  const initial = plain(context.units.GIRLS);
  const browserPlayable = backendPlayable.map(({art, round5Overhaul, round6Overhaul, round7Overhaul, ...rest}) => rest);
  assert.deepEqual(initial.map(({ atlas, ...rest }) => rest), browserPlayable);
  for (const [i,card] of initial.entries()) {
    const atlas = playable[i].atlas;
    for (const key of ["id","number","title","basic","skills","roleLabel","highStars","storyLinks","address","faction","group","origin","counter","designNote","implementationNote"]) {
      assert.deepEqual(card.atlas[key],atlas[key],card.id+"."+key);
    }
    assert.deepEqual(card.atlas.abilities,(atlas.abilities || []).map(({name})=>({name})));
    for (const key of ["biography","appearance","event","abilities","stats","statNote"]) {
      assert.deepEqual(stories.cards[card.id][key],atlas[key],card.id+"."+key);
    }
    assert(!card.atlas.biography && !card.atlas.source && !card.atlas.combatRules);
  }
  assert.deepEqual(plain(context.units.ENEMY_TPL), enemies);
  assert.deepEqual(plain(context.units.UNIT_ASSET_ALIASES), aliases);
  assert(groups.enemies.every(enemy => enemy.boss === false));
  assert(groups.bosses.every(enemy => enemy.boss === true));
});

test("historical reports resolve old portraits and transparent art after relocation", () => {
  for (const [old, image] of Object.entries(context.units.UNIT_ASSET_ALIASES)) {
    assert.equal(context.units.unitAsset(old), image);
    assert.equal(context.units.unitAsset(image), image);
    if (!old.endsWith("-cut.webp")) {
      const battle = context.units.unitAsset(old).replace(/\.webp$/, "-cut.webp");
      assert(fs.existsSync(path.join(root, battle)), battle);
    }
  }
  assert.equal(context.units.unitAsset("assets/d01-volcano.webp"), "assets/d01-volcano.webp");
  assert.equal(context.units.unitAsset("assets/enemy-boss-cut.webp"), "content/bosses/abyss-lord/assets/legacy-cut.webp");
  for (const group of ["cards", "enemies", "bosses"]) assert(!fs.existsSync(path.join(root, group)), "unit directories belong under content/");
});
