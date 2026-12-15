import { useEffect, useMemo, useState } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Box, Typography, Button, IconButton, TextField, Alert,
    Autocomplete, CircularProgress, useTheme, useMediaQuery,
} from '@mui/material';
import { Close } from '@mui/icons-material';
import { chaveRg, movimentacoesDoCadastro, passarMovimentacoes } from '../services/cadastroService';

const nomeDe = (u) => [u.posto, u.full_name || u.username].filter(Boolean).join(' ');
const detalheDe = (u) => [u.rg ? `RG ${u.rg}` : null, u.OBM || null, u.ativo === false ? 'inativo' : null].filter(Boolean).join(' · ');
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

/**
 * Passa tudo o que está no nome de um cadastro (cautelas, saídas, histórico) para outro cadastro.
 * Serve para cadastro repetido (antes de excluir o que sobra) e para cautela de cadastro apagado.
 *
 * @param origem    { id, nome, rg } — o cadastro de onde saem os registros (pode não existir mais)
 * @param usuarios  cadastros para escolher o destino
 * @param motivo    texto opcional mostrado no topo (ex.: por que a exclusão foi barrada)
 * @param onFeito   ({ mensagem, total, abertas, destino }) => void
 */
export default function PassarCadastroDialog({ open, onClose, origem, usuarios = [], autor, motivo, onFeito }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const [movs, setMovs] = useState(null);
    const [destino, setDestino] = useState(null);
    const [busy, setBusy] = useState(false);
    const [erro, setErro] = useState(null);

    useEffect(() => {
        if (!open || !origem?.id) return undefined;
        let ativo = true;
        setMovs(null);
        setDestino(null);
        setErro(null);
        movimentacoesDoCadastro(origem.id)
            .then((lista) => { if (ativo) setMovs(lista); })
            .catch((e) => { console.error(e); if (ativo) { setMovs([]); setErro('Não foi possível ler os registros deste cadastro. Confira a conexão.'); } });
        return () => { ativo = false; };
    }, [open, origem?.id]);

    // Cadastros com o mesmo RG primeiro: quase sempre o destino é o outro cadastro do mesmo militar
    const opcoes = useMemo(() => {
        const rg = chaveRg(origem?.rg);
        return usuarios
            .filter((u) => u.id !== origem?.id)
            .map((u) => ({ ...u, mesmoRg: Boolean(rg) && chaveRg(u.rg) === rg }))
            .sort((a, b) => Number(b.mesmoRg) - Number(a.mesmoRg) || nomeDe(a).localeCompare(nomeDe(b), 'pt-BR'));
    }, [usuarios, origem?.id, origem?.rg]);

    const total = movs?.length || 0;
    const abertas = (movs || []).filter((m) => m.status === 'cautelado').length;

    const confirmar = async () => {
        if (!destino || total === 0) return;
        setBusy(true);
        setErro(null);
        try {
            const r = await passarMovimentacoes({ de: { id: origem.id, nome: origem.nome }, para: destino, autor });
            const mensagem = `${plural(r.total, 'registro passado', 'registros passados')} de ${origem.nome || 'cadastro apagado'} para ${nomeDe(destino)}${r.abertas ? ` (${plural(r.abertas, 'cautela em aberto', 'cautelas em aberto')})` : ''}.`;
            setBusy(false);
            onFeito?.({ mensagem, total: r.total, abertas: r.abertas, destino });
            onClose();
        } catch (e) {
            console.error(e);
            setBusy(false);
            setErro(e?.code === 'permission-denied'
                ? 'Sem permissão para alterar esses registros. Saia e entre de novo no app e tente outra vez.'
                : e?.message || 'Não foi possível passar os registros. Confira a conexão e tente de novo.');
        }
    };

    return (
        <Dialog open={open} onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth fullScreen={isMobile} aria-labelledby="passar-cadastro-titulo">
            <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
                        Passar para outro cadastro
                    </Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>
                        {origem?.nome || 'Cadastro apagado'}{origem?.rg ? ` · RG ${origem.rg}` : ''}
                    </Typography>
                </Box>
                <IconButton onClick={onClose} disabled={busy} aria-label="Fechar" edge="end" sx={{ mt: -0.5 }}><Close /></IconButton>
            </DialogTitle>

            <DialogContent sx={{ px: { xs: 2, sm: 3 }, pt: '16px !important', pb: 2 }}>
                {motivo && <Alert severity="warning" sx={{ mb: 2 }}>{motivo}</Alert>}

                {movs === null ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}><CircularProgress size={24} /></Box>
                ) : total === 0 ? (
                    <Typography variant="body2" color="text.secondary">
                        Não há nenhum registro no nome deste cadastro. Não há o que passar.
                    </Typography>
                ) : (
                    <>
                        <Typography variant="body2" sx={{ mb: 2 }}>
                            Este cadastro tem <strong>{plural(total, 'registro', 'registros')}</strong> no nome dele
                            {abertas > 0 ? <>, sendo <strong>{plural(abertas, 'cautela em aberto', 'cautelas em aberto')}</strong></> : ', nenhuma cautela em aberto'}.
                            Escolha o cadastro que fica com eles.
                        </Typography>
                        <Autocomplete
                            options={opcoes}
                            value={destino}
                            onChange={(_, v) => setDestino(v)}
                            disabled={busy}
                            getOptionLabel={(u) => nomeDe(u)}
                            getOptionKey={(u) => u.id}
                            isOptionEqualToValue={(a, b) => a.id === b.id}
                            groupBy={(u) => (u.mesmoRg ? 'Mesmo RG' : 'Outros cadastros')}
                            filterOptions={(lista, { inputValue }) => {
                                const termo = inputValue.trim().toLowerCase();
                                const achados = termo
                                    ? lista.filter((u) => `${nomeDe(u)} ${u.rg || ''} ${u.username || ''} ${u.OBM || ''}`.toLowerCase().includes(termo))
                                    : lista;
                                return achados.slice(0, 60);
                            }}
                            renderOption={(props, u) => {
                                const { key, ...resto } = props;
                                return (
                                    <Box component="li" key={key} {...resto} sx={{ display: 'block !important' }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{nomeDe(u)}</Typography>
                                        <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{detalheDe(u) || '—'}</Typography>
                                    </Box>
                                );
                            }}
                            renderInput={(params) => <TextField {...params} label="Passar para" placeholder="Nome, RG ou OBM" />}
                            noOptionsText="Nenhum cadastro encontrado"
                        />
                        {destino && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, fontVariantNumeric: 'tabular-nums' }}>
                                {detalheDe(destino)}
                            </Typography>
                        )}
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
                            Estoque, datas e assinaturas não mudam: muda só de quem são os registros. A troca fica no histórico de atividades.
                        </Typography>
                    </>
                )}

                {erro && <Alert severity="error" role="alert" sx={{ mt: 2 }}>{erro}</Alert>}
            </DialogContent>

            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: '1px solid', borderColor: 'divider' }}>
                <Button onClick={onClose} disabled={busy} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 40 }}>
                    {total === 0 && movs !== null ? 'Fechar' : 'Cancelar'}
                </Button>
                {total > 0 && (
                    <Button
                        variant="contained"
                        disableElevation
                        onClick={confirmar}
                        disabled={busy || !destino}
                        startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
                        sx={{ textTransform: 'none', fontWeight: 700, minHeight: 40 }}
                    >
                        {destino ? `Passar ${plural(total, 'registro', 'registros')}` : 'Escolha o cadastro'}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}
