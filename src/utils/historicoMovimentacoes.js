import { comentariosDe, paraData } from './cautelaPrazo';

/**
 * Transforma documentos de `movimentacoes` em eventos "quem fez o quê, quando"
 * para o Histórico de movimentações (admingeral).
 *
 * Um mesmo documento pode gerar vários eventos:
 *  - registro (cautela, entrada, saída, reparo, troca) por `sender`
 *  - devolução / retorno de reparo por `devolvido_por` (gravado desde dez/2026; antes fica "não registrado")
 *  - transferência entre militares (feita pelos próprios militares no app)
 *  - mudança de tipo por `transferred_by`
 *  - comentários (e justificativas de atraso) por `autor_id`
 */
export const ACOES = {
    cautela: { label: 'Cautela', grupo: 'cautela' },
    entrada: { label: 'Entrada', grupo: 'entrada' },
    'saída': { label: 'Saída', grupo: 'saida' },
    reparo: { label: 'Envio para reparo', grupo: 'reparo' },
    troca: { label: 'Troca com viatura', grupo: 'troca' },
    devolucao: { label: 'Devolução', grupo: 'devolucao' },
    retorno_reparo: { label: 'Retorno de reparo', grupo: 'reparo' },
    transferencia: { label: 'Transferência entre militares', grupo: 'cautela' },
    mudanca_tipo: { label: 'Mudança de tipo', grupo: 'outros' },
    justificativa: { label: 'Justificativa de atraso', grupo: 'justificativa' },
    comentario: { label: 'Comentário', grupo: 'justificativa' },
};

export const GRUPOS = [
    { valor: 'todos', label: 'Tudo' },
    { valor: 'cautela', label: 'Cautelas', cor: 'primary' },
    { valor: 'devolucao', label: 'Devoluções', cor: 'success' },
    { valor: 'entrada', label: 'Entradas', cor: 'info' },
    { valor: 'saida', label: 'Saídas', cor: 'secondary' },
    { valor: 'reparo', label: 'Reparo', cor: 'warning' },
    { valor: 'troca', label: 'Trocas', cor: 'secondary' },
    { valor: 'justificativa', label: 'Comentários', cor: 'warning' },
    { valor: 'outros', label: 'Outros', cor: 'primary' },
];

const un = (q) => (q != null && q !== '' ? `${q} un. de ` : '');

export function eventosDaMovimentacao(m) {
    const out = [];
    const base = { mov: m, material: m.material_description || '—', quantidade: m.quantity };

    // 1) Registro
    const d = paraData(m.date);
    if (d) {
        let frase;
        switch (m.type) {
            case 'cautela': frase = `cautelou ${un(m.quantity)}${base.material} para ${m.user_name || 'militar não informado'}`; break;
            case 'entrada': frase = `registrou entrada de ${un(m.quantity)}${base.material}`; break;
            case 'saída': frase = m.subtype === 'viatura'
                ? `enviou ${un(m.quantity)}${base.material} para a viatura ${m.viatura_description || '—'}`
                : `registrou saída por consumo de ${un(m.quantity)}${base.material}${m.user_name ? ` (${m.user_name})` : ''}`; break;
            case 'reparo': frase = `enviou ${un(m.quantity)}${base.material} para reparo${m.repairLocation ? ` em ${m.repairLocation}` : ''}${m.seiNumber ? ` (SEI ${m.seiNumber})` : ''}`; break;
            case 'troca': frase = `registrou troca com a viatura ${m.viatura_description || '—'}: ${un(m.quantity)}${base.material}${m.user_name ? ` (${m.user_name})` : ''}`; break;
            default: frase = `registrou ${m.type || 'movimentação'} de ${un(m.quantity)}${base.material}`;
        }
        // Tipo original (antes da "mudança de tipo") quando houver
        const tipoRegistro = m.original_type || m.type;
        out.push({ ...base, id: `${m.id}:reg`, acao: ACOES[tipoRegistro] ? tipoRegistro : 'cautela', data: d, autorId: m.sender || null, autorNome: m.sender_name || null, frase });
    }

    // 2) Encerramento
    const r = paraData(m.returned_date);
    if (r) {
        if (m.status === 'transferido') {
            out.push({ ...base, id: `${m.id}:transf`, acao: 'transferencia', data: r, autorId: m.user || null, autorNome: m.user_name || null, porMilitar: true, frase: `transferiu a cautela de ${un(m.quantity)}${base.material} para ${m.transferido_para_nome || 'outro militar'}` });
        } else if (m.status === 'devolvido' || m.status === 'devolvidaDeReparo') {
            const deReparo = m.status === 'devolvidaDeReparo';
            out.push({
                ...base, id: `${m.id}:dev`, acao: deReparo ? 'retorno_reparo' : 'devolucao', data: r,
                autorId: m.devolvido_por || null, autorNome: m.devolvido_por_nome || null,
                frase: deReparo ? `registrou o retorno do reparo de ${un(m.quantity)}${base.material}` : `recebeu a devolução de ${un(m.quantity)}${base.material} de ${m.user_name || 'militar'}`,
            });
        }
    }

    // 3) Mudança de tipo
    const t = paraData(m.transferred_at);
    if (t && m.original_type) {
        out.push({ ...base, id: `${m.id}:tipo`, acao: 'mudanca_tipo', data: t, autorId: m.transferred_by || null, autorNome: m.transferred_by_name || null, frase: `mudou ${base.material} de ${ACOES[m.original_type]?.label || m.original_type} para ${ACOES[m.type]?.label || m.type}` });
    }

    // 4) Comentários (os escritos fora do prazo são justificativas de atraso)
    comentariosDe(m).forEach((j, i) => {
        const dj = paraData(j.em);
        if (!dj) return;
        out.push({ ...base, id: `${m.id}:coment:${i}`, acao: j.atraso ? 'justificativa' : 'comentario', data: dj, autorId: j.autor_id || null, autorNome: j.autor_nome || null, texto: j.texto, frase: `${j.atraso ? 'justificou o atraso da' : 'comentou a'} cautela de ${base.material} (${m.user_name || '—'})` });
    });

    return out;
}

export const chaveAutor = (ev) => ev.autorId || (ev.autorNome ? `nome:${ev.autorNome}` : 'desconhecido');
