/**
 * Prazo das cautelas e validade das justificativas de atraso.
 *
 * Regra (pedido do DEMOP):
 *  - uma cautela em aberto há mais de 7 dias fica ATRASADA e entra na lista de cobrança;
 *  - para tirar da cobrança, um militar do DEMOP registra o motivo (justificativa), que
 *    guarda texto, autor e data/hora;
 *  - a justificativa vale 5 dias: passado esse tempo sem nova atualização, a cautela volta a
 *    ficar atrasada, e assim por diante até a devolução.
 *
 * Campos no documento de `movimentacoes`:
 *  - justificativa_atraso   { texto, autor_id, autor_nome, em }   (a mais recente)
 *  - justificativas_atraso  [{ texto, autor_id, autor_nome, em }] (histórico completo)
 */

export const PRAZO_CAUTELA_DIAS = 7;
export const VALIDADE_JUSTIFICATIVA_DIAS = 5;

const DIA_MS = 86400000;

/** Converte Timestamp do Firestore, {seconds}, Date, número ou string em Date (ou null). */
export const paraData = (v) => {
    if (!v) return null;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
    if (typeof v.toDate === 'function') return v.toDate();
    if (typeof v.seconds === 'number') return new Date(v.seconds * 1000);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
};

export const isCautelaAberta = (m) => m?.type === 'cautela' && m?.status === 'cautelado';

/** Dias inteiros desde a cautela (0 no mesmo dia). */
export const diasDesde = (data, agora = new Date()) => {
    const d = paraData(data);
    return d ? Math.max(0, Math.floor((agora - d) / DIA_MS)) : 0;
};

export const ultimaJustificativa = (m) => (m?.justificativa_atraso?.texto ? m.justificativa_atraso : null);

/** Histórico de justificativas, da mais recente para a mais antiga. */
export const historicoJustificativas = (m) => {
    const lista = Array.isArray(m?.justificativas_atraso) ? [...m.justificativas_atraso] : [];
    const ultima = ultimaJustificativa(m);
    // Documentos em que só a última foi gravada (ou gravação pendente) continuam aparecendo
    if (ultima && !lista.some((j) => j.texto === ultima.texto && (j.autor_id || '') === (ultima.autor_id || ''))) lista.push(ultima);
    return lista.sort((a, b) => (paraData(b.em)?.getTime() || Date.now()) - (paraData(a.em)?.getTime() || Date.now()));
};

/**
 * Situação do prazo de uma cautela.
 * codigo: 'encerrada' | 'no_prazo' | 'atrasada' | 'justificada'
 */
export function situacaoPrazo(m, agora = new Date()) {
    if (!isCautelaAberta(m)) return { codigo: 'encerrada', dias: 0 };
    const inicio = paraData(m.date);
    if (!inicio) return { codigo: 'no_prazo', dias: 0, diasRestantes: PRAZO_CAUTELA_DIAS };

    const decorrido = agora - inicio;
    const dias = Math.max(0, Math.floor(decorrido / DIA_MS));
    const venceEm = new Date(inicio.getTime() + PRAZO_CAUTELA_DIAS * DIA_MS);

    if (decorrido <= PRAZO_CAUTELA_DIAS * DIA_MS) {
        return { codigo: 'no_prazo', dias, venceEm, diasRestantes: Math.max(0, Math.ceil((venceEm - agora) / DIA_MS)) };
    }

    const diasAtraso = Math.max(1, Math.floor((agora - venceEm) / DIA_MS));
    const just = ultimaJustificativa(m);
    if (!just) return { codigo: 'atrasada', dias, venceEm, diasAtraso, justificativa: null };

    // Gravação recém-feita (serverTimestamp ainda pendente) conta como agora
    const justificadaEm = paraData(just.em) || agora;
    const validaAte = new Date(justificadaEm.getTime() + VALIDADE_JUSTIFICATIVA_DIAS * DIA_MS);
    if (agora < validaAte) {
        return {
            codigo: 'justificada', dias, venceEm, diasAtraso, justificativa: just, justificadaEm, validaAte,
            diasParaVencer: Math.max(1, Math.ceil((validaAte - agora) / DIA_MS)),
        };
    }
    return {
        codigo: 'atrasada', dias, venceEm, diasAtraso, justificativa: just, justificadaEm, validaAte,
        justificativaVencida: true, vencidaHa: Math.max(0, Math.floor((agora - validaAte) / DIA_MS)),
    };
}

export const precisaJustificativa = (m, agora) => situacaoPrazo(m, agora).codigo === 'atrasada';
export const passouDoPrazo = (m, agora) => ['atrasada', 'justificada'].includes(situacaoPrazo(m, agora).codigo);

/** Formatação curta usada nas telas. */
export const fmtData = (v) => { const d = paraData(v); return d ? d.toLocaleDateString('pt-BR') : '—'; };
export const fmtHora = (v) => { const d = paraData(v); return d ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; };
export const fmtDataHora = (v) => { const d = paraData(v); return d ? `${d.toLocaleDateString('pt-BR')} às ${fmtHora(d)}` : '—'; };
export const textoDias = (n) => (n === 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`);
