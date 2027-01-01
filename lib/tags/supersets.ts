/**
 * Supersets: the guided way into /tags.
 *
 * The tag list is the curator's vocabulary (66 tags in three sections). A
 * visitor arrives with a question instead, so /tags opens on three ways in:
 *   - a THEME groups tags by what the player wants ("keep the turn going"),
 *   - a PLAYSTYLE leads to the heroes that play that way,
 *   - a HERO GUIDE lists that hero's own mechanics as ready-made searches.
 *
 * Everything a visitor opens is a /tags search stored as that page's URL query
 * string (the same form a card group uses), so it is shareable and every chip
 * stays editable. A "trail" is one such search with a label.
 *
 * Tags are made on the live site, so a theme may name a tag this database does
 * not have yet — `visibleThemeTags` drops those at render time. A tag no theme
 * names is still reachable from the full list.
 *
 * Playstyles and the choice of mechanics per hero follow the publisher's own
 * hero pages (fabtcg.com, read 2026-12); the wording here is ours.
 */
import { normalizeGroupQuery } from '@/lib/card-groups/group-rules';
import { DEFAULT_OPT_STATE, paramsToUiState, type OptUiState } from '@/lib/search/opt-url-state';

export interface Trail {
  label: string;
  /** One line on why a player would look here. */
  blurb: string;
  /** /tags URL query string, canonical (see normalizeGroupQuery). */
  query: string;
}

export interface Theme {
  id: string;
  title: string;
  /** The question a player arrives with. */
  prompt: string;
  /** Tag ids, in the order to show them. */
  tags: string[];
  trails: Trail[];
}

export type PlaystyleId =
  | 'aggressive' | 'midrange' | 'defensive' | 'disruptive' | 'combo' | 'board-presence' | 'co-operative';

export interface Playstyle { id: PlaystyleId; label: string; blurb: string }

export interface HeroGuide {
  /** What the search box understands after `hero:`. */
  hero: string;
  name: string;
  classLine: string;
  playstyles: PlaystyleId[];
  trails: Trail[];
}

const query = (params: Record<string, string>) => normalizeGroupQuery(new URLSearchParams(params).toString());
const trail = (label: string, blurb: string, params: Record<string, string>): Trail => ({ label, blurb, query: query(params) });

// ── Reusable trails (a hero guide narrows each one to that hero) ─────────────
const kw = (keyword: string, label: string, blurb: string) => trail(label, blurb, { keywords: keyword });
const ofType = (type: string, label: string, blurb: string) => trail(label, blurb, { type });
const tagged = (tag: string, label: string, blurb: string) => trail(label, blurb, { tags: tag });

const GO_AGAIN_ATTACKS = trail('Go again attacks', 'Attacks that leave you an action point for the next one.', { keywords: 'go again', type: 'attack' });
const BIG_ATTACKS = trail('Attacks with 6+ power', 'The size that turns on "6 or more power" effects.', { powerMin: '6', type: 'attack' });
const ATTACK_REACTIONS = ofType('attack-reaction', 'Attack reactions', 'Tricks played after blocks are declared.');
const DEFENSE_REACTIONS = ofType('defense-reaction', 'Defense reactions', 'Blocks played after the attack is committed.');
const NON_ATTACK_ACTIONS = ofType('non-attack-action', 'Non-attack actions', 'The setup half of the turn.');
const INSTANTS = ofType('instant', 'Instants', 'Cards you can play on either player’s turn.');
const AURAS = ofType('aura', 'Auras', 'Effects that stay in the arena after you play them.');
const ITEMS = ofType('item', 'Items', 'Permanents you build up and spend later.');
const ALLIES = ofType('ally', 'Allies', 'Bodies that attack for you and soak up damage.');
const ARROWS = ofType('arrow', 'Arrows', 'What the bow fires; each comes with its own on-hit.');
const RED_CARDS = trail('Red cards', 'The high-power, low-pitch half of the card pool.', { pitch: '1' });

