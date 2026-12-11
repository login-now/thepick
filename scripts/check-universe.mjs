import { UNIVERSE } from './universe.js';
import { loadDaily } from '../lib/marketData.js';
const rows = await Promise.all(UNIVERSE.map(async ([code, ko]) => { try { const d = await loadDaily(code); return `${code}\t${ko}\t${d.symbol}\t${d.name}\t${d.candles.length}\t${d.candles.at(-1).date}`; } catch (e) { return `${code}\t${ko}\tFAIL ${e.message}`; } }));
console.log(rows.join('\n'));
