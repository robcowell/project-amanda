// Shared reading of the build inputs. Work dir holds: cmu.json dia.json brit.json (dump of prepare_g2p.py),
// held.json (words kept out of training and lexicon), net.json (export_model.py), subtlex.json (npm subtlex-word-frequencies).
import fs from 'node:fs';
const US = { OH: 'AA', OQ: 'AO', BA: 'AE', AR: 'EH', HR: 'ER', YU: 'UW', QA: 'AA', SQ: 'EH' };
export const toUS = p => p.map(x => { const b = x.replace(/\d$/, ''); return (US[b] || b) + x.slice(b.length); });
export const bare = p => p.map(x => x.replace(/\d$/, '')).join(' ');
export function load(dir) {
  const J = f => JSON.parse(fs.readFileSync(dir + '/' + f)), cmu = J('cmu.json'), dia = J('dia.json'), brit = J('brit.json'), held = new Set(J('held.json'));
  const freq = [...new Set(J('subtlex.json').map(x => x.word.toLowerCase()))].filter(w => /^[a-z']+$/.test(w) && cmu[w]);
  return { cmu, dia, brit, held, freq, net: fs.existsSync(dir + '/net.json') ? J('net.json') : null };
}
export const okStress = (p, refs) => refs.includes(toUS(p).join(' '));
export const okPhones = (p, refs) => { const b = bare(toUS(p)); return refs.some(r => bare(r.split(' ')) === b); };
