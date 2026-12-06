import { useEffect, useState } from 'react';
import { collection, getDocs, orderBy, query } from 'firebase/firestore';
import db from '../firebase/db';

/**
 * Listas usadas pela Central de Pesquisa (militares e viaturas).
 * Ficam em cache enquanto o app está aberto: ir e voltar entre as telas da pesquisa
 * não baixa tudo de novo. `recarregar()` força uma nova leitura.
 */
const cache = { usuarios: null, viaturas: null };
const pendente = { usuarios: null, viaturas: null };

const carregadores = {
    usuarios: async () => {
        const snap = await getDocs(query(collection(db, 'users'), orderBy('full_name_lower')));
        return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    },
    viaturas: async () => {
        const snap = await getDocs(collection(db, 'viaturas'));
        return snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .sort((a, b) => String(a.prefixo || a.description || '').localeCompare(String(b.prefixo || b.description || ''), 'pt-BR', { numeric: true }));
    },
};

function useLista(chave) {
    const [estado, setEstado] = useState(() => ({ itens: cache[chave] || [], loading: !cache[chave], erro: null }));
    const [versao, setVersao] = useState(0);

    useEffect(() => {
        let ativo = true;
        if (cache[chave] && versao === 0) return undefined;
        if (!pendente[chave] || versao > 0) pendente[chave] = carregadores[chave]();
        const promessa = pendente[chave];
        setEstado((e) => ({ ...e, loading: true }));
        promessa
            .then((itens) => { cache[chave] = itens; if (ativo) setEstado({ itens, loading: false, erro: null }); })
            .catch((erro) => { console.error(`Lista ${chave}:`, erro); pendente[chave] = null; if (ativo) setEstado((e) => ({ ...e, loading: false, erro })); });
        return () => { ativo = false; };
    }, [chave, versao]);

    return { ...estado, recarregar: () => setVersao((v) => v + 1) };
}

export const useUsuariosPesquisa = () => useLista('usuarios');
export const useViaturasPesquisa = () => useLista('viaturas');

export const nomeViatura = (v) => {
    if (!v) return '';
    const pref = v.prefixo || '';
    const desc = v.description || '';
    if (pref && desc && !desc.toUpperCase().includes(pref.toUpperCase())) return `${pref} - ${desc}`;
    return desc || pref;
};
