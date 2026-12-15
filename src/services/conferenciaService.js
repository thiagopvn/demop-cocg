import { collection, doc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import db from '../firebase/db';

/**
 * Conferência de material.
 *
 * O material conferido no DEMOP (tela de Material) vale para todo lugar em que ele aparece:
 * além do cadastro (`materials`), as linhas dele nas viaturas (`viatura_materiais`, status
 * `alocado`) recebem a mesma data e o mesmo conferente — é o que a tela da viatura mostra em
 * "Conferência" de cada material.
 *
 * A conferência da viatura inteira (`viaturas.ultima_conferencia`) NÃO é alterada aqui: ela
 * registra que alguém conferiu a viatura toda, pelo ConferenciaViaturaDialog.
 */

const IN_MAX = 30;      // limite do operador `in` do Firestore
const LOTE_MAX = 450;   // um batch aceita 500 gravações

const emBlocos = (lista, tamanho) => {
    const blocos = [];
    for (let i = 0; i < lista.length; i += tamanho) blocos.push(lista.slice(i, i + tamanho));
    return blocos;
};

const camposConferencia = ({ userId, userName }) => ({
    ultima_conferencia: serverTimestamp(),
    conferido_por: userName || null,
    conferido_por_id: userId || null,
});

/** Linhas dos materiais que estão alocadas em viatura. */
async function linhasEmViatura(materialIds) {
    const snaps = await Promise.all(
        emBlocos(materialIds, IN_MAX).map((ids) => getDocs(query(collection(db, 'viatura_materiais'), where('material_id', 'in', ids))))
    );
    return snaps.flatMap((s) => s.docs).filter((d) => d.data().status === 'alocado');
}

async function gravarEmLotes(refs, campos) {
    for (const bloco of emBlocos(refs, LOTE_MAX)) {
        const batch = writeBatch(db);
        bloco.forEach((ref) => batch.update(ref, campos));
        await batch.commit();
    }
}

/**
 * Marca os materiais como conferidos agora, no cadastro e nas viaturas em que estão.
 * Se a parte das viaturas falhar, a conferência do cadastro continua valendo (`falhaViaturas`).
 * @returns {{ materiais: number, emViaturas: number, falhaViaturas: boolean }} quantos cadastros e quantas linhas de viatura foram marcados
 */
export async function conferirMateriais(materialIds, { userId, userName } = {}) {
    const ids = [...new Set((materialIds || []).filter(Boolean))];
    if (ids.length === 0) return { materiais: 0, emViaturas: 0 };
    const campos = camposConferencia({ userId, userName });

    await gravarEmLotes(ids.map((id) => doc(db, 'materials', id)), campos);
    try {
        const emViaturas = await levarConferenciaParaViaturas(ids, { userId, userName });
        return { materiais: ids.length, emViaturas, falhaViaturas: false };
    } catch (erro) {
        console.error('Conferência gravada no cadastro, mas não nas viaturas:', erro);
        return { materiais: ids.length, emViaturas: 0, falhaViaturas: true };
    }
}

/**
 * Só a parte das viaturas — para quem já gravou a conferência no cadastro
 * (o MaterialDialog grava junto com a edição do material).
 * @returns {number} linhas de viatura marcadas
 */
export async function levarConferenciaParaViaturas(materialIds, { userId, userName } = {}) {
    const ids = [...new Set((Array.isArray(materialIds) ? materialIds : [materialIds]).filter(Boolean))];
    if (ids.length === 0) return 0;
    const linhas = await linhasEmViatura(ids);
    if (linhas.length === 0) return 0;
    await gravarEmLotes(linhas.map((d) => d.ref), camposConferencia({ userId, userName }));
    return linhas.length;
}
