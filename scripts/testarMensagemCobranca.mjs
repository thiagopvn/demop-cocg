// Confere a mensagem de cobrança do WhatsApp. Uso: node scripts/testarMensagemCobranca.mjs
import assert from 'node:assert/strict';
import { mensagensCobranca } from '../src/utils/cobrancaWhatsApp.js';

const as = (h, min = 0) => new Date(2026, 11, 16, h, min);
const c = (user, material, dia, extra) => ({ user, user_name: `Militar ${user}`, material_description: material, quantity: 2, date: new Date(2026, 1, dia), ...extra });
const abertas = [c('a', 'LANTERNA', 20), c('b', 'MACHADO', 5), c('a', 'CAPACETE', 3), c(undefined, 'SEM DONO', 1), c(undefined, 'OUTRO SEM DONO', 1)];

const textos = mensagensCobranca(abertas, as(9));
assert.deepEqual([...textos.keys()], ['a', 'b']);
const a = textos.get('a');
assert.ok(a.startsWith('Bom dia, Militar a.'));
assert.ok(a.includes('1. CAPACETE – 2 un. (cautela de 03/02/2026)\n2. LANTERNA – 2 un. (cautela de 20/02/2026)'), 'todos os materiais, do mais antigo ao mais novo');
assert.ok(!a.includes('MACHADO') && !a.includes('SEM DONO'), 'nunca mistura materiais de outro militar');
assert.ok(a.includes('dos materiais') && textos.get('b').includes('do material relacionado'));

const abre = (h, min) => mensagensCobranca(abertas, as(h, min)).get('b').split(',')[0];
assert.deepEqual([abre(4, 59), abre(5), abre(11, 59), abre(12), abre(17, 59), abre(18)], ['Boa noite', 'Bom dia', 'Bom dia', 'Boa tarde', 'Boa tarde', 'Boa noite']);
assert.ok(mensagensCobranca([c('x', 'CORDA', 1, { date: null, quantity: undefined })], as(9)).get('x').includes('1. CORDA – 1 un.\n'));

console.log(`${a}\n\nOK`);
