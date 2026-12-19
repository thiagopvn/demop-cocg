// Confere o prazo das cautelas (cobrança, justificativa e prazo longo). Uso: node scripts/testarPrazoCautela.mjs
import assert from 'node:assert/strict';
import { PRAZO_CAUTELA_DIAS, emPrazoLongo, passouDoPrazo, situacaoPrazo } from '../src/utils/cautelaPrazo.js';

const dez = (dia, h = 10, min = 0, s = 0) => new Date(2026, 11, dia, h, min, s);
const c = (extra) => ({ type: 'cautela', status: 'cautelado', date: dez(1), ...extra });
const codigo = (m, agora) => situacaoPrazo(m, agora).codigo;

// Prazo normal: 3 dias
assert.equal(PRAZO_CAUTELA_DIAS, 3);
assert.equal(codigo(c(), dez(4)), 'no_prazo');
assert.equal(codigo(c(), dez(4, 10, 1)), 'atrasada');

// O comentário escrito no atraso segura a cobrança por 5 dias
const justificada = c({ justificativa_atraso: { texto: 'ok', em: dez(6) } });
assert.equal(codigo(justificada, dez(10)), 'justificada');
assert.equal(codigo(justificada, dez(11)), 'atrasada');
assert.equal(situacaoPrazo(justificada, dez(11)).justificativaVencida, true);
// Relógio do aparelho adiantado: a hora do servidor cai um pouco antes do vencimento e mesmo assim vale
assert.equal(codigo(c({ justificativa_atraso: { texto: 'ok', em: dez(4, 9, 51) } }), dez(4, 10, 2)), 'justificada');

// Prazo longo: fora da cobrança até o fim do dia previsto, depois volta sozinha
const ate = dez(20, 23, 59, 59);
const curso = c({ prazo_longo: { motivo: 'Curso', ate } });
assert.equal(codigo(curso, dez(20, 23, 59)), 'prazo_longo');
assert.equal(emPrazoLongo(curso, dez(10)), true);
assert.equal(passouDoPrazo(curso, dez(10)), false, 'comentário durante o prazo longo não é justificativa de atraso');
assert.equal(codigo(curso, dez(21, 0)), 'atrasada');
assert.equal(emPrazoLongo(curso, dez(21, 0)), false);
assert.equal(situacaoPrazo(curso, dez(23)).diasAtraso, 2, 'o atraso conta da data prevista, não dos 3 dias');

// Justificativa escrita antes do prazo longo não segura o atraso de depois dele; a de depois segura
assert.equal(codigo({ ...curso, justificativa_atraso: { texto: 'ok', em: dez(18) } }, dez(21)), 'atrasada');
assert.equal(codigo({ ...curso, justificativa_atraso: { texto: 'ok', em: dez(21) } }, dez(22)), 'justificada');

// Devolvida ou sem data continuam como antes
assert.equal(codigo({ ...curso, status: 'devolvido' }, dez(10)), 'encerrada');
assert.equal(codigo(c({ date: null }), dez(10)), 'no_prazo');

console.log('OK');
