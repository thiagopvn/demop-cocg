/**
 * Prazo das cautelas e comentários.
 *
 * Comentários: qualquer cautela pode ser comentada, a qualquer momento (texto, autor, data/hora).
 *
 * Prazo (pedido do DEMOP):
 *  - uma cautela em aberto há mais de 3 dias fica ATRASADA e entra na lista de cobrança;
 *  - um comentário escrito com a cautela atrasada vale como justificativa e a tira da cobrança;
 *  - a justificativa vale 5 dias: passado esse tempo sem novo comentário, a cautela volta a
 *    ficar atrasada, e assim por diante até a devolução;
 *  - PRAZO LONGO (curso, evento, empréstimo de semanas): a cautela já feita é marcada com o motivo
 *    e a data prevista. Até o fim desse dia ninguém cobra; depois ela fica atrasada sozinha.
 *
 * Campos no documento de `movimentacoes`:
 *  - comentarios            [{ texto, autor_id, autor_nome, em, atraso? }] (todos; `atraso` = escrito fora do prazo)
 *  - ultimo_comentario      { texto, autor_id, autor_nome, em, atraso? }   (o mais recente)
 *  - justificativa_atraso   { texto, autor_id, autor_nome, em }            (último escrito fora do prazo: é o que conta os 5 dias)
 *  - justificativas_atraso  [...]  só em registros antigos, de quando só dava para escrever após os 7 dias
 *  - prazo_longo            { motivo, ate, autor_id, autor_nome, em }      (só nas de prazo longo; `ate` = fim do dia previsto)
 */

export const PRAZO_CAUTELA_DIAS = 3;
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

/** Todos os comentários do registro (inclui as justificativas antigas), do mais recente para o mais antigo. */
export const comentariosDe = (m) => {
    const lista = [
        ...(Array.isArray(m?.comentarios) ? m.comentarios : []),
        ...(Array.isArray(m?.justificativas_atraso) ? m.justificativas_atraso : []).map((j) => ({ ...j, atraso: true })),
    ];
    const falta = (c) => c?.texto && !lista.some((j) => j.texto === c.texto && (j.autor_id || '') === (c.autor_id || ''));
    // Documentos em que só o último foi gravado (ou gravação pendente) continuam aparecendo
    if (falta(m?.ultimo_comentario)) lista.push(m.ultimo_comentario);
    if (falta(m?.justificativa_atraso)) lista.push({ ...m.justificativa_atraso, atraso: true });
    return lista.sort((a, b) => (paraData(b.em)?.getTime() || Date.now()) - (paraData(a.em)?.getTime() || Date.now()));
};

/**
 * Devolve o registro com um comentário recém-gravado já aplicado: as telas que leram a lista
 * uma vez (sem tempo real) mostram o comentário sem precisar recarregar.
 */
export const aplicarComentario = (m, c) => {
    const lista = Array.isArray(m?.comentarios) ? m.comentarios : [];
    const t = paraData(c.em)?.getTime() || Date.now();
    const jaTem = lista.some((x) => x.texto === c.texto && (x.autor_id || '') === (c.autor_id || '') && Math.abs((paraData(x.em)?.getTime() || t) - t) < 60000);
    if (jaTem) return m;
    return { ...m, comentarios: [...lista, c], ultimo_comentario: c, ...(c.atraso ? { justificativa_atraso: c } : {}) };
};

/**
 * Situação do prazo de uma cautela.
 * codigo: 'encerrada' | 'no_prazo' | 'prazo_longo' | 'atrasada' | 'justificada'
 * No prazo longo, a data prevista toma o lugar do prazo normal (`venceEm`).
 */
export function situacaoPrazo(m, agora = new Date()) {
    if (!isCautelaAberta(m)) return { codigo: 'encerrada', dias: 0 };
    const inicio = paraData(m.date);
    const longoAte = paraData(m.prazo_longo?.ate);
    if (!inicio && !longoAte) return { codigo: 'no_prazo', dias: 0, diasRestantes: PRAZO_CAUTELA_DIAS };

    const dias = diasDesde(inicio, agora);
    const venceEm = longoAte || new Date(inicio.getTime() + PRAZO_CAUTELA_DIAS * DIA_MS);

    if (agora <= venceEm) {
        return { codigo: longoAte ? 'prazo_longo' : 'no_prazo', dias, venceEm, diasRestantes: Math.max(0, Math.ceil((venceEm - agora) / DIA_MS)) };
    }

    const diasAtraso = Math.max(1, Math.floor((agora - venceEm) / DIA_MS));
    const just = ultimaJustificativa(m);
    // Gravação recém-feita (serverTimestamp ainda pendente) conta como agora
    const justificadaEm = just && (paraData(just.em) || agora);
    // Escrita antes de o prazo longo acabar: era de um atraso anterior, não deste
    if (!just || (longoAte && justificadaEm < venceEm)) return { codigo: 'atrasada', dias, venceEm, diasAtraso, justificativa: null };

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
/** Em prazo longo e ainda dentro da data prevista: existe, mas não se cobra. */
export const emPrazoLongo = (m, agora) => situacaoPrazo(m, agora).codigo === 'prazo_longo';

/** Formatação curta usada nas telas. */
export const fmtData = (v) => { const d = paraData(v); return d ? d.toLocaleDateString('pt-BR') : '—'; };
export const fmtHora = (v) => { const d = paraData(v); return d ? d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''; };
export const fmtDataHora = (v) => { const d = paraData(v); return d ? `${d.toLocaleDateString('pt-BR')} às ${fmtHora(d)}` : '—'; };
export const textoDias = (n) => (n === 0 ? 'hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`);
