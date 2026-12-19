import { arrayUnion, deleteField, doc, serverTimestamp, Timestamp, updateDoc, writeBatch } from 'firebase/firestore';
import db from '../firebase/db';
import { logAudit } from '../firebase/auditLog';
import { diasDesde, fmtData, isCautelaAberta, passouDoPrazo } from '../utils/cautelaPrazo';

/**
 * Comenta uma movimentação (qualquer cautela, em qualquer momento). Guarda texto, autor e
 * data/hora em `comentarios` e em `ultimo_comentario`.
 * Se a cautela está fora do prazo, o comentário também vale como justificativa do atraso
 * (`justificativa_atraso`, que segura a cobrança por 5 dias).
 * Não altera estoque, status nem assinatura. Devolve o comentário gravado.
 */
export async function comentarMovimentacao({ mov, texto, autor }) {
    const limpo = String(texto || '').trim();
    if (!mov?.id) throw new Error('Registro inválido.');
    if (limpo.length < 3) throw new Error('Escreva o comentário.');

    const autorNome = autor?.nome || autor?.username || 'Militar';
    const atraso = passouDoPrazo(mov);
    const registro = { texto: limpo, autor_id: autor?.userId || null, autor_nome: autorNome, ...(atraso ? { atraso: true } : {}) };

    await updateDoc(doc(db, 'movimentacoes', mov.id), {
        // serverTimestamp não é aceito dentro de arrays: a lista usa a hora do aparelho
        comentarios: arrayUnion({ ...registro, em: Timestamp.now() }),
        ultimo_comentario: { ...registro, em: serverTimestamp() },
        ...(atraso ? { justificativa_atraso: { texto: limpo, autor_id: registro.autor_id, autor_nome: autorNome, em: serverTimestamp() } } : {}),
    });

    logAudit({
        action: atraso ? 'cautela_justificativa' : 'cautela_comentario',
        userId: autor?.userId || null,
        userName: autorNome,
        targetCollection: 'movimentacoes',
        targetId: mov.id,
        targetName: mov.material_description || '',
        details: {
            material: mov.material_description || '',
            materialId: mov.material || undefined,
            quantidade: mov.quantity,
            militar: mov.user_name || undefined,
            militarId: mov.user || undefined,
            dias_em_aberto: isCautelaAberta(mov) ? diasDesde(mov.date) : undefined,
            justificativa: limpo,
        },
    });

    return { ...registro, em: new Date() };
}

/**
 * Prazo longo (curso, evento, empréstimo de semanas): `prazo` { motivo, ate: 'AAAA-MM-DD' } tira as
 * cautelas da cobrança até o fim desse dia; `prazo` null devolve as cautelas ao prazo normal.
 * Não altera estoque, status nem assinatura.
 */
export async function salvarPrazoLongo({ movs, prazo, autor }) {
    const motivo = String(prazo?.motivo || '').trim();
    const ate = prazo ? new Date(`${prazo.ate}T23:59:59`) : null;
    if (prazo && (motivo.length < 3 || Number.isNaN(ate.getTime()))) throw new Error('Informe o motivo e a data prevista.');

    const autorNome = autor?.nome || autor?.username || 'Militar';
    const prazo_longo = prazo
        ? { motivo, ate: Timestamp.fromDate(ate), autor_id: autor?.userId || null, autor_nome: autorNome, em: serverTimestamp() }
        : deleteField();
    const batch = writeBatch(db);
    movs.forEach((m) => batch.update(doc(db, 'movimentacoes', m.id), { prazo_longo }));
    await batch.commit();

    movs.forEach((mov) => logAudit({
        action: 'cautela_prazo_longo',
        userId: autor?.userId || null,
        userName: autorNome,
        targetCollection: 'movimentacoes',
        targetId: mov.id,
        targetName: mov.material_description || '',
        details: {
            material: mov.material_description || '',
            materialId: mov.material || undefined,
            quantidade: mov.quantity,
            militar: mov.user_name || undefined,
            militarId: mov.user || undefined,
            motivo: motivo || undefined,
            ate: ate ? fmtData(ate) : undefined,
        },
    }));
}

/** Link do chat interno já com o diálogo de cobrança aberto. */
export const linkCobranca = (mov, subtipo = 'devolucao') => (mov?.user ? `/mensagens?com=${mov.user}&cobrar=${subtipo}` : null);

/** wa.me com DDI 55; `texto` opcional pré-preenche a mensagem. */
export function linkWhatsApp(telefone, texto) {
    const numero = String(telefone || '').replace(/\D/g, '');
    if (numero.length < 8) return null;
    const comDdi = numero.startsWith('55') ? numero : `55${numero}`;
    return `https://wa.me/${comDdi}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`;
}
