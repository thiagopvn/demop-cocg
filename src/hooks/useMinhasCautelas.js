import { useCallback, useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import db from '../firebase/db';
import { paraData } from '../utils/cautelaPrazo';

const porDataDesc = (a, b) => (paraData(b.date)?.getTime() || 0) - (paraData(a.date)?.getTime() || 0);
const mapear = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) }));

/**
 * O que o militar ainda precisa assinar: cautela em aberto, troca com viatura ou saída
 * (as saídas antigas, sem `subtype`, nunca pediram assinatura). Cautela já devolvida ou
 * transferida sem assinatura não volta a ser cobrada.
 */
export const aguardaAssinatura = (m) => m.signed === false && (
    (m.type === 'cautela' && m.status === 'cautelado')
    || m.type === 'troca'
    || (m.type === 'saída' && Boolean(m.subtype))
);

const VAZIO = { pendentes: [], ativas: [], devolvidas: [], carregando: true, erro: null, semConexao: false };

/**
 * Cautelas do militar logado, em tempo real (vale para todos os papéis):
 *  - pendentes: aguardando a assinatura dele;
 *  - ativas: cautelas em aberto já assinadas (material sob responsabilidade);
 *  - devolvidas: comprovantes de devolução ainda não confirmados.
 *
 * Antes a tela do militar lia isso uma única vez ao abrir: a cautela feita com o app já
 * aberto só aparecia depois de fechar e abrir de novo, e uma falha de leitura virava
 * "tudo em dia". `erro` e `semConexao` existem para a tela nunca afirmar isso sem ter
 * a resposta do servidor.
 */
export default function useMinhasCautelas(userId) {
    const [estado, setEstado] = useState(VAZIO);
    const [tentativa, setTentativa] = useState(0);

    useEffect(() => {
        if (!userId) { setEstado(VAZIO); return undefined; }
        setEstado((e) => ({ ...e, carregando: true, erro: null }));

        const movs = collection(db, 'movimentacoes');
        const falha = (onde) => (erro) => {
            console.error(`Minhas cautelas (${onde}):`, erro);
            setEstado((e) => ({ ...e, carregando: false, erro }));
        };

        const cancelar = [
            // includeMetadataChanges: avisa quando a resposta deixa de vir só da memória do aparelho
            onSnapshot(
                query(movs, where('user', '==', userId), where('signed', '==', false)),
                { includeMetadataChanges: true },
                (snap) => setEstado((e) => ({
                    ...e,
                    pendentes: mapear(snap).filter(aguardaAssinatura).sort(porDataDesc),
                    carregando: false,
                    erro: null,
                    semConexao: snap.metadata.fromCache,
                })),
                falha('pendentes'),
            ),
            onSnapshot(
                query(movs, where('user', '==', userId), where('type', '==', 'cautela'), where('status', '==', 'cautelado'), where('signed', '==', true)),
                (snap) => setEstado((e) => ({ ...e, ativas: mapear(snap).sort(porDataDesc) })),
                falha('ativas'),
            ),
            onSnapshot(
                query(movs, where('user', '==', userId), where('status', 'in', ['devolvido', 'devolvidaDeReparo'])),
                (snap) => setEstado((e) => ({ ...e, devolvidas: mapear(snap).filter((m) => !m.user_acknowledged_return).sort(porDataDesc) })),
                falha('devoluções'),
            ),
        ];
        return () => cancelar.forEach((c) => c());
    }, [userId, tentativa]);

    const tentarDeNovo = useCallback(() => setTentativa((t) => t + 1), []);
    return { ...estado, tentarDeNovo };
}
