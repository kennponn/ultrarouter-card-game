// Run the workbench's default lineup selector once, without a review URL.
// Combat definitions are compiled before the Go catalog and browser index split.
'use strict';
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const [source, ...files] = process.argv.slice(2);
const host = {URLSearchParams};
host.window = host;
vm.createContext(host);
for (const file of ['content/cards/catalog.js', ...files]) {
  vm.runInContext(fs.readFileSync(path.join(source, file), 'utf8'), host, {filename:file});
}
if (!host.FrostEditions.mixed) throw Error('Expected default workbench lineup');
const cards = host.STARFROST_CARD_CATALOG.cards.map(card => host.FrostEditions.dress(card));
const owners = Object.fromEntries(cards.map(card => [card.id, host.FrostEditions.number(card.id)]));
process.stdout.write(JSON.stringify({cards, owners, legion:Object.fromEntries(Object.entries(host.FrostLegion27.reworks).map(([id,kit])=>[id,{visuals:kit.visuals,names:kit.names}]))}));