// ── Themes ───────────────────────────────────────────────────────────────────
export const THEMES: Theme[] = [
  {
    id: 'keep-going',
    title: 'Keep the turn going',
    prompt: 'How do I get one more attack out of this hand?',
    tags: ['chain-extender', 'boost', 'cost-reduction', 'resource-gain', 'combo-enabler', 'attack-buff', 'combo-buff'],
    trails: [GO_AGAIN_ATTACKS, kw('combo', 'Combo attacks', 'Attacks that get better after the right attack before them.')],
  },
  {
    id: 'find-cards',
    title: 'Find your cards',
    prompt: 'How do I see more of my deck?',
    tags: ['card-draw', 'pseudo-draw', 'tutor', 'hand-filtering', 'recursion', 'top-deck-order', 'pitch-stack', 'graveyard-fuel'],
    trails: [kw('opt', 'Opt', 'Look at the top of your deck and keep what you want.')],
  },
  {
    id: 'answers',
    title: 'Answer a problem',
    prompt: 'What do I bring in against that deck?',
    tags: ['anti-dagger', 'anti-armor', 'anti-dominate', 'anti-codex-of-frailty', 'beats-fatigue', 'defense-tech',
      'damage-prevention', 'arsenal-protection', 'token-denial', 'life-gain', 'matchup-flex'],
    trails: [
      DEFENSE_REACTIONS,
      kw('arcane barrier', 'Arcane Barrier', 'Equipment that lets you pay to stop arcane damage.'),
      kw('spellvoid', 'Spellvoid', 'One-shot protection from arcane damage.'),
    ],
  },
  {
    id: 'disrupt',
    title: 'Take their options away',
    prompt: 'How do I make their turn worse?',
    tags: ['disruption', 'block-pressure', 'mind-game', 'evasive', 'fatigue'],
    trails: [
      kw('dominate', 'Dominate', 'Can be blocked by only one card from hand.'),
      kw('intimidate', 'Intimidate', 'Removes a card from their hand until the turn ends.'),
      kw('overpower', 'Overpower', 'Can be blocked by only one action card.'),
      kw('crush', 'Crush', 'A heavy penalty if 4 or more damage gets through.'),
    ],
  },
  {
    id: 'payoffs',
    title: 'Payoffs',
    prompt: 'What rewards me for what my deck already does?',
    tags: ['on-hit-payoff', 'boost-payoff', 'block-payoff', 'ally-payoff', 'watery-grave-payoff', 'scaling', 'key-turn'],
    trails: [],
  },
  {
    id: 'board',
    title: 'Build a board',
    prompt: 'What stays in play and keeps working?',
    tags: ['gold-generation', 'steam-counter', 'item-synergy', 'setup', 'go-wide', 'goldkiss-rum-generation'],
    trails: [AURAS, ITEMS, ALLIES],
  },
  {
    id: 'lines',
    title: 'Known lines',
    prompt: 'Show me a package that already works.',
    tags: ['combo-package', 'gustwave', 'dishonor-line', 'lord-of-wind-line', 'singularity-line', 'break-tide-line',
      'flood-line', 'winds-of-eternity-line', 'evo-package', 'dash-topdeck', 'crank-synergy', 'hyper-driver',
      'vengeance', 'codex-follow-up'],
    trails: [],
  },
];

// ── Playstyles (the publisher's seven) ───────────────────────────────────────
export const PLAYSTYLES: Playstyle[] = [
  { id: 'aggressive', label: 'Aggressive', blurb: 'Win the race: more damage per turn than they can block.' },
  { id: 'midrange', label: 'Midrange', blurb: 'Attack or defend, whichever this hand does better.' },
  { id: 'defensive', label: 'Defensive', blurb: 'Block well, lose little, and win the long game.' },
  { id: 'disruptive', label: 'Disruptive', blurb: 'Attack their hand, arsenal and plans as well as their life.' },
  { id: 'combo', label: 'Combo', blurb: 'Set up for one turn that is worth several.' },
  { id: 'board-presence', label: 'Board presence', blurb: 'Build allies, auras or items that win over time.' },
  { id: 'co-operative', label: 'Co-operative', blurb: 'Made for multiplayer: help, trade and bargain.' },
];

// ── Hero guides ──────────────────────────────────────────────────────────────
const guide = (hero: string, name: string, classLine: string, playstyles: PlaystyleId[], trails: Trail[]): HeroGuide =>
  ({ hero, name, classLine, playstyles, trails });

