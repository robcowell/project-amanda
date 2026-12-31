// English text -> spoken words. Every spoken word keeps the index of the whitespace token it came from,
// so "£5.20" is three spoken words sharing one index. Own work; no dependencies.
//
// normalise(text) -> [{ w:'pounds', word:1 } | { letter:'n', word:2 } | { punct:',', word:1 }]

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion', 'quadrillion'];
const ORD = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_ABBR = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const DAY_ABBR = { mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday', sun: 'sunday' };

// Abbreviations that swallow their full stop. `*` = only when written with the stop.
const ABBR = {
  mr: 'mister', mrs: 'missus', ms: 'miz', dr: 'doctor', prof: 'professor', rev: 'reverend', sgt: 'sergeant', capt: 'captain', lt: 'lieutenant',
  col: '*colonel', gen: '*general', hon: '*honourable', gov: '*governor', sen: '*senator', rep: '*representative', pres: '*president',
  jr: 'junior', sr: 'senior', vs: 'versus', etc: 'et cetera', approx: 'approximately', dept: 'department', est: '*established',
  ltd: 'limited', inc: '*incorporated', corp: '*corporation', co: '*company', bros: 'brothers', govt: 'government', assoc: '*association',
  rd: 'road', ave: 'avenue', blvd: 'boulevard', sq: '*square', apt: '*apartment', fig: '*figure', vol: '*volume', ch: '*chapter', pg: '*page',
  tel: '*telephone', ext: '*extension', min: '*minutes', mins: 'minutes', sec: '*seconds', secs: 'seconds', hr: 'hour', hrs: 'hours',
  yr: 'year', yrs: 'years', wk: 'week', wks: 'weeks', mth: 'month', mths: 'months', asap: 'as soon as possible', aka: 'also known as', ft: '*feet', mt: '*mount',
  incl: 'including', max: '*maximum', misc: 'miscellaneous', temp: '*temperature', pls: 'please', thx: 'thanks', btw: 'by the way', 'w/': 'with', 'w/o': 'without', 'c/o': 'care of', 'b/c': 'because', 'n/a': 'not applicable', avg: 'average', qty: 'quantity', attn: 'attention', cont: '*continued', dept: 'department', mgmt: 'management', intl: 'international', natl: 'national', ln: 'lane', cres: '*crescent', esq: 'esquire', pvt: 'private', cpl: 'corporal', cllr: 'councillor', supt: 'superintendent', ca: '*circa', cf: '*compare', viz: 'namely', 'et al': 'et al', mfr: 'manufacturer', ppl: 'people', msg: 'message', tbsp: 'tablespoon', tsp: 'teaspoon', nr: '*near', opp: '*opposite',
};
const DOTTED = { 'e.g': 'for example', 'i.e': 'that is', 'a.m': '^a m', 'p.m': '^p m', 'a.k.a': 'also known as', 'n.b': '^n b', 'p.s': '^p s' };
const UNIT = {
  km: ['kilometre', 'kilometres'], m: ['metre', 'metres'], cm: ['centimetre', 'centimetres'], mm: ['millimetre', 'millimetres'],
  mi: ['mile', 'miles'], ft: ['foot', 'feet'], in: null, yd: ['yard', 'yards'], kg: ['kilogram', 'kilograms'], g: ['gram', 'grams'], mg: ['milligram', 'milligrams'],
  lb: ['pound', 'pounds'], lbs: ['pound', 'pounds'], oz: ['ounce', 'ounces'], l: ['litre', 'litres'], ml: ['millilitre', 'millilitres'],
  mph: ['mile an hour', 'miles an hour'], kph: ['kilometre an hour', 'kilometres an hour'], 'km/h': ['kilometre an hour', 'kilometres an hour'],
  s: ['second', 'seconds'], sec: ['second', 'seconds'], secs: ['second', 'seconds'], ms: ['millisecond', 'milliseconds'], min: ['minute', 'minutes'], mins: ['minute', 'minutes'], h: ['hour', 'hours'], hr: ['hour', 'hours'], hrs: ['hour', 'hours'],
  kb: ['kilobyte', 'kilobytes'], mb: ['megabyte', 'megabytes'], gb: ['gigabyte', 'gigabytes'], tb: ['terabyte', 'terabytes'],
  hz: ['hertz', 'hertz'], khz: ['kilohertz', 'kilohertz'], mhz: ['megahertz', 'megahertz'], ghz: ['gigahertz', 'gigahertz'],
  w: ['watt', 'watts'], kw: ['kilowatt', 'kilowatts'], kwh: ['kilowatt hour', 'kilowatt hours'], v: ['volt', 'volts'],
  '°': ['degree', 'degrees'], '°c': ['degree celsius', 'degrees celsius'], '°f': ['degree fahrenheit', 'degrees fahrenheit'], '%': ['percent', 'percent'],
  p: ['penny', 'pence'], px: ['pixel', 'pixels'], fps: ['frame per second', 'frames per second'], x: ['times', 'times'], kcal: ['kilocalorie', 'kilocalories'], cal: ['calorie', 'calories'],
  'm²': ['square metre', 'square metres'], 'km²': ['square kilometre', 'square kilometres'], sqm: ['square metre', 'square metres'],
};
for (const [u, n, many] of [['ha', 'hectare'], ['t', 'tonne'], ['hp', 'horsepower', 'horsepower'], ['ppm', 'part per million', 'parts per million'], ['tsp', 'teaspoon'], ['tbsp', 'tablespoon'], ['gal', 'gallon'], ['pt', 'pint'], ['pts', 'point'], ['cwt', 'hundredweight', 'hundredweight'],
  ['kbps', 'kilobit per second', 'kilobits per second'], ['mbps', 'megabit per second', 'megabits per second'], ['gbps', 'gigabit per second', 'gigabits per second'], ['pb', 'petabyte'], ['cl', 'centilitre'], ['dl', 'decilitre'], ['nm', 'nanometre'], ['kj', 'kilojoule'], ['mbar', 'millibar'], ['mol', 'mole'], ['mmol', 'millimole'], ['kn', 'knot'],
  ['db', 'decibel'], ['sqft', 'square foot', 'square feet'], ['mi/h', 'mile an hour', 'miles an hour'], ['kmh', 'kilometre an hour', 'kilometres an hour'], ['km/hr', 'kilometre an hour', 'kilometres an hour'], ['m/s', 'metre per second', 'metres per second'], ['yr', 'year'], ['yrs', 'year'], ['wk', 'week'], ['wks', 'week'], ['mth', 'month'], ['mths', 'month'], ['mpx', 'megapixel'], ['psi', '^psi', '^psi'], ['mos', 'month']]) UNIT[u] = [n, many || n + 's'];
// Where capitals matter, or the letters are prefix and unit: mA, MW, kV, µg, GHz, kWh. Listed by prefix so that TV, PM and MA stay themselves.
const CASED = { V: 'volt', W: 'watt', J: 'joule', Pa: 'pascal', Wh: 'watt hour', Ah: 'amp hour', 'Ω': 'ohm', 'Ω': 'ohm', lm: 'lumen', lx: 'lux', eV: 'electronvolt', Nm: 'newton metre', 'kb/s': 'kilobit per second', 'Mb/s': 'megabit per second', 'Gb/s': 'gigabit per second', 'Mbit/s': 'megabit per second', 'Gbit/s': 'gigabit per second', Sv: 'sievert' };
const BASE = { m: 'metre', g: 'gram', s: 'second', L: 'litre', l: 'litre', W: 'watt', V: 'volt', A: 'amp', Hz: 'hertz', J: 'joule', N: 'newton', Pa: 'pascal', Wh: 'watt hour', Ah: 'amp hour', eV: 'electronvolt', cal: 'calorie', bar: 'bar', Sv: 'sievert', F: 'farad', mol: 'mole', t: 'tonne', bit: 'bit', B: 'byte', 'Ω': 'ohm', bps: 'bit per second' };
for (const [q, name, bases] of [['k', 'kilo', 'm g W V A Hz J N Pa Wh eV cal t bit B Ω bps'], ['M', 'mega', 'W V Hz J Pa Wh eV t bit B Ω bps'], ['G', 'giga', 'W Hz J Pa Wh eV bit B bps'], ['T', 'tera', 'W Hz Wh B bps'], ['P', 'peta', 'B'], ['m', 'milli', 'm g s L l W V A J Wh Ah bar Sv F mol'], ['µ', 'micro', 'm g s L l W V A J F Sv mol'], ['μ', 'micro', 'm g s L l W V A J F Sv mol'], ['n', 'nano', 'm g s A F'], ['c', 'centi', 'm L l'], ['d', 'deci', 'L l m'], ['h', 'hecto', 'Pa']])
  for (const b of bases.split(' ')) CASED[q + b] = name + BASE[b];
const many = n => n === 'lux' || /hertz$/.test(n) ? n : n.replace(/^(\S+?)( per .*| hour)?$/, (_, a, b) => b === ' hour' ? a + ' hours' : a + 's' + (b || ''));
/** "kg/m³" -> ['kilogram per cubic metre', 'kilograms per cubic metre'], or null */
function unit(raw) {
  const l = raw.toLowerCase(); let m; if (l === 'in') return null;
  if (Object.hasOwn(CASED, raw)) return [CASED[raw], many(CASED[raw])];
  if (Object.hasOwn(UNIT, l) && UNIT[l]) return UNIT[l];
  if ((m = /^(mm|cm|m|km|in|ft|mi|yd)(?:\^?([23])|([²³]))$/.exec(l))) { const u = m[1] === 'in' ? ['inch', 'inches'] : UNIT[m[1]], k = m[2] === '2' || m[3] === '²' ? 'square ' : 'cubic '; return [k + u[0], k + u[1]]; }
  if ((m = /^([^/]+)\/([^/]+)$/.exec(raw))) { const a = unit(m[1]), b = PER[m[2].toLowerCase()] || unit(m[2])?.[0]; if (a && b) return [`${a[0]} per ${b}`, `${a[1]} per ${b}`]; }
  return null;
}
const PER = { s: 'second', h: 'hour', d: 'day', day: 'day', hour: 'hour', night: 'night', week: 'week', month: 'month', year: 'year', mo: 'month', person: 'person', head: 'head', 's²': 'second squared', s2: 'second squared', '100g': 'hundred grams', '100ml': 'hundred millilitres', '100km': 'hundred kilometres', in: 'inch', each: 'item', unit: 'unit', item: 'item' };
// Units ambiguous as a separate word are only read as units when glued to the number ("5m", "10g", "3s").
const GLUED_ONLY = new Set(['v', 'p', 'x', 'pt', 't']);
const MAG = { k: 'thousand', m: 'million', mn: 'million', bn: 'billion', b: 'billion', tn: 'trillion', t: 'trillion' };
const MAGWORD = new Set(['hundred', 'thousand', 'million', 'billion', 'trillion']);
const NOT_THING = /^(is|are|was|were|and|or|to|from|per|for|of|in|on|at|by|with|away|ago|later|long|wide|tall|deep|high|each|every|before|after|than|the|that|this|if|when|but|as|not|will|would|can|about|over|under|between|into|out|off|up|down)$/;
const MAGNOUN = /^(people|users|views|followers|subscribers|copies|downloads|customers|members|dollars|pounds|euros|homes|visitors|jobs|children|deaths|tonnes|tons)$/; // "5m people"
const MONEY = { '£': ['pound', 'pounds', 'penny', 'pence'], '$': ['dollar', 'dollars', 'cent', 'cents'], '€': ['euro', 'euros', 'cent', 'cents'], '¥': ['yen', 'yen', 'sen', 'sen'], '₹': ['rupee', 'rupees', 'paisa', 'paise'] };
// Capitals said as a word, and capitals always spelled although they look like a word.
const SAID = new Set('nasa nato aids unicef unesco fifa uefa opec bafta ofsted ofcom scuba laser radar covid pin sim ram rom swat gif jpeg nimby sars cobra naafi asbo isa asean interpol salt lego ikea ebit ebay moma dna1 yolo lol noaa darpa captcha sonar taser gui wasp nafta basic mensa'.split(' '));
const SPELT = new Set('us uk eu un it ai tv pc id pm ip dj mp gp ok who vat faq hr pr cv eta ceo cfo cto dvd usb url api app1 fbi cia bbc itv nhs dna diy atm ufo gps rsvp gmt utc bst vip phd mba ba ma bsc msc pe re it raf hiv adhd led lcd gdp ibm dvla hmrc ymca ucla hdmi asos rspca rspb aol usp usps irs lgbt lgbtq adsl mot aa rac uv iq eq tbc tbd fyi imo sms'.split(' '));
const CAPWORDS = new Set('i a am so no not yes do go we me my he she you all and but the is it was very never always stop now please love hate big real really must can will too oh on in up at of for to or be by if an as this that what why how when where one two are did does new old good bad best worst get see say let way day man men got end any use run try ask buy own off fun sad mad hot far few god guy her him his its lot may mum dad put sit top win yet our out not has had been were from with about sure done gone more most less much many some each both only ever every hello hey hi wow'.split(' '));
const CAPISH = new Set(['it', 'us', 'who', 'am']);
const SAYABLE = /^(?:[^aeiouy]?|[^aeiouy][rlhwy]|s[ptckmnlwq]|[stp]hr|s[ptc]r|sch|spl|kn|gn|ps|qu)(?:[aeiouy]{1,2}[^aeiouy]{0,2}[aeiouy]?$|[aeiouy].{4,}$)/;
const SYMBOL = { '&': 'and', '@': 'at', '+': 'plus', '=': 'equals', '%': 'percent', '#': 'hash', '°': 'degrees', '×': 'times', '÷': 'divided by', '<': 'less than', '>': 'greater than', '™': '', '®': '', '©': 'copyright', '→': 'to', '±': 'plus or minus', '≈': 'about', '~': 'about', '√': 'root' };
const AIRLINE = new Set('ba ezy fr ryr aa ua dl lh af kl ek qr vs ei tk sq qf ib ac ey ai lx tp wzz exs klm'.split(' '));
const FRACTION = { '½': 'half', '¼': 'quarter', '¾': 'three quarters', '⅓': 'third', '⅔': 'two thirds', '⅛': 'eighth' };
const PRONOUNCED_TLD = { com: 'com', org: 'org', net: 'net', gov: 'gov', edu: 'edu', info: 'info', app: 'app', dev: 'dev', shop: 'shop' };

function under1000(n) {
  const o = [];
  if (n >= 100) { o.push(ONES[(n / 100) | 0], 'hundred'); n %= 100; if (n) o.push('and'); }
  if (n >= 20) { o.push(TENS[(n / 10) | 0]); n %= 10; if (n) o.push(ONES[n]); } else if (n) o.push(ONES[n]);
  return o;
}
export function cardinal(digits) {
  digits = String(digits).replace(/^0+(?=\d)/, '');
  if (digits.length > 18) return digitsOf(digits);
  if (digits === '0') return ['zero'];
  const groups = [];
  for (let e = digits.length; e > 0; e -= 3) groups.unshift(+digits.slice(Math.max(0, e - 3), e));
  const o = [];
  groups.forEach((g, i) => {
    const s = groups.length - 1 - i;
    if (!g) return;
    if (s === 0 && g < 100 && o.length) o.push('and');
    o.push(...under1000(g)); if (s) o.push(SCALES[s]);
  });
  return o;
}
const digitsOf = (s, zero = 'zero') => [...s].filter(c => c >= '0' && c <= '9').map(c => c === '0' ? zero : ONES[+c]);
export function ordinal(digits) {
  const o = cardinal(digits), l = o.pop();
  o.push(ORD[l] || (l.endsWith('y') ? l.slice(0, -1) + 'ieth' : l.endsWith('t') ? l + 'h' : l + 'th'));
  return o;
}
export function year(s) {
  const n = +s, hi = (n / 100) | 0, lo = n % 100;
  if (n < 1000 || n >= 10000 || (n >= 2000 && n < 2010) || n % 1000 === 0 || (n >= 1000 && n < 1010)) return cardinal(s);
  return [...cardinal(hi), ...(lo === 0 ? ['hundred'] : lo < 10 ? ['oh', ONES[lo]] : cardinal(lo))];
}
const plural = w => w.endsWith('y') ? w.slice(0, -1) + 'ies' : w === 'six' ? 'sixes' : w + 's';
function decimal(s) { // "1,234.50" "-3" ".5"
  const o = [];
  if (/^[-−]/.test(s)) { o.push('minus'); s = s.slice(1); }
  const [a, b] = s.replace(/,/g, '').split('.');
  o.push(...(/^0\d/.test(a) && b === undefined ? digitsOf(a, 'oh') : cardinal(a || '0')));
  if (b) o.push('point', ...digitsOf(b));
  return o;
}
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d*\.\d+|\d+`;
const RE = {
  num: new RegExp(`^[-−]?(?:${NUM})$`), range: new RegExp(`^(${NUM})[-–—](${NUM})(.*)$`),
  money: new RegExp(`^([£$€¥₹])(${NUM})(k|m|mn|bn|b|tn|t)?$`, 'i'), moneyRange: new RegExp(`^([£$€¥₹])(${NUM})[-–—][£$€¥₹]?(${NUM})(k|m|bn)?$`, 'i'),
  numUnit: new RegExp(`^([-−]?(?:${NUM}))(°[cf]?|%|[a-zµμΩΩ][a-zµμΩΩ/²³]*(?:\\^?[23](?:/[a-z]+)?)?(?:/100(?:g|ml|km))?)$`, 'i'), ord: /^(\d[\d,]*)(st|nd|rd|th)$/i,
  time: /^(\d{1,2})[:.](\d\d)(?::\d\d)?(am|pm|a\.m|p\.m)?$/i, hour: /^(\d{1,2})(am|pm|a\.m|p\.m)$/i,
  decade: /^['’]?(\d{2}|\d{4})['’]?s$/, date: /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{2}|\d{4})$/, iso: /^(\d{4})-(\d\d)-(\d\d)$/, frac: /^(\d+)\/(\d+)$/,
  url: /^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:[\/?#]\S*)?$/i, email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i,
};
const TLDS = /\.(com|org|net|uk|co|io|ai|app|dev|gov|edu|info|tv|me|eu|de|fr|us|shop|blog|xyz)(?:[\/?#]|$)/i;

// "sec.", "Max.", "rep." and "Gen." are usually just words ending a sentence. Expand only where the neighbours say so.
const AFTER_NUMBER = /^(min|sec|sq)$/, BEFORE_NUMBER = /^(fig|vol|ch|pg|ext|tel|apt|est|max|min|temp)$/, RANK_NAME = /^(col|gen|hon|gov|sen|rep|pres|mt|co|corp|assoc)$/;
function starred(lc, c, prev, next, after) {
  if (AFTER_NUMBER.test(lc) && /\d$/.test(prev)) return true;
  if (BEFORE_NUMBER.test(lc)) return /^\d/.test(next) || /^(max|min)$/.test(lc) && /^[a-z]/.test(after);
  if (RANK_NAME.test(lc)) return /^[A-Z]/.test(c) && (/^(co|corp|assoc)$/.test(lc) ? /^[a-z]/.test(after) : /^[A-Z][a-z]+/.test(after) && !CAPWORDS.has(next));
  return lc === 'inc' ? /^[a-z]/.test(after) : lc === 'ft' ? /\d$/.test(prev) : false;
}

export function normalise(text) {
  text = String(text ?? '').normalize('NFC')
    .replace(/[\u2018\u2019\u201B\u02BC\u0060\u00B4]/g, "'").replace(/[\u201C\u201D\u201E«»]/g, '"').replace(/\u2026/g, '...')
    .replace(/[\u00A0\u2009\u202F]/g, ' ').replace(/[\u200B-\u200D\uFEFF\uFE0F\u2060]/g, '').replace(/−(?=\d)/g, '-');
  const raw = []; const re = /\S+/g; let m, last = 0;
  while ((m = re.exec(text))) { raw.push({ s: m[0], nl: /\n/.test(text.slice(last, m.index)) }); last = re.lastIndex; }
  const letters = text.replace(/[^A-Za-z]/g, ''), shouting = letters.length > 8 && letters.replace(/[^A-Z]/g, '').length > letters.length * .7;

  const out = []; let word = 0;
  const push = (...ws) => { for (const w of ws) for (const x of String(w).split(' ')) if (x) out.push({ w: x, word }); };
  const spell = s => { for (const c of s.toLowerCase()) if (c >= 'a' && c <= 'z') out.push({ letter: c, word }); else if (c >= '0' && c <= '9') push(ONES[+c]); };
  const say = s => s[0] === '^' ? spell(s) : push(s);
  const pause = p => { const l = out[out.length - 1]; if (!l) return; if (l.punct) { if (RANK[p] > RANK[l.punct]) l.punct = p; } else out.push({ punct: p, word }); };

  // Peel each token into leading marks, core and trailing marks once, so lookahead sees clean cores.
  const toks = raw.map(({ s, nl }) => {
    s = s.replace(/^\[([^\]]+)\]\(\S+\)/, '$1').replace(/[*_`]{1,3}(?=\S)|(?<=\S)[*_`]{1,3}/g, '');
    let pre = '', post = '', a;
    if ((a = /^[("[{<'*_#•\-–—.,:;!?/\\|~]+(?=[^\s])/.exec(s))) {
      pre = a[0]; let rest = s.slice(pre.length);
      const keep = /[-~#.]$/.exec(pre); // "-5" "~20" "#3" ".5" belong to the number
      if (keep && /^[\d£$€]/.test(rest) && !/[-]{2}$/.test(pre)) { rest = keep[0] + rest; pre = pre.slice(0, -1); }
      if (/'$/.test(pre) && /^(\d0s|tis|twas|til|cause|bout|em|n|round|course)\b/i.test(rest)) { rest = "'" + rest; pre = pre.slice(0, -1); }
      s = rest;
    }
    if ((a = /[)"\]}>'*_.,:;!?…\-–—|\\]+$/.exec(s)) && a.index > 0) {
      post = a[0]; s = s.slice(0, a.index);
      if (post[0] === "'" && /^[A-Za-z]+(s|in)$/i.test(s) && !pre.includes("'")) { s += "'"; post = post.slice(1); }
    }
    return { core: s, pre, post, nl };
  });
  const T = toks.length, low = i => i >= 0 && i < T ? toks[i].core.toLowerCase() : '';

  function numberUnit(i, amount) { // unit in the next token: "5 kg", "20 °C"
    if (toks[i].post || i + 1 >= T) return 0;
    const raw = toks[i + 1].core, u = raw.toLowerCase(), after = low(i + 2), ends = !!toks[i + 1].post || i + 2 >= T, one = amount === '1' || (/^an?$/.test(low(i - 1)) && !ends && /^[a-z]{3,}$/.test(after) && !NOT_THING.test(after)) ? 0 : 1; // "a 5 km run"
    if (u === 'sq' && /^(ft|feet|foot|m|metres?|km|mi|miles?|in|yds?|cm)$/.test(after)) { word = i + 2; push('square', unit(after)?.[one] ?? (after === 'in' ? 'inches' : after)); return 2; }
    let q = GLUED_ONLY.has(u) && raw === u ? null : unit(raw); if (raw.length === 1 && raw !== u && !/^[VWLΩ]$/.test(raw)) q = null;
    if (/^[ACFNJ]$/.test(raw) && (ends || /^(of|and|at|in|outside|today|tomorrow|by|or|to|fuse|plug|supply)$/.test(after))) q = { A: ['amp', 'amps'], C: ['degree celsius', 'degrees celsius'], F: ['degree fahrenheit', 'degrees fahrenheit'], N: ['newton', 'newtons'], J: ['joule', 'joules'] }[raw];
    if (u === 'in' && (ends || /^(x|by|tall|wide|long|deep|thick|high)$/.test(after)) && !/^(19|20)\d\d$/.test(amount)) q = ['inch', 'inches'];
    if (!q) return 0; word = i + 1; say(q[one]); return 1;
  }
  function gluedUnit(n, raw, i) { // "5km", "13A fuse", "1080p", "3m users"
    const next = low(i + 1), prev = low(i - 1), l = raw.toLowerCase(), ends = !!toks[i].post || i + 1 >= T, one = n === '1' || (/^an?$/.test(prev) && !ends && /^[a-z]{3,}$/.test(next) && !NOT_THING.test(next)) ? 0 : 1;
    if (raw === 'p' && /^(240|360|480|720|1080|1440|2160|4320)$/.test(n)) return 'p';
    if (/^[A-Z]$/.test(raw)) {
      if (raw === 'V' || raw === 'W') return CASED[raw] + (one ? 's' : '');
      if (raw === 'A' && (/\./.test(n) || /^(fuse|plug|socket|supply|circuit|current|charger|breaker|max|rating|outlet)s?$/.test(next))) return one && ends ? 'amps' : 'amp';
      if (/^[CF]$/.test(raw) && /^(at|to|of|about|around|is|it's|was|reach|hits?|between|below|above|over|under|only|just|from|nearly|almost)$/.test(prev)) return `degree${one ? 's' : ''} ${raw === 'C' ? 'celsius' : 'fahrenheit'}`;
      return null;
    }
    if (l === 'in') return one && !(/^[a-z]{3,}$/.test(next) && !ends && !NOT_THING.test(next)) ? 'inches' : 'inch';
    if (l === 'm' && MAGNOUN.test(next)) return 'million';
    return unit(raw)?.[one] ?? (MAG[l] || null);
  }
  function money(sym, amt, mag, i) {
    const M = MONEY[sym]; let used = 0;
    if (/^-/.test(amt)) { push('minus'); amt = amt.slice(1); }
    if (!mag && !toks[i].post && MAGWORD.has(low(i + 1))) { mag = low(i + 1); used = 1; } else if (mag) mag = MAG[mag.toLowerCase()];
    if (mag) { push(...decimal(amt)); if (used) word = i + 1; push(mag, M[1]); return used; }
    const [a, b] = amt.replace(/,/g, '').split('.');
    if (b && b.length === 2) {
      if (+a) { push(...cardinal(a), M[+a === 1 ? 0 : 1]); if (+b) push(...cardinal(b)); }
      else push(...cardinal(b), M[+b === 1 ? 2 : 3]);
    } else push(...decimal(amt), M[amt === '1' ? 0 : 1]);
    return 0;
  }
  function clock(h, mm, ap, i) {
    push(...cardinal(h));
    if (+mm) push(...(+mm < 10 ? ['oh', ONES[+mm]] : cardinal(mm))); else if (!ap && !/^[ap]\.?m$/.test(low(i + 1))) { if (+h > 12 || +h === 0) push('hundred'); else if (low(i + 1) !== "o'clock") push("o'clock"); }
    if (ap) spell(ap);
  }
  function dayMonth(d, mo, y, i) { if (low(i - 1) !== 'the') push('the'); push(...ordinal(d), 'of', MONTHS[mo]); if (y) push(...year(y.length === 2 ? '20' + y : y)); }
  function plain(s, i) { // letters, apostrophes, hyphens, digits glued to letters
    for (const part of s.split(/[-–—‑/]+/)) {
      if (!part) continue;
      const o = RE.ord.exec(part); if (o) { push(...ordinal(o[1])); continue; }
      if (/\d/.test(part)) { mixed(part, i); continue; }
      letters_(part, i);
    }
  }
  function letters_(p, i) {
    const l = p.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/œ/g, 'oe').replace(/[^a-z']/g, '');
    if (!l.replace(/'/g, '')) return;
    if (l === 'ok') { push('okay'); return; }
    if (/^(iot|saas|paas|json|sql|jsx?|ios|macos|roi|paye|ecg|eeg|icu|ivf|ocd|adhd|ufo|mri|ivr)$/.test(l) && /[A-Z]{2}|[a-z][A-Z]/.test(p)) { const q = { saas: 'sass', paas: 'pass', json: 'jason', ios: '^i o s', macos: 'mac ^o s' }[l] ?? '^' + l; for (const w of q.split(/ (?=\^)/)) say(w); return; }
    if (l === 'ebay') { push('e', 'bay'); return; }
    const caps = /^[A-Z]{2,}$/.test(p), capsS = /^([A-Z]{2,})('?s)$/.exec(p);
    if (/^phd$/i.test(p)) { spell('phd'); return; }
    if (capsS && !SAID.has(capsS[1].toLowerCase())) { spell(capsS[1]); out[out.length - 1].plural = true; return; }
    if (caps && (!shouting || (!CAPWORDS.has(l) && (SPELT.has(l) || !SAYABLE.test(l))))) {
      const loud = q => /^[A-Z]{2,}$/.test(toks[q]?.core || '') && !SPELT.has(low(q)), among = loud(i - 1) || loud(i + 1);
      if (SAID.has(l)) push(l);
      else if (among && CAPISH.has(l)) push(l);
      else if (SPELT.has(l) && !(CAPWORDS.has(l) && l !== 'it' && l !== 'us')) spell(l);
      else if (CAPWORDS.has(l) || (l.length >= 4 && (known(l) || SAYABLE.test(l)))) push(l);
      else if (l.length <= 4 || !/[aeiouy]/.test(l)) spell(l); else push(l);
      return;
    }
    if (/^[b-hj-z]$/i.test(p)) { spell(l); return; }
    if (!/[aeiouy]/.test(l) && !l.includes("'") && l.length <= 5 && !known(l)) { spell(l); return; }
    const camel = p.match(/[A-Z]?[a-z']+|[A-Z]+(?![a-z])/g);
    if (camel && camel.length > 1 && /[a-z][A-Z]/.test(p) && !/^(Mc|Mac|O'|De|Di|La|Le|Van|Fitz)[A-Z]/.test(p) && !known(l)) { for (const c of camel) /^[A-Z]{2,}$/.test(c) || c.length === 1 ? spell(c) : push(c.toLowerCase()); return; }
    push(l);
  }
  // "BA249" is a name, not a quantity: two four nine. So are room 204, the A303 and your booking code; the M25 and an F16 are not.
  const oneByOne = d => digitsOf(d, 'oh');
  const spoken = d => d.length < 3 ? decimal(d) : d.length === 3 && /[1-9]00$/.test(d) ? cardinal(d) : oneByOne(d);
  function named(i) { // is the number in token i a code, by what stands before it?
    const c = toks[i].core, p = low(i - 1), q = low(i - 2); if (!/^\d{1,12}$/.test(c) || i < 1 || (toks[i - 1].post && !/^:$/.test(toks[i - 1].post))) return false;
    if (/^[A-Z][A-Z\d]{1,2}$/.test(toks[i - 1].core) && (AIRLINE.has(p) && !(p === 'ai' || p === 'ac') || toks.slice(Math.max(0, i - 5), i - 1).some(t => /^(flights?|fly|flying|airline)$/i.test(t.core)))) return true;
    if (c.length < 3) return false;
    if (/^(call|ring|dial|rang|called|dialled)$/.test(p) && (toks[i].post || i + 1 >= T || /^(for|if|or|and|now|from|in|on|to|when|straight|immediately)$/.test(low(i + 1)))) return true; // not "call 250 customers"
    if (/^(flight|pin|passcode|password|code|extension|ext|postcode|id|ref|reference|room|bus|route)$/.test(p)) return c.length === 3 && /00$/.test(c) ? false : true;
    const lead = /^(code|pin|passcode|reference|extension|id)$/.test(q) && /^(is|number|no|was)$/.test(p) || /^(account|reference|order|booking|tracking|serial|ticket|confirmation|phone|card|flight|policy|case)$/.test(q) && /^(number|no|code)$/.test(p);
    return lead || /^(is|was)$/.test(p) && /^(number|code)$/.test(q) && c.length > 3;
  }
  function mixed(s) { // MP3, G7, A4, 4K, B2B, covid19, BA249, SW1A
    for (const c of s.match(/\d+(?:\.\d+)?|[A-Za-z']+|[^\dA-Za-z']/g) || []) {
      if (/^\d/.test(c)) push(...(c.includes('.') ? decimal(c) : /^0\d/.test(c) || /^[A-Z]{2,}\d+[A-Z]?$/.test(s) && (c.length > 2 || AIRLINE.has(s.replace(/\d.*/, '').toLowerCase())) ? oneByOne(c) : c.length === 4 ? year(c) : /[a-z]{2}/.test(s) && c.length < 4 ? decimal(c) : spoken(c)));
      else if (c === 's' && out.length && out[out.length - 1].w) out[out.length - 1].w = plural(out[out.length - 1].w);
      else if (/^[A-Za-z']+$/.test(c)) /^[A-Z]+$/.test(c) || c.length === 1 ? spell(c) : push(c.toLowerCase()); else if (SYMBOL[c]) push(SYMBOL[c]);
    }
  }
  function web(s) {
    s = s.replace(/^https?:\/\//i, '').replace(/[\/]$/, '').replace(/^www\./i, '');
    const chunks = s.match(/[A-Za-z]+|\d+|[^A-Za-z\d]/g) || [];
    chunks.forEach((c, k) => {
      if (/^\d+$/.test(c)) push(...(c.length <= 2 ? cardinal(c) : digitsOf(c)));
      else if (c === '.') push('dot'); else if (c === '/') push('slash'); else if (c === '-') push('dash'); else if (c === '@') push('at'); else if (c === '_') push('underscore'); else if (/[a-z]/i.test(c)) {
        const l = c.toLowerCase();
        if (l in PRONOUNCED_TLD || (l.length > 2 && known(l))) push(l); else if (chunks[k - 1] === '.' && l === 'co') push('co'); else if (l.length <= 3 && !/^[^aeiouy][aeiou][^aeiouwyrh]$/.test(l)) spell(l); else push(l);
      }
    });
  }

  for (let i = 0; i < T; i++) {
    const t = toks[i]; let c = t.core; const wholePost = t.post, rate = /^(-?[£$€¥₹][\d.,]+[a-z]{0,2}|[\d.,]*[a-z]{4,})\/([a-z]+\d*|100(?:g|ml|km))$/i.exec(c), per = rate && (PER[rate[2].toLowerCase()] || unit(rate[2])?.[0]); // "£3/kg", "60 miles/hour"
    const rated = per && (/\d/.test(rate[1]) || /\d$/.test(low(i - 1))); if (rated) { toks[i] = { ...t, core: rate[1], post: '!' }; c = rate[1]; }
    const lc = c.toLowerCase(); word = i; let used = 0, dotEaten = false, r;
    if (t.nl) { word = Math.max(0, i - 1); pause('.'); word = i; }
    if (/[(–—]|--/.test(t.pre) || (t.pre === '-' && out.length)) pause(',');
    const next = low(i + 1), prev = low(i - 1), dot = t.post[0] === '.';
    if (/^(-|–|—|--)$/.test(c)) { if (/\d$/.test(prev) && /^\d/.test(next)) push('to'); else pause(','); continue; }

    if (!/[A-Za-z\d\u00C0-\u024F]/.test(c)) {
      if (/^#+$/.test(c)) continue;
      for (const ch of c) if (FRACTION[ch]) push(FRACTION[ch]); else if (SYMBOL[ch]) push(SYMBOL[ch]);
    } else if (/^\+?\d[\d()-]*$/.test(c) && ((/^\+/.test(c) || (c[0] === '0' && c.length >= 3)) || /^\d{3}-\d{3,4}/.test(c)) && phoneRun(i) >= 7) {
      let j = i; // telephone number, possibly over several tokens
      for (; j < T && /^\(?[\d()-]+$/.test(toks[j].core.replace(/^\+/, '')); j++) {
        word = j; if (/^\+/.test(toks[j].core)) push('plus'); push(...digitsOf(toks[j].core, 'oh')); if (toks[j].post) { j++; break; } if (/^\+?\(?\d/.test(low(j + 1))) pause(',');
      }
      used = j - 1 - i;
    } else if ((r = /^(\d+)'(\d+)?$/.exec(c)) && (r[2] || /"/.test(t.post))) push(...cardinal(r[1]), 'foot', ...(r[2] ? cardinal(r[2]) : []));
    else if (/^v\d+(\.\d+)*$/i.test(c)) { push('version'); c.slice(1).split('.').forEach((q, k) => { if (k) push('point'); push(...cardinal(q)); }); }
    else if (/^c#$/i.test(c)) { spell('c'); push('sharp'); }
    else if ((r = /^(\d+)st$/i.exec(c)) && (!/1$/.test(r[1]) || /11$/.test(r[1]))) push(...cardinal(r[1]), 'stone');
    else if ((r = /^(\d{1,2}(?:[:.]\d\d)?)[-–—](\d{1,2}(?:[:.]\d\d)?)(am|pm)$/i.exec(c))) { const h = q => { const [a, b] = q.split(/[:.]/); push(...cardinal(a)); if (b && +b) push(...(+b < 10 ? ['oh', ONES[+b]] : cardinal(b))); }; h(r[1]); push('to'); h(r[2]); spell(r[3]); }
    else if (/^\d+(\.\d+){2,}$/.test(c)) c.split('.').forEach((q, k) => { if (k) push('point'); push(...cardinal(q)); });
    else if ((r = RE.iso.exec(c)) && +r[2] <= 12) dayMonth(r[3], +r[2] - 1, r[1], i);
    else if ((r = RE.date.exec(c)) && (+r[2] <= 12 || +r[1] <= 12)) +r[2] <= 12 ? dayMonth(r[1], +r[2] - 1, r[3], i) : dayMonth(r[2], +r[1] - 1, r[3], i);
    else if ((r = RE.moneyRange.exec(c))) { push(...decimal(r[2]), 'to'); used = money(r[1], r[3], r[4], i); }
    else if ((r = RE.money.exec(c.replace(/^-/, '')))) { if (c[0] === '-') push('minus'); used = money(r[1], r[2], r[3], i); }
    else if ((r = RE.hour.exec(c)) && +r[1] <= 24) { push(...cardinal(r[1])); spell(r[2]); dotEaten = /\./.test(r[2]); }
    else if ((r = RE.time.exec(c)) && +r[1] < 25 && +r[2] < 60 && (c.includes(':') || r[3] || /^[ap]\.?m$/.test(next))) clock(r[1], r[2], r[3], i);
    else if ((r = RE.decade.exec(c)) && (r[1].length === 4 || c.length === 3 || c[0] === "'")) { const o = r[1].length === 2 ? cardinal(r[1]) : year(r[1]); o.push(plural(o.pop())); push(...o); }
    else if ((r = RE.ord.exec(c))) { const abbr = next in MONTH_ABBR && /^[A-Z]/.test(toks[i + 1].core), month = abbr || MONTHS.includes(next) && (!/^(may|march)$/.test(next) || /^M/.test(toks[i + 1].core)); if (month && !t.post && prev !== 'the' || prev in MONTH_ABBR || (MONTHS.includes(prev) && /^[A-Z]/.test(toks[i - 1].core))) push('the'); push(...ordinal(r[1].replace(/,/g, ''))); if (month && !t.post) { word = i + 1; push('of', abbr ? MONTHS[MONTH_ABBR[next]] : next); used = 1; if (abbr && toks[i + 1].post[0] === '.' && i + 2 < T) dotEaten = true; } }
    else if ((r = RE.frac.exec(c)) && +r[2]) {
      const [a, b] = [+r[1], +r[2]];
      if ((a === 24 && b === 7) || (a === 9 && b === 11) || a === b && a !== 10) push(...cardinal(a), ...cardinal(b));
      else if (a > 1 && b === 10) { push(...cardinal(a), 'out', 'of', ...cardinal(b)); }
      else if (a < b && b <= 20) { if (a > 1 || b !== 2) push(...cardinal(a)); const d = b === 2 ? 'half' : b === 4 ? 'quarter' : ordinal(b).join(' '); push(a === 1 ? d : b === 2 ? 'halves' : d + 's'); } else { push(...cardinal(a), b === 10 || b === 100 || b === 5 ? 'out' : 'over'); if (out[out.length - 1].w === 'out') push('of'); push(...cardinal(b)); }
    } else if ((r = RE.range.exec(c)) && (!r[3] || unit(r[3]) || RE.decade.test(r[2] + r[3]))) {
      const yr = r[1].length === 4 && !r[3]; push(...(yr ? year(r[1]) : decimal(r[1])), 'to');
      push(...(r[2].length === 4 && yr ? year(r[2]) : decimal(r[2]))); if (r[3] && unit(r[3])) push(unit(r[3])[1]); else used = numberUnit(i, r[2]);
    } else if (named(i)) push(...oneByOne(c));
    else if (/^[x×]$/i.test(c) && /\d/.test(prev) && /^\d/.test(next)) push('by');
    else if (RE.num.test(c)) {
      const proper = !/^(may|march)$/.test(next) || /^M/.test(toks[i + 1]?.core || ''), mon = !proper ? -1 : MONTHS.indexOf(next) >= 0 ? MONTHS.indexOf(next) : (MONTH_ABBR[next] ?? -1), prevMon = (MONTHS.includes(prev) && /^[A-Z]/.test(toks[i - 1].core)) || prev in MONTH_ABBR;
      if (/^\d{1,2}$/.test(c) && +c >= 1 && +c <= 31 && mon >= 0 && !t.post) { if (prev !== 'the') push('the'); push(...ordinal(c), 'of'); word = i + 1; push(MONTHS[mon]); used = 1; dotEaten = !(MONTHS.includes(next)) && toks[i + 1].post[0] === '.' && i + 2 < T; }
      else if (/^\d{1,2}$/.test(c) && +c >= 1 && +c <= 31 && prevMon) push('the', ...ordinal(c));
      else if (/^\d{4}$/.test(c) && +c >= 1010 && +c < 2100 && !(toks[i + 1] && !GLUED_ONLY.has(next) && unit(toks[i + 1].core)) && !(+c % 100 && +c < 2000 && /^(people|times|words|calories|steps|miles|pounds|users|members|metres|meters)$/.test(next))) push(...year(c));
      else if (/^\d{4}$/.test(c) && i && /^[A-Z]{2,4}$/.test(toks[i - 1].core) && !toks[i - 1].post && !shouting && !unit(toks[i + 1]?.core ?? '')) push(...year(c)); // RTX 4090
      else { push(...decimal(c)); if (MAGWORD.has(next) === false) used = numberUnit(i, c); const u = toks[i + used]; if (used && u.post === '.' && /^(mins?|secs?|hrs?|yrs?|wks?|ft|in|lbs?|oz|yds?|k?m|kg|cm|mm|g)$/i.test(u.core) && /^[a-z]/.test(toks[i + used + 1]?.core ?? '')) dotEaten = true; } // "5 min. walk"
    } else if ((r = RE.numUnit.exec(c)) && (r.u = gluedUnit(r[1], r[2], i))) {
      push(...(r[2] === 'p' && +r[1] >= 200 ? (r[1].length === 3 ? [ONES[+r[1][0]], ...cardinal(r[1].slice(1))] : year(r[1])) : decimal(r[1]))); say(r.u === 'p' ? '^p' : r.u);
    } else if ((r = /^(\d[\d.,]*)-([a-z][a-z/²³]+)$/i.exec(c)) && r[2] !== 'in' && unit(r[2])) { push(...decimal(r[1])); say(unit(r[2])[0]); } // a 5-km run
    else if (/^#\d+$/.test(c)) push('number', ...cardinal(c.slice(1)));
    else if (/^~/.test(c)) { push('about'); toks[i] = { ...t, core: c.slice(1), pre: '', nl: false }; i--; continue; }
    else if (RE.email.test(c) || (RE.url.test(c) && (TLDS.test(c) || /^(https?:|www\.)/i.test(c)))) web(c);
    else if (DOTTED[lc.replace(/\.$/, '')]) { say(DOTTED[lc.replace(/\.$/, '')]); dotEaten = dot; }
    else if (/^(?:[A-Za-z]\.)+[A-Za-z]$/.test(c)) { spell(c); dotEaten = dot; }
    else if (/^[A-Z]$/.test(c) && dot && i + 1 < T && /^[A-Z]/.test(toks[i + 1].core) && c !== 'I') { spell(c); dotEaten = true; } // J. Smith
    else if (lc === 'st' && (dot || /^[A-Z]/.test(c))) { push(i + 1 < T && /^[A-Z]/.test(toks[i + 1].core) && !(t.post.length > 1 || (i > 0 && /^[A-Z]/.test(toks[i - 1].core) && !dot)) ? 'saint' : 'street'); dotEaten = dot; }
    else if (c === 'inc' && dot) { push('including'); dotEaten = true; }
    else if (dot && /^pp?$/.test(c) && /^\d/.test(next)) { push(c === 'p' ? 'page' : 'pages'); dotEaten = true; }
    else if (lc === 'no' && dot && /^\d/.test(next)) { push('number'); dotEaten = true; }
    else if (lc in ABBR && !/^[A-Z]{2,}$/.test(c.replace(/^(ASAP|AKA|BTW)$/, 'x')) && (ABBR[lc][0] !== '*' || (dot && i + 1 < T && starred(lc, c, prev, next, toks[i + 1].core))) && !(lc === 'ms' && c === 'ms')) { push(ABBR[lc].replace('*', '')); dotEaten = dot; }
    else if (/^(ASAP|AKA|BTW)$/.test(c)) push(ABBR[lc]);
    else if (lc in MONTH_ABBR && (/^\d/.test(next) || /\d(st|nd|rd|th)?$/.test(prev)) && /^[A-Z]/.test(c)) { push(MONTHS[MONTH_ABBR[lc]]); dotEaten = dot; }
    else if (lc in DAY_ABBR && (/^\d/.test(next) || (dot && !/^(sun|sat|wed|mon)$/.test(lc))) && /^[A-Z]/.test(c)) { push(DAY_ABBR[lc]); dotEaten = dot; }
    else if (lc === 'am' && /^\d/.test(prev) || lc === 'pm') { spell(lc); }
    else if (c === 'and/or') push('and', 'or');
    else {
      // glued punctuation inside a token: "well—but", "yes...no", "stop,then"
      const parts = c.split(/(\.{2,}|[—–]|[,;:!?"()\[\]{}]+|&|\+|=|@|%|(?<=[a-z])\.(?=[A-Z]))/);
      parts.forEach((q, k) => {
        if (!q) return;
        if (k % 2) { if (SYMBOL[q]) push(SYMBOL[q]); else pause(/[!?]/.test(q) ? q.match(/[!?]/)[0] : /\.{2,}/.test(q) ? '…' : /[;:]/.test(q) ? ';' : q === '.' ? '.' : ','); return; }
        if (/^\d[\d,.]*$/.test(q)) push(...decimal(q.replace(/[,.]$/, ''))); else plain(q.replace(/[^A-Za-z\u00C0-\u024F\d'\-‑/]/g, ' ').trim().split(/\s+/).join('-'), i);
      });
    }

    i += used; word = i; const post = rated ? wholePost : toks[i].post; if (rated) push(/^(a|e|i|o|un|hour)/.test(per) && !/^unit/.test(per) ? 'an' : 'a', per);
    if (post) {
      const last = i === T - 1;
      if (/[!]/.test(post)) pause('!'); else if (/\?/.test(post)) pause('?');
      if (/\?/.test(post)) pause('?');
      else if (/\.\./.test(post)) pause('…');
      else if (/\./.test(post) && (!dotEaten || last)) pause('.');
      else if (/[;:]/.test(post)) pause(';');
      else if (/[,)—–]|-{1,2}$/.test(post)) pause(',');
    }
  }
  function phoneRun(i) { let n = 0; for (let j = i; j < T && /^[+\d()-]+$/.test(toks[j].core); j++) { n += toks[j].core.replace(/\D/g, '').length; if (toks[j].post) break; } return n; }
  return out;
}
const RANK = { ',': 1, ';': 2, '…': 3, '.': 3, '!': 4, '?': 5 };
let known = () => false; // set by the pronunciation module: is this spelling a word it holds?
export const setKnown = f => { known = f; };
