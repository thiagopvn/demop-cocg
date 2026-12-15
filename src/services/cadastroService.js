import { collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import db from '../firebase/db';
import { logAudit } from '../firebase/auditLog';

/**
 * Cadastros de militares: repetidos (mesmo RG ou mesmo usuário) e cautelas que ficaram sem dono.
 *
 * Um cadastro repetido faz a cautela ir para a ficha errada; apagar um cadastro com cautela em
 * aberto deixa a cautela sem dono. `passarMovimentacoes` resolve os dois casos: leva tudo o que
 * está no nome de um cadastro para outro, e só então o cadastro que sobra pode ser excluído.
 */

/** RG só com os dígitos, para "12.345" e "12345" contarem como o mesmo. */
export const chaveRg = (rg) => String(rg ?? '').replace(/\D/g, '');
const chaveUsuario = (username) => String(username ?? '').trim().toLowerCase();

const agrupar = (lista, chaveDe) => {
    const grupos = new Map();
    for (const item of lista) {
        const chave = chaveDe(item);
        if (!chave) continue;
        if (!grupos.has(chave)) grupos.set(chave, []);
        grupos.get(chave).push(item);
    }
    for (const [chave, itens] of grupos) if (itens.length < 2) grupos.delete(chave);
    return grupos;
};
const idsDe = (grupos) => new Set([...grupos.values()].flat().map((u) => u.id));

/**
 * Cadastros que dividem o mesmo RG ou o mesmo nome de usuário.
 * @returns {{ rg: Map<string, object[]>, usuario: Map<string, object[]>, idsRg: Set<string>, idsUsuario: Set<string> }}
 */
export function agruparRepetidos(usuarios = []) {
    const rg = agrupar(usuarios, (u) => chaveRg(u.rg));
    const usuario = agrupar(usuarios, (u) => chaveUsuario(u.username));
    return { rg, usuario, idsRg: idsDe(rg), idsUsuario: idsDe(usuario) };
}

/** Quem já tem este RG (fora o cadastro que está sendo editado). `null` se ninguém. */
export const cadastroComMesmoRg = (usuarios = [], rg, ignorarId) => {
    const chave = chaveRg(rg);
    if (!chave) return null;
    return usuarios.find((u) => u.id !== ignorarId && chaveRg(u.rg) === chave) || null;
};

/** Quantas cautelas em aberto cada cadastro tem (uma leitura só). */
export async function contarCautelasAbertas() {
    const snap = await getDocs(query(collection(db, 'movimentacoes'), where('status', '==', 'cautelado')));
    const porCadastro = new Map();
    snap.forEach((d) => {
        const id = d.data().user;
        if (id) porCadastro.set(id, (porCadastro.get(id) || 0) + 1);
    });
    return porCadastro;
}

/** Tudo o que está no nome de um cadastro (cautelas, saídas, trocas; abertas ou encerradas). */
export async function movimentacoesDoCadastro(cadastroId) {
    if (!cadastroId) return [];
    const snap = await getDocs(query(collection(db, 'movimentacoes'), where('user', '==', cadastroId)));
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

/** Dos ids informados, quais não têm mais cadastro (confere no servidor, um por um). */
export async function cadastrosApagados(ids = []) {
    const unicos = [...new Set(ids.filter(Boolean))];
    const snaps = await Promise.all(unicos.map((id) => getDoc(doc(db, 'users', id))));
    return new Set(unicos.filter((_, i) => !snaps[i].exists()));
}

/** Dos ids informados, quais nunca abriram o app (sem registro de presença). */
export async function cadastrosSemAcesso(ids = []) {
    const unicos = [...new Set(ids.filter(Boolean))];
    const snaps = await Promise.all(unicos.map((id) => getDoc(doc(db, 'presenca', id))));
    return new Set(unicos.filter((_, i) => !snaps[i].exists()));
}

/** Campos de uma movimentação que dizem de quem ela é. */
export const camposDoMilitar = (cadastro) => ({
    user: cadastro.id,
    user_name: cadastro.full_name || cadastro.username || '',
    user_rg: cadastro.rg || null,
    telefone_responsavel: cadastro.telefone || null,
});

const LOTE = 450; // um batch aceita 500 gravações

/**
 * Passa todas as movimentações de um cadastro para outro. Não mexe em estoque, status, datas nem
 * assinatura: só troca de quem são os registros. Cada registro guarda o cadastro anterior, e a
 * troca vai para o log de auditoria.
 *
 * @param de   { id, nome } — o cadastro de origem (pode já ter sido apagado)
 * @param para cadastro de destino (documento de `users` com `id`)
 * @returns {{ total: number, abertas: number }}
 */
export async function passarMovimentacoes({ de, para, autor }) {
    if (!de?.id || !para?.id) throw new Error('Escolha o cadastro de destino.');
    if (de.id === para.id) throw new Error('O destino precisa ser outro cadastro.');

    const movs = await movimentacoesDoCadastro(de.id);
    if (movs.length === 0) return { total: 0, abertas: 0 };

    const campos = {
        ...camposDoMilitar(para),
        cadastro_anterior: de.id,
        cadastro_anterior_nome: de.nome || null,
        cadastro_trocado_em: serverTimestamp(),
        cadastro_trocado_por: autor?.userId || null,
        cadastro_trocado_por_nome: autor?.userName || null,
    };
    for (let i = 0; i < movs.length; i += LOTE) {
        const batch = writeBatch(db);
        movs.slice(i, i + LOTE).forEach((m) => batch.update(doc(db, 'movimentacoes', m.id), campos));
        await batch.commit();
    }

    const abertas = movs.filter((m) => m.status === 'cautelado').length;
    logAudit({
        action: 'cadastro_movimentacoes_passadas',
        userId: autor?.userId || null,
        userName: autor?.userName || null,
        targetCollection: 'users',
        targetId: para.id,
        targetName: campos.user_name,
        details: { de: de.nome || de.id, deId: de.id, para: campos.user_name, paraId: para.id, movimentacoes: movs.length, em_aberto: abertas },
    });
    return { total: movs.length, abertas };
}