const STEALTH = kw('stealth', 'Stealth attacks', 'The attacks the class’s attack reactions and daggers work with.');
const BOOST = kw('boost', 'Boost cards', 'Banish the top card of your deck; a Mechanologist there gives go again.');
const CRANK = kw('crank', 'Crank items', 'Spend a steam counter as they arrive to gain an action point.');
const BLOOD_DEBT = kw('blood debt', 'Blood debt cards', 'Strong in the banished zone, and a cost you pay each turn they sit there.');
const ICE = trail('Ice cards', 'Slow them down: Frostbites, freezes and taxes.', { talents: 'ice' });
const EARTH = trail('Earth cards', 'Bigger attacks, sturdier blocks and life gain.', { talents: 'earth' });
const LIGHTNING = trail('Lightning cards', 'Go again and instant-speed damage.', { talents: 'lightning' });
const WAGER = kw('wager', 'Wagers', 'Bet on winning the exchange and collect a token if you do.');
const CHEERS = kw('the crowd cheers', 'The crowd cheers', 'Rewards for playing the fan favourite.');
const BOOS = kw('the crowd boos', 'The crowd boos', 'Rewards for playing the villain.');
const CLASH = kw('clash', 'Clash', 'Both players reveal the top card; the bigger power wins the effect.');
const MARK = kw('mark', 'Marking', 'Mark the opposing hero to switch on bonus effects when you hit.');
const COMBO = kw('combo', 'Combo attacks', 'Chains that pay off when played in the right order.');
const TRANSCEND = kw('transcend', 'Transcend', 'Cards that turn into Inner Chi to fuel later turns.');
const WARD = kw('ward', 'Ward', 'Auras that absorb damage in your place.');
const PHANTASM = kw('phantasm', 'Phantasm attacks', 'Big for their cost, but popped by a 6-power block.');
const SPECTRA = kw('spectra', 'Spectra auras', 'Auras the opponent can attack instead of you.');
const CRUSH = kw('crush', 'Crush attacks', 'A heavy penalty if 4 or more damage gets through.');
const RUNE_GATE = kw('rune gate', 'Rune gate', 'Playable from banish once you have enough Runechants.');
const SURGE = kw('surge', 'Surge', 'A bonus when the arcane damage dealt beats the printed amount.');
const DECOMPOSE = kw('decompose', 'Decompose', 'Banish Earth cards and an action from your graveyard for a bonus.');

