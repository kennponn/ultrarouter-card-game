/* Shared local/CI selector. Combat simulations are never selected by this entry point. */
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const root = path.resolve(__dirname, '..');
const groups = {
  bag: ['bag-reference', 'choice-chests'],
  cultivation: ['formation-cultivation-reference', 'workshop-shell', 'feed-controls', 'artifact-controls', 'training', 'cultivation', 'refinement', 'artifact-rank-picker'],
  tower: ['tower'],
  guild: ['fleet', 'guild-growth', 'guildwar', 'guild-demo'],
  summon: ['summon-reference', 'gold-draw'],
  adventure: ['adventure-reference'],
  navigation: ['navigation', 'layout'],
  voyage: ['voyage', 'codex', 'voyage-shards'],
  selection: ['test-selection'],
};
// server-authority-check also embeds battle playback/settlement cases; keep it opt-in.
const excluded = /^(?:battle-|tower-(?:runtime|simulation)|counterplay|economy|server-authority)/;
const allTests = () => fs.readdirSync(path.join(root, 'tests')).filter(f => f.endsWith('-check.js') && f !== 'server-ui-check.js' && !excluded.test(f)).map(f => 'tests/' + f).sort();
function selectTests(changed, all = false) {
  if (all) return allTests();
  const selected = new Set();
  const add = group => groups[group].forEach(name => selected.add(`tests/${name}-check.js`));
  for (const file of changed) {
    if (file.startsWith('docs/')) continue;
    if (file.startsWith('tests/') && excluded.test(path.basename(file))) continue;
    if (/^tests\/[^/]+-check\.js$/.test(file) && !excluded.test(path.basename(file)) && !file.endsWith('/server-ui-check.js')) selected.add(file);
    if (/bag|choice-chests/.test(file)) add('bag');
    if (/cultivation|workshop|training|atelier|experience|artifact-controls/.test(file)) add('cultivation');
    if (/star[-_]growth/.test(file)) {add('cultivation');selected.add('tests/star-growth-check.js');}
    if (/tower/.test(file) && !file.startsWith('backend/')) add('tower');
    if (/guild|fleet/.test(file) && !file.startsWith('backend/')) add('guild');
    if (/summon|gold-draw/.test(file)) add('summon');
    if (/adventure/.test(file) && !file.startsWith('backend/')) add('adventure');
    if (/three-module/.test(file)) {add('bag');add('cultivation');add('tower');}
    if (/voyage|high_seas|gacha_rewards|collection\/codex\.js|features\/voyage\//.test(file)) add('voyage');
    if (file === 'frontend/js/shared/ui.js') {add('bag');add('cultivation');add('navigation');}
    if (/^(?:index\.html|frontend\/manifest\.json|frontend\/js\/core\/|frontend\/css\/(?:base|layout)\/)/.test(file)) add('navigation');
    if (/^(?:scripts\/test-ui\.cjs|package(?:-lock)?\.json|\.github\/workflows\/game-checks\.yml)$/.test(file)) add('selection');
    const name = path.basename(file, path.extname(file)).replace(/^gacha_/, '').replaceAll('_', '-');
    const direct = `tests/${name}-check.js`;
    if (file.startsWith('frontend/') && !excluded.test(name) && fs.existsSync(path.join(root, direct))) selected.add(direct);
  }
  return [...selected].filter(file => fs.existsSync(path.join(root,file))).sort();
}
function changedFiles(base = '') {
  const git = args => execFileSync('git', args, {cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
  if (base) {
    if (!/^[a-zA-Z0-9_./-]+$/.test(base) || base.startsWith('-')) throw new Error('Invalid base revision');
    return git(['diff','--name-only','-z',`${base}...HEAD`]);
  }
  // Include staged, unstaged and untracked work; no fallback to a full regression.
  return [...new Set([...git(['diff','--name-only','-z','HEAD']),...git(['ls-files','--others','--exclude-standard','-z'])])];
}
function main(args) {
  let all=false,list=false,base='',suite='',files='';
  for (let i=0;i<args.length;i++) {
    if(args[i]==='--all') all=true;
    else if(args[i]==='--list') list=true;
    else if(args[i]==='--base') base=args[++i] || '';
    else if(args[i]==='--suite') suite=args[++i] || '';
    else if(args[i]==='--files') files=args[++i] || '';
    else throw new Error(`Unknown argument: ${args[i]}`);
  }
  if (suite && !Object.hasOwn(groups,suite) && suite !== 'module-ui') throw new Error(`Unknown suite: ${suite}`);
  const changed=all||suite?[]:files?JSON.parse(fs.readFileSync(files,'utf8')):changedFiles(base);
  if(!Array.isArray(changed)||changed.some(p=>typeof p!=='string'))throw new Error('Changed files must be an array of paths');
  const tests=suite === 'module-ui' ? [...new Set(['bag','cultivation','tower'].flatMap(key=>groups[key].map(n=>`tests/${n}-check.js`)))] : suite ? groups[suite].map(n=>`tests/${n}-check.js`) : selectTests(changed,all);
  console.log(JSON.stringify({mode:all?'all-ui':suite||'changed',changed,tests,combat:false},null,2));
  if (list || !tests.length) return 0;
  const result=spawnSync(process.execPath,['--v8-pool-size=1','--test','--test-concurrency=1',...tests],{cwd:root,stdio:'inherit'});
  if(result.error) throw result.error;
  return result.status ?? 1;
}
module.exports={selectTests,changedFiles,groups};
if(require.main===module) {try{process.exitCode=main(process.argv.slice(2));}catch(e){console.error(e.message);process.exitCode=1;}}
