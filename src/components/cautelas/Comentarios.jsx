import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Box, Button, TextField, Typography } from '@mui/material';
import useCurrentUser from '../../hooks/useCurrentUser';
import { comentarMovimentacao } from '../../services/cautelaService';
import {
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, aplicarComentario, comentariosDe, fmtData, fmtDataHora, situacaoPrazo,
} from '../../utils/cautelaPrazo';

const VISIVEIS = 3;
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/** Frase sobre o prazo, quando a cautela é de prazo longo ou já passou do prazo. */
function avisoPrazo(s, longo) {
    if (s.codigo === 'prazo_longo') {
        return { cor: 'text.primary', texto: `Prazo longo até ${fmtData(s.venceEm)}: ${longo.motivo}. Até lá ninguém cobra a devolução. Marcado por ${longo.autor_nome} em ${fmtData(longo.em)}.` };
    }
    if (s.codigo === 'justificada') {
        return { cor: 'warning.dark', texto: `Fora do prazo, com justificativa válida até ${fmtData(s.validaAte)}. Depois disso volta para a cobrança, a não ser que alguém comente de novo.` };
    }
    if (s.codigo !== 'atrasada') return null;
    if (s.justificativaVencida) {
        return { cor: 'error.main', texto: `A última justificativa venceu ${s.vencidaHa === 0 ? 'hoje' : `há ${plural(s.vencidaHa, 'dia', 'dias')}`}. Um novo comentário vale como justificativa por ${VALIDADE_JUSTIFICATIVA_DIAS} dias.` };
    }
    return { cor: 'error.main', texto: `${longo ? `O prazo longo (${longo.motivo}) terminou em ${fmtData(s.venceEm)}` : `Passou do prazo de ${PRAZO_CAUTELA_DIAS} dias há ${plural(s.diasAtraso, 'dia', 'dias')}`} e ninguém justificou. O comentário vale como justificativa por ${VALIDADE_JUSTIFICATIVA_DIAS} dias.` };
}

/**
 * Comentários de uma cautela: campo para escrever e a lista, do mais recente ao mais antigo.
 * Vale para qualquer cautela, em qualquer momento; fica com nome, data e hora de quem escreveu.
 */
export default function Comentarios({ mov, agora, foco = false, onComentado }) {
    const usuario = useCurrentUser();
    const [texto, setTexto] = useState('');
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState('');
    const [enviados, setEnviados] = useState([]); // gravados nesta abertura (a lista de origem pode não ser em tempo real)
    const [verTodos, setVerTodos] = useState(false);
    const campo = useRef(null);

    useEffect(() => { setTexto(''); setErro(''); setEnviados([]); setVerTodos(false); }, [mov?.id]);

    useEffect(() => {
        if (!foco) return undefined;
        const id = setTimeout(() => { campo.current?.focus(); campo.current?.scrollIntoView({ block: 'center' }); }, 250);
        return () => clearTimeout(id);
    }, [foco, mov?.id]);

    const atual = useMemo(() => enviados.reduce(aplicarComentario, mov), [mov, enviados]);
    const lista = useMemo(() => comentariosDe(atual), [atual]);
    const aviso = avisoPrazo(situacaoPrazo(atual, agora), atual.prazo_longo);
    const valido = texto.trim().length >= 3;

    const enviar = async () => {
        if (!valido || salvando) return;
        setErro('');
        setSalvando(true);
        try {
            const autor = { userId: usuario.userId, nome: usuario.fullName || usuario.username, username: usuario.username };
            const registro = await comentarMovimentacao({ mov: atual, texto, autor });
            setEnviados((l) => [...l, registro]);
            setTexto('');
            onComentado?.(mov, registro);
        } catch (e) {
            console.error('Comentário:', e);
            setErro(e?.code === 'permission-denied' ? 'Sem permissão para comentar. Saia e entre de novo no app e tente outra vez.' : (e?.message || 'Não foi possível salvar o comentário.'));
        } finally {
            setSalvando(false);
        }
    };

    const visiveis = verTodos ? lista : lista.slice(0, VISIVEIS);

    return (
        <Box>
            {aviso && <Typography variant="body2" sx={{ color: aviso.cor, fontWeight: 600, mb: 1.25 }}>{aviso.texto}</Typography>}

            <TextField
                inputRef={campo}
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) enviar(); }}
                placeholder="Escreva um comentário sobre esta cautela..."
                multiline
                minRows={2}
                maxRows={8}
                fullWidth
                size="small"
                disabled={salvando}
                error={Boolean(erro)}
                slotProps={{ htmlInput: { maxLength: 600, 'aria-label': 'Novo comentário' } }}
            />
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mt: 0.75 }}>
                <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 0 }}>
                    Fica com seu nome, data e hora. Toda a equipe do DEMOP vê.
                </Typography>
                <Button variant="contained" disableElevation size="small" onClick={enviar} disabled={!valido || salvando} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>
                    {salvando ? 'Salvando...' : 'Comentar'}
                </Button>
            </Box>
            {erro && <Alert severity="error" sx={{ mt: 1 }}>{erro}</Alert>}

            <Box sx={{ mt: 1.5 }}>
                {lista.length === 0 ? (
                    <Typography variant="body2" color="text.secondary">Nenhum comentário ainda.</Typography>
                ) : visiveis.map((c, i) => (
                    <Box key={`${c.autor_id || ''}-${i}`} sx={{ py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
                        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{c.texto}</Typography>
                        <Typography variant="caption" color="text.secondary">
                            {c.autor_nome || 'Militar'} · {fmtDataHora(c.em)}{c.atraso ? ' · justificativa do atraso' : ''}
                        </Typography>
                    </Box>
                ))}
                {lista.length > VISIVEIS && (
                    <Button size="small" onClick={() => setVerTodos((v) => !v)} sx={{ textTransform: 'none', fontWeight: 700, ml: -0.5 }}>
                        {verTodos ? 'Mostrar só os últimos' : `Ver os ${lista.length} comentários`}
                    </Button>
                )}
            </Box>
        </Box>
    );
}