export const HERO_GUIDES: HeroGuide[] = [
  // Assassin
  guide('arakni', 'Arakni', 'Assassin', ['disruptive', 'aggressive', 'midrange'], [STEALTH, MARK, kw('contract', 'Contracts', 'Complete the job on their deck and get paid in Silver.'), ATTACK_REACTIONS]),
  guide('uzuri', 'Uzuri', 'Assassin', ['disruptive', 'midrange'], [STEALTH, ATTACK_REACTIONS]),
  guide('nuu', 'Nuu', 'Mystic Assassin', ['disruptive'], [STEALTH, TRANSCEND, kw('cloaked', 'Cloaked equipment', 'Equipment that starts face down.')]),
  guide('mortimer', 'Dr. Mortimer', 'Assassin', ['disruptive', 'midrange'], [STEALTH, ATTACK_REACTIONS]),
  // Brute
  guide('rhinar', 'Rhinar', 'Brute', ['combo', 'midrange'], [kw('intimidate', 'Intimidate', 'Strip a card from their hand before they can block with it.'), kw('beat chest', 'Beat Chest', 'Discard a 6-power card for the bonus.'), BIG_ATTACKS]),
  guide('kayo', 'Kayo', 'Brute', ['aggressive', 'midrange'], [BIG_ATTACKS, CLASH]),
  guide('rko', 'Kayo, Underhanded Cheat', 'Reviled Brute', ['defensive', 'midrange'], [BOOS, BIG_ATTACKS, CLASH]),
  guide('levia', 'Levia', 'Shadow Brute', ['aggressive', 'midrange'], [BLOOD_DEBT, BIG_ATTACKS]),
  guide('tuffnut', 'Tuffnut', 'Revered Brute', ['defensive', 'midrange'], [CHEERS, CLASH, BIG_ATTACKS]),
  // Guardian
  guide('bravo', 'Bravo', 'Guardian', ['defensive', 'disruptive'], [CRUSH, AURAS, DEFENSE_REACTIONS]),
  guide('starvo', 'Bravo, Star of the Show', 'Elemental Guardian', ['aggressive', 'disruptive'], [ICE, EARTH, LIGHTNING, CRUSH]),
  guide('betsy', 'Betsy', 'Guardian', ['defensive', 'disruptive'], [WAGER, kw('tower', 'Tower attacks', 'Attacks with 13 or more power.'), CRUSH]),
  guide('jarl', 'Jarl', 'Elemental Guardian', ['defensive', 'disruptive'], [kw('heave', 'Heave', 'Pay ahead to put a big card into arsenal for next turn.'), ICE, EARTH, CRUSH]),
  guide('oldhim', 'Oldhim', 'Elemental Guardian', ['defensive', 'disruptive'], [ICE, EARTH, DEFENSE_REACTIONS]),
  guide('valda', 'Valda', 'Guardian', ['aggressive', 'disruptive'], [CRUSH, CLASH, AURAS]),
  guide('victor', 'Victor Goldmane', 'Guardian', ['defensive', 'midrange'], [CLASH, WAGER, CRUSH]),
  guide('lyath', 'Lyath Goldmane', 'Reviled Guardian', ['combo', 'midrange'], [BOOS, CRUSH, CLASH]),
  guide('pleiades', 'Pleiades', 'Revered Guardian', ['board-presence', 'defensive'], [kw('suspense', 'Suspense auras', 'Auras that count down to a payoff.'), CHEERS, AURAS]),
  guide('terra', 'Terra', 'Elemental Guardian', ['defensive'], [kw('earth bond', 'Earth bond', 'A bonus when paid for with an Earth card.'), CRUSH]),
  // Illusionist
  guide('dromai', 'Dromai', 'Draconic Illusionist', ['aggressive', 'board-presence'], [RED_CARDS, PHANTASM, NON_ATTACK_ACTIONS]),
  guide('enigma', 'Enigma', 'Mystic Illusionist', ['board-presence', 'midrange'], [WARD, AURAS, TRANSCEND]),
  guide('prism', 'Prism', 'Light Illusionist', ['board-presence', 'midrange', 'aggressive'], [SPECTRA, PHANTASM, AURAS]),
  guide('zyggy', 'Zyggy Starlight', 'Lightning Illusionist', ['board-presence', 'midrange'], [kw('fragment', 'Fragments', 'Auras that leave and come back for value.'), kw('mirage', 'Mirage', 'Auras that vanish when a stronger attack is played.'), AURAS]),
  // Mechanologist
  guide('dash', 'Dash', 'Mechanologist', ['aggressive', 'combo', 'board-presence', 'midrange'], [BOOST, ITEMS, tagged('dash-topdeck', 'Top-deck items', 'Items worth setting up on top of your deck.'), tagged('steam-counter', 'Steam counters', 'Cards that add or spend steam.')]),
  guide('datadoll', 'Data Doll', 'Mechanologist', ['aggressive', 'board-presence'], [BOOST, ITEMS]),
  guide('maxx', 'Maxx', 'Mechanologist', ['aggressive', 'combo'], [BOOST, CRANK, tagged('boost-payoff', 'Boost payoffs', 'Cards that count how many times you boosted.'), ITEMS]),
  guide('puffin', 'Puffin', 'Pirate Mechanologist', ['aggressive', 'midrange'], [CRANK, ITEMS, tagged('gold-generation', 'Gold makers', 'Where the Gold for her cogs comes from.')]),
  guide('teklo', 'Teklovossen', 'Mechanologist', ['board-presence', 'defensive'], [ofType('evo', 'Evo equipment', 'The suit pieces you upgrade into.'), tagged('teklovossen-staple', 'Teklovossen staples', 'What most lists start from.'), kw('galvanize', 'Galvanize', 'Destroy an item when blocking for extra defense.'), BOOST]),
  // Necromancer / Pirate
  guide('gravy', 'Gravy Bones', 'Pirate Necromancer', ['board-presence', 'midrange'], [ALLIES, kw('watery grave', 'Watery grave', 'Cards that work from the graveyard face down.'), tagged('gravy-staple', 'Gravy staples', 'What most lists start from.'), tagged('gold-generation', 'Gold makers', 'Fuel for his hero ability.')]),
  guide('malice', 'Malice', 'Shadow Necromancer', ['board-presence'], [kw('decay', 'Decay', 'Allies that wear down each turn.'), ALLIES]),
  guide('marlynn', 'Marlynn', 'Pirate Ranger', ['disruptive', 'midrange'], [ARROWS, kw('go fish', 'Go fish', 'Name a card and take it from their hand if they have it.'), kw('reload', 'Reload', 'Put the next arrow into arsenal as part of the effect.')]),
  guide('scurv', 'Scurv', 'Pirate Thief', ['aggressive'], [kw('steal', 'Steal', 'Take their tokens and items for yourself.'), tagged('gold-generation', 'Gold makers', 'Gold to spend on another round.')]),
  // Ninja
  guide('katsu', 'Katsu', 'Ninja', ['aggressive', 'combo'], [COMBO, tagged('combo-package', 'Combo packages', 'Lines that are played together, start to finish.'), GO_AGAIN_ATTACKS]),
  guide('fai', 'Fai', 'Draconic Ninja', ['aggressive', 'combo'], [kw('rupture', 'Rupture', 'A bonus at chain link 4 or later.'), RED_CARDS, GO_AGAIN_ATTACKS]),
  guide('cindra', 'Cindra', 'Draconic Ninja', ['aggressive', 'midrange'], [MARK, RED_CARDS, GO_AGAIN_ATTACKS]),
  guide('ira', 'Ira', 'Ninja', ['aggressive', 'midrange'], [GO_AGAIN_ATTACKS, COMBO, ATTACK_REACTIONS]),
  guide('zen', 'Zen', 'Mystic Ninja', ['aggressive', 'combo'], [TRANSCEND, COMBO, GO_AGAIN_ATTACKS]),
  guide('benji', 'Benji', 'Ninja', ['aggressive'], [GO_AGAIN_ATTACKS, COMBO]),
  // Ranger
  guide('azalea', 'Azalea', 'Ranger', ['aggressive', 'disruptive'], [ARROWS, kw('reload', 'Reload', 'Put the next arrow into arsenal as part of the effect.'), kw('dominate', 'Dominate', 'Can be blocked by only one card from hand.')]),
  guide('lexi', 'Lexi', 'Elemental Ranger', ['aggressive', 'disruptive'], [ARROWS, ICE, LIGHTNING]),
  guide('riptide', 'Riptide', 'Ranger', ['defensive', 'disruptive'], [ofType('trap', 'Traps', 'Defense reactions that punish a specific kind of attack.'), ARROWS]),
  // Runeblade
  guide('viserai', 'Viserai', 'Runeblade', ['aggressive', 'combo'], [NON_ATTACK_ACTIONS, AURAS, GO_AGAIN_ATTACKS]),
  guide('forsaken', 'Viserai, the Forsaken', 'Shadow Runeblade', ['aggressive', 'disruptive'], [kw('usurp', 'Usurp', 'Spend Runechants for a stronger effect.'), RUNE_GATE, BLOOD_DEBT]),
  guide('briar', 'Briar', 'Elemental Runeblade', ['aggressive'], [EARTH, LIGHTNING, NON_ATTACK_ACTIONS, GO_AGAIN_ATTACKS]),
  guide('chane', 'Chane', 'Shadow Runeblade', ['aggressive', 'combo'], [BLOOD_DEBT, GO_AGAIN_ATTACKS, NON_ATTACK_ACTIONS]),
  guide('aurora', 'Aurora', 'Lightning Runeblade', ['aggressive'], [kw('quickstrike', 'Quickstrike', 'Attacks you can play at instant speed.'), GO_AGAIN_ATTACKS, NON_ATTACK_ACTIONS]),
  guide('florian', 'Florian', 'Earth Runeblade', ['midrange'], [DECOMPOSE, AURAS, NON_ATTACK_ACTIONS]),
  guide('vynnset', 'Vynnset', 'Shadow Runeblade', ['aggressive', 'disruptive'], [RUNE_GATE, BLOOD_DEBT, NON_ATTACK_ACTIONS]),
  // Warrior
  guide('dorinthea', 'Dorinthea', 'Warrior', ['aggressive', 'midrange'], [kw('reprise', 'Reprise', 'A bonus when they block with a card from hand.'), ATTACK_REACTIONS, ofType('weapon', 'Weapons', 'What the whole deck is built around.')]),
  guide('boltyn', 'Ser Boltyn', 'Light Warrior', ['aggressive', 'combo'], [kw('charge', 'Charge', 'Put a card into your soul for the bonus.'), ATTACK_REACTIONS, kw('solflare', 'Solflare', 'Pay from your soul when the attack is defended.')]),
  guide('fang', 'Fang', 'Draconic Warrior', ['aggressive', 'midrange'], [MARK, RED_CARDS, ATTACK_REACTIONS]),
  guide('hala', 'Hala', 'Warrior', ['midrange'], [kw('sharpen', 'Sharpen', 'Counters that make each later swing hit harder.'), ATTACK_REACTIONS]),
  guide('kassai', 'Kassai', 'Warrior', ['board-presence', 'midrange', 'aggressive'], [ATTACK_REACTIONS, ofType('weapon', 'Weapons', 'Two swords, so two attacks a turn.')]),
  guide('olympia', 'Olympia', 'Warrior', ['aggressive', 'defensive', 'midrange'], [WAGER, ATTACK_REACTIONS]),
  guide('zane', 'Zane', 'Revered Warrior', ['midrange'], [WAGER, CHEERS, ATTACK_REACTIONS]),
  guide('killjoy', 'Killjoy', 'Reviled Warrior Thief', ['defensive'], [BOOS, kw('steal', 'Steal', 'Take their tokens and items for yourself.')]),
  // Wizard
  guide('kano', 'Kano', 'Wizard', ['combo'], [INSTANTS, NON_ATTACK_ACTIONS, kw('amp', 'Amp', 'Add to the next arcane damage you deal.')]),
  guide('iyslander', 'Iyslander', 'Elemental Wizard', ['combo', 'disruptive'], [ICE, INSTANTS, NON_ATTACK_ACTIONS]),
  guide('oscilio', 'Oscilio', 'Lightning Wizard', ['combo', 'aggressive', 'midrange'], [SURGE, kw('starfall', 'Starfall', 'Sigils that pay off when they leave the arena.'), INSTANTS]),
  guide('verdance', 'Verdance', 'Earth Wizard', ['combo', 'defensive'], [DECOMPOSE, tagged('life-gain', 'Life gain', 'What switches her hero ability on.'), NON_ATTACK_ACTIONS]),
  guide('blaze', 'Blaze', 'Wizard', ['aggressive', 'combo'], [kw('opt', 'Opt', 'Set up the top of your deck for her ability.'), INSTANTS]),
  // Multiplayer
  guide('brevant', 'Brevant', 'Guardian', ['co-operative', 'defensive'], [DEFENSE_REACTIONS, CRUSH]),
  guide('yoji', 'Yoji', 'Guardian', ['co-operative', 'defensive'], [DEFENSE_REACTIONS, CRUSH]),
  guide('melody', 'Melody', 'Bard', ['co-operative', 'combo'], []),
  guide('shiyana', 'Shiyana', 'Shapeshifter', ['co-operative'], []),
  guide('genis', 'Genis Wotchuneed', 'Merchant', ['co-operative'], []),
  guide('kavdaen', 'Kavdaen', 'Merchant', ['co-operative'], []),
];

