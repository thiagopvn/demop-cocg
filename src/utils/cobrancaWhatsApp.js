import { emPrazoLongo, fmtData, paraData } from './cautelaPrazo.js';

const saudacao = (agora) => {
    const h = agora.getHours();
    if (h >= 5 && h < 12) return 'Bom dia';
    return h >= 12 && h < 18 ? 'Boa tarde' : 'Boa noite';
};

const ts = (m) => paraData(m.date)?.getTime() || 0;

const mensagem = (cautelas, agora) => {
    const varios = cautelas.length > 1;
    const nome = String(cautelas[0].user_name || '').trim();
    const itens = [...cautelas].sort((a, b) => ts(a) - ts(b)).map((m, i) => (
        `${i + 1}. ${String(m.material_description || 'Material sem descrição').trim()} – ${m.quantity ?? 1} un.${ts(m) ? ` (cautela de ${fmtData(m.date)})` : ''}`
    ));
    return [
        `${saudacao(agora)}${nome ? `, ${nome}` : ''}.`,
        `Entro em contato, por ordem do Chefe da SOP, para solicitar a devolução ${varios ? 'dos materiais relacionados abaixo, que constam acautelados' : 'do material relacionado abaixo, que consta acautelado'} em seu nome no DEMOP:`,
        itens.join('\n'),
        'Solicito que a devolução seja realizada com a maior brevidade possível. Caso haja algum impedimento, peço a gentileza de responder a esta mensagem informando o motivo e a previsão de devolução.',
        'Agradeço a atenção e permaneço à disposição.',
    ].join('\n\n');
};

/**
 * Cobrança pelo WhatsApp: Map (id do militar → mensagem). Cada mensagem traz TODAS as cautelas
 * em aberto do militar, da mais antiga para a mais nova, menos as de prazo longo (ainda não é
 * hora de devolver). Recebe só cautelas em aberto.
 */
export function mensagensCobranca(cautelasAbertas, agora = new Date()) {
    const porMilitar = new Map();
    for (const m of cautelasAbertas) {
        if (!m.user) continue; // sem dono: juntaria materiais de pessoas diferentes
        if (emPrazoLongo(m, agora)) continue;
        if (porMilitar.has(m.user)) porMilitar.get(m.user).push(m);
        else porMilitar.set(m.user, [m]);
    }
    return new Map([...porMilitar].map(([id, lista]) => [id, mensagem(lista, agora)]));
}
