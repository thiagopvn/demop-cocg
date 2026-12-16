import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import db from '../firebase/db';
import { paraData } from '../utils/cautelaPrazo';
import { mensagensCobranca } from '../utils/cobrancaWhatsApp';

const porDataDesc = (a, b) => (paraData(b.date)?.getTime() || 0) - (paraData(a.date)?.getTime() || 0);

/** Lê os documentos com a hora estimada dos serverTimestamp pendentes (justificativa recém-salva). */
const mapear = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));

/**
 * Cautelas em aberto (type 'cautela', status 'cautelado'), em tempo real.
 * Usa só igualdade em `status` (índice automático), sem depender de índice composto.
 */
export function useCautelasAbertas() {
    const [estado, setEstado] = useState({ cautelas: [], loading: true, erro: null });

    useEffect(() => {
        const q = query(collection(db, 'movimentacoes'), where('status', '==', 'cautelado'));
        return onSnapshot(
            q,
            (snap) => setEstado({ cautelas: mapear(snap).filter((m) => m.type === 'cautela').sort(porDataDesc), loading: false, erro: null }),
            (erro) => { console.error('Cautelas em aberto:', erro); setEstado((e) => ({ ...e, loading: false, erro })); },
        );
    }, []);

    return estado;
}

/** Materiais em reparo (type 'reparo', status 'emReparo'), em tempo real. */
export function useReparosAbertos() {
    const [estado, setEstado] = useState({ reparos: [], loading: true, erro: null });

    useEffect(() => {
        const q = query(collection(db, 'movimentacoes'), where('status', '==', 'emReparo'));
        return onSnapshot(
            q,
            (snap) => setEstado({ reparos: mapear(snap).filter((m) => m.type === 'reparo').sort(porDataDesc), loading: false, erro: null }),
            (erro) => { console.error('Reparos em aberto:', erro); setEstado((e) => ({ ...e, loading: false, erro })); },
        );
    }, []);

    return estado;
}

/**
 * Mensagem de cobrança do WhatsApp de cada militar (Map id → texto). null enquanto carrega ou se
 * a leitura falhar: sem a lista o botão não aparece, porque conversa vazia quer dizer "não deve nada".
 */
export function useMensagensCobranca() {
    const { cautelas, loading, erro } = useCautelasAbertas();
    const agora = useAgora();
    return useMemo(() => (loading || erro ? null : mensagensCobranca(cautelas, agora)), [cautelas, loading, erro, agora]);
}

/** Atualiza um "agora" de tempos em tempos para os prazos não ficarem parados na tela. */
export function useAgora(intervaloMs = 60000) {
    const [agora, setAgora] = useState(() => new Date());
    useEffect(() => {
        const id = setInterval(() => setAgora(new Date()), intervaloMs);
        return () => clearInterval(id);
    }, [intervaloMs]);
    return agora;
}