// ── Opening one ──────────────────────────────────────────────────────────────

/** A theme as a search: cards carrying ANY of its tags. */
export const themeQuery = (theme: Pick<Theme, 'tags'>): string => query({ tags: theme.tags.join(',') });

/** The theme's tags that exist here, in the theme's order. */
export const visibleThemeTags = (theme: Pick<Theme, 'tags'>, known: ReadonlySet<string>): string[] =>
  theme.tags.filter((tag) => known.has(tag));

/** A hero as a search: every card that hero can play. */
export const heroQuery = (g: Pick<HeroGuide, 'hero'>): string => query({ q: `hero:${g.hero}` });

/** One of a hero's trails, narrowed to the cards that hero can play. */
export function heroTrailQuery(g: Pick<HeroGuide, 'hero'>, t: Pick<Trail, 'query'>): string {
  const params = new URLSearchParams(t.query);
  params.set('q', `hero:${g.hero}`);
  return normalizeGroupQuery(params.toString());
}

export const guidesForPlaystyle = (id: PlaystyleId): HeroGuide[] =>
  HERO_GUIDES.filter((g) => g.playstyles.includes(id));

/**
 * The state change that opens a stored search: every filter goes back to its
 * default first, so nothing from the previous search leaks in. How the visitor
 * is looking (view, columns, sort, language) is left alone.
 */
export function trailPatch(trailQuery: string): Partial<OptUiState> {
  const {
    viewMode: _v, gridCols: _g, sortBy: _s, sortOrder: _o, selectedLanguages: _l, groupByCard: _c, ownedOnly: _w,
    ...filterDefaults
  } = DEFAULT_OPT_STATE;
  return { ...filterDefaults, ...paramsToUiState(new URLSearchParams(trailQuery)) };
}
