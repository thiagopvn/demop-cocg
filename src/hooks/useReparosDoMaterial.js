import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import db from '../firebase/db';
import { ordenarReparos } from '../utils/reparos';

/**
 * Todos os reparos de um material (abertos, retornados e antigos), em tempo real, do mais novo
 * para o mais antigo. Só igualdades na consulta: não depende de índice composto.
 * Sem `materialId` não abre escuta (quem já tem a lista em memória passa `null`).
 */
export default function useReparosDoMaterial(materialId) {
    const [estado, setEstado] = useState({ reparos: [], carregando: Boolean(materialId), erro: null });

    useEffect(() => {
        if (!materialId) {
            setEstado({ reparos: [], carregando: false, erro: null });
            return undefined;
        }
        setEstado({ reparos: [], carregando: true, erro: null });
        const q = query(collection(db, 'movimentacoes'), where('material', '==', materialId), where('type', '==', 'reparo'));
        return onSnapshot(
            q,
            (snap) => setEstado({
                reparos: ordenarReparos(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }))),
                carregando: false,
                erro: null,
            }),
            (erro) => { console.error('Reparos do material:', erro); setEstado({ reparos: [], carregando: false, erro }); },
        );
    }, [materialId]);

    return estado;
}
