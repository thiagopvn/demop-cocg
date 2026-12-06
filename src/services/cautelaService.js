import { arrayUnion, doc, serverTimestamp, Timestamp, updateDoc } from 'firebase/firestore';
import db from '../firebase/db';
import { logAudit } from '../firebase/auditLog';
import { diasDesde } from '../utils/cautelaPrazo';

/**
 * Registra (ou atualiza) o motivo de uma cautela continuar em aberto depois do prazo.
 * Guarda texto, autor e data/hora; a anterior fica no histórico (`justificativas_atraso`).
 * Não altera estoque, status nem assinatura.
 */
export async function salvarJustificativaAtraso({ mov, texto, autor }) {
    const limpo = String(texto || '').trim();
    if (!mov?.id) throw new Error('Cautela inválida.');
    if (limpo.length < 3) throw new Error('Escreva o motivo do atraso.');

    const autorNome = autor?.nome || autor?.username || 'Militar';
    const registro = { texto: limpo, autor_id: autor?.userId || null, autor_nome: autorNome };

    await updateDoc(doc(db, 'movimentacoes', mov.id), {
        justificativa_atraso: { ...registro, em: serverTimestamp() },
        // serverTimestamp não é aceito dentro de arrays: o histórico usa a hora do aparelho
        justificativas_atraso: arrayUnion({ ...registro, em: Timestamp.now() }),
    });

    logAudit({
        action: 'cautela_justificativa',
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
            dias_em_aberto: diasDesde(mov.date),
            justificativa: limpo,
        },
    });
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
