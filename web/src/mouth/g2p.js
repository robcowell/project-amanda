// The pronouncer with its shipped data. See g2p-core.js.
import DATA from './g2p-data.js';
import { createG2P } from './g2p-core.js';
const g2p = createG2P(DATA);
/** diaphones: ARPAbet plus OH OQ BA AR HR YU QA SQ, which phones.js turns into British or American */
export const lookup = w => g2p.pron(w);
/** a word's sounds with 'll, 've, 're or 'd added */
export const joined = (p, end) => g2p.joined(p, end);
export const has = w => g2p.has(w);
