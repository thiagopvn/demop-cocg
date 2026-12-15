/**
 * Reparos de um material.
 *
 * Cada ida ao reparo é UM documento de `movimentacoes` (type 'reparo'), com o seu local, nº SEI,
 * motivo e os seus anexos (PDF/fotos em `anexos[]`). Quando o material volta e depois vai de novo,
 * nasce outro documento, vazio. Para o controle não se perder, as telas mostram os reparos do
 * material ACUMULADOS: o registro aberto e, junto, os anteriores com os documentos de cada um.
 * Nada é copiado de um registro para o outro: o acumulado é montado na leitura, por isso os
 * reparos antigos já entram.
 *
 * Situações:
 *  - 'aberto'   status 'emReparo'
 *  - 'retornou' status 'devolvidaDeReparo' (os mais antigos não têm `returned_date`)
 *  - 'antigo'   registros de 2025 gravados como "em Reparo" (com espaço), sem retorno lançado.
 *               São histórico: não contam como "em reparo agora" nem mexem em estoque.
 */
import { diasDesde, fmtData, paraData } from './cautelaPrazo';

export const REPARO_ABERTO = 'aberto';
export const REPARO_RETORNOU = 'retornou';
export const REPARO_ANTIGO = 'antigo';

export const ehReparo = (m) => m?.type === 'reparo';

export function situacaoReparo(m) {
    if (m?.status === 'emReparo') return REPARO_ABERTO;
    if (m?.status === 'devolvidaDeReparo') return REPARO_RETORNOU;
    return REPARO_ANTIGO;
}

export const ROTULO_SITUACAO = {
    [REPARO_ABERTO]: 'Em reparo',
    [REPARO_RETORNOU]: 'Voltou do reparo',
    [REPARO_ANTIGO]: 'Registro antigo',
};

// "SEI-270087/000578/2022", "SEI 270087/000578/2022", com ou sem espaços
const RE_SEI = /SEI[\s-]*\d{4,6}\s*\/\s*\d{4,6}\s*\/\s*\d{4}/i;

/** Nº SEI do reparo: o campo próprio ou, nos registros antigos, o que foi digitado junto do local/motivo. */
export function seiDoReparo(m) {
    const proprio = String(m?.seiNumber || '').trim();
    if (proprio) return proprio;
    for (const campo of [m?.repairLocation, m?.motivoReparo, m?.observacoes]) {
        const achado = RE_SEI.exec(campo || '');
        if (achado) return achado[0].replace(/\s+/g, '').toUpperCase();
    }
    return '';
}

/** Como o nº SEI aparece na tela ("SEI 270087/..." sem repetir a sigla). */
export const rotuloSei = (sei) => (!sei ? '' : /sei/i.test(sei) ? sei : `SEI ${sei}`);

/** Local do reparo sem o nº SEI que os registros antigos traziam junto ("CSM/SEI-..." vira "CSM"). */
export function localDoReparo(m) {
    const bruto = String(m?.repairLocation || '').trim();
    if (!bruto || m?.seiNumber) return bruto;
    return bruto.replace(RE_SEI, '').replace(/[\s/·,;-]+$/, '').replace(/^[\s/·,;-]+/, '').trim() || bruto;
}

const tempo = (v) => paraData(v)?.getTime() || 0;

/** Do mais novo para o mais antigo. */
export const ordenarReparos = (lista = []) => [...lista].sort((a, b) => tempo(b.date) - tempo(a.date));

/** Agrupa os reparos por material: Map materialId → registros (mais novo primeiro). */
export function reparosPorMaterial(movs = []) {
    const mapa = new Map();
    for (const m of movs) {
        if (!ehReparo(m) || !m.material) continue;
        if (!mapa.has(m.material)) mapa.set(m.material, []);
        mapa.get(m.material).push(m);
    }
    for (const [id, lista] of mapa) mapa.set(id, ordenarReparos(lista));
    return mapa;
}

/** Em que ida ao reparo este registro está (1 = a primeira), entre os reparos do mesmo material. */
export function ordemDoReparo(reparos = [], id) {
    const cronologico = [...reparos].sort((a, b) => tempo(a.date) - tempo(b.date));
    const i = cronologico.findIndex((m) => m.id === id);
    return i < 0 ? 0 : i + 1;
}

const chaveAnexo = (a) => a?.storagePath || a?.id || a?.downloadURL;

/**
 * Anexos acumulados de um material: os do próprio registro e os dos outros reparos, cada grupo
 * no seu registro. Um registro dividido (parte voltou, parte ficou) copia os anexos: o mesmo
 * arquivo não é contado duas vezes.
 *
 * @returns {{ proprios: object[], outros: { mov: object, anexos: object[] }[], total: number }}
 */
export function anexosAcumulados(reparos = [], atualId) {
    const vistos = new Set();
    const semRepetir = (lista) => (Array.isArray(lista) ? lista : []).filter((a) => {
        const k = chaveAnexo(a);
        if (!k || vistos.has(k)) return false;
        vistos.add(k);
        return true;
    });
    const atual = reparos.find((m) => m.id === atualId);
    const proprios = semRepetir(atual?.anexos);
    const outros = ordenarReparos(reparos.filter((m) => m.id !== atualId))
        .map((mov) => ({ mov, anexos: semRepetir(mov.anexos) }))
        .filter((g) => g.anexos.length > 0);
    return { proprios, outros, total: proprios.length + outros.reduce((s, g) => s + g.anexos.length, 0) };
}

/**
 * Período do reparo em palavras.
 * @returns {{ situacao: string, ida: Date|null, volta: Date|null, dias: number|null, frase: string }}
 */
export function periodoReparo(m, agora = new Date()) {
    const situacao = situacaoReparo(m);
    const ida = paraData(m?.date);
    const volta = situacao === REPARO_RETORNOU ? paraData(m?.returned_date) : null;
    const plural = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;
    if (situacao === REPARO_ABERTO) {
        const dias = ida ? diasDesde(ida, agora) : null;
        return { situacao, ida, volta: null, dias, frase: dias === null ? 'Em reparo' : dias === 0 ? 'Em reparo desde hoje' : `Em reparo há ${plural(dias)}` };
    }
    if (situacao === REPARO_RETORNOU) {
        if (!volta) return { situacao, ida, volta: null, dias: null, frase: 'Voltou do reparo (data do retorno não registrada)' };
        const dias = ida ? diasDesde(ida, volta) : null;
        return { situacao, ida, volta, dias, frase: `Voltou em ${fmtData(volta)}${dias === null ? '' : dias === 0 ? ' · no mesmo dia' : ` · ${plural(dias)} fora`}` };
    }
    return { situacao, ida, volta: null, dias: null, frase: 'Registro antigo, sem retorno lançado' };
}

/** Texto para a busca (inclui o SEI tirado do local nos registros antigos). */
export const textoDoReparo = (m) => [m?.material_description, m?.repairLocation, seiDoReparo(m), m?.motivoReparo, m?.sender_name, m?.user_name, m?.categoria, m?.devolvido_por_nome]
    .filter(Boolean).join(' ');
