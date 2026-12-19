import { useEffect, useState } from 'react';
import {
    Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
    IconButton, TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { Close, EventOutlined } from '@mui/icons-material';
import useCurrentUser from '../hooks/useCurrentUser';
import { salvarPrazoLongo } from '../services/cautelaService';
import { cautelasPendentesDe } from '../services/chatService';
import { dataParaInput } from '../services/orcamentoService';
import { emPrazoLongo, fmtData, paraData } from '../utils/cautelaPrazo';

/** Mesmo motivo e mesma data: cautelas marcadas juntas. */
const grupoDe = (m) => (m.prazo_longo ? `${m.prazo_longo.motivo}|${paraData(m.prazo_longo.ate)?.getTime()}` : null);

/**
 * Marca cautelas já feitas como de prazo longo (motivo + data prevista): até lá ficam fora da
 * cobrança. Mostra as outras cautelas em aberto do militar, para marcar junto.
 * Montar só na hora de abrir: os campos começam com o que está em `mov`.
 */
export default function PrazoLongoDialog({ mov, onClose, onSalvo }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const usuario = useCurrentUser();
    const [motivo, setMotivo] = useState(mov.prazo_longo?.motivo || '');
    const [ate, setAte] = useState(mov.prazo_longo ? dataParaInput(mov.prazo_longo.ate) : '');
    const [outras, setOutras] = useState(null); // outras cautelas em aberto do militar (null = lendo)
    const [marcadas, setMarcadas] = useState([]);
    const [busy, setBusy] = useState(false);
    const [erro, setErro] = useState('');

    useEffect(() => {
        if (!mov.user) { setOutras([]); return undefined; }
        let ativo = true;
        cautelasPendentesDe(mov.user)
            .then((lista) => {
                if (!ativo) return;
                const resto = lista.filter((m) => m.id !== mov.id);
                setOutras(resto);
                // Já marcadas junto com esta: vêm escolhidas, para adiar todas de uma vez
                setMarcadas(resto.filter((m) => m.prazo_longo && grupoDe(m) === grupoDe(mov)).map((m) => m.id));
            })
            .catch((e) => {
                console.error('Outras cautelas do militar:', e);
                if (ativo) { setOutras([]); setErro('Não foi possível ler as outras cautelas deste militar. Dá para salvar só esta.'); }
            });
        return () => { ativo = false; };
    }, [mov]);

    const hoje = dataParaInput(new Date());
    const dataPassada = Boolean(ate) && ate < hoje;
    const valido = motivo.trim().length >= 3 && ate >= hoje;
    const espera = busy || outras === null; // sem a lista, o mesmo toque valeria para uma ou para várias
    const movs = [mov, ...(outras || []).filter((m) => marcadas.includes(m.id))];
    const comPrazo = mov.prazo_longo ? movs.filter((m) => m.prazo_longo) : [];
    const todas = Boolean(outras?.length) && marcadas.length === outras.length;
    const alternar = (id) => setMarcadas((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));

    const gravar = async (alvo, prazo) => {
        // Sem rede o Firestore não responde nem dá erro: a janela ficaria presa em "salvando"
        if (!navigator.onLine) { setErro('Sem internet: nada foi gravado. Tente de novo quando a conexão voltar.'); return; }
        setBusy(true);
        setErro('');
        try {
            await salvarPrazoLongo({ movs: alvo, prazo, autor: { userId: usuario.userId, nome: usuario.fullName || usuario.username } });
            const quantas = `${alvo.length} ${alvo.length === 1 ? 'cautela' : 'cautelas'}`;
            onSalvo?.(prazo ? `${quantas} fora da cobrança de devolução até ${prazo.ate.split('-').reverse().join('/')}.` : `${quantas} de volta ao prazo normal.`);
            onClose();
        } catch (e) {
            console.error('Prazo longo:', e);
            setBusy(false);
            setErro(e?.code === 'permission-denied'
                ? 'Sem permissão para alterar a cautela. Saia e entre de novo no app e tente outra vez.'
                : 'Não foi possível salvar. Confira a conexão e tente de novo.');
        }
    };

    return (
        <Dialog open onClose={busy ? undefined : onClose} maxWidth="sm" fullWidth fullScreen={isMobile} aria-labelledby="prazo-longo-titulo">
            <DialogTitle component="div" sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, pb: 1.5, borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography id="prazo-longo-titulo" variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25 }}>Prazo longo</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ wordBreak: 'break-word' }}>
                        {[mov.material_description, mov.quantity != null ? `${mov.quantity} un.` : null, mov.user_name].filter(Boolean).join(' · ')}
                    </Typography>
                </Box>
                <IconButton onClick={onClose} disabled={busy} aria-label="Fechar" edge="end" sx={{ mt: -0.5 }}><Close /></IconButton>
            </DialogTitle>

            <DialogContent sx={{ px: { xs: 2, sm: 3 }, pt: '16px !important', pb: 2 }}>
                <Typography variant="body2" sx={{ mb: 2 }}>
                    Para material que vai ficar fora por mais tempo. Até a data abaixo ninguém cobra a devolução. Se não voltar até lá, a cautela entra sozinha nas atrasadas.
                </Typography>
                <Box sx={{ display: 'flex', gap: 2, flexDirection: { xs: 'column', sm: 'row' } }}>
                    <TextField
                        label="Motivo" placeholder="Ex.: nome do curso ou do evento" value={motivo} onChange={(e) => setMotivo(e.target.value)} disabled={busy} fullWidth
                        slotProps={{ htmlInput: { maxLength: 80 } }}
                    />
                    <TextField
                        label="Fica fora até" type="date" value={ate} onChange={(e) => setAte(e.target.value)} disabled={busy}
                        error={dataPassada} helperText={dataPassada ? 'Escolha de hoje em diante.' : undefined}
                        slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: hoje, max: '2099-12-31' } }} sx={{ minWidth: 190 }}
                    />
                </Box>

                {outras === null && <Typography variant="body2" color="text.secondary" sx={{ mt: 2.5 }}>Procurando outras cautelas deste militar...</Typography>}
                {outras?.length > 0 && (
                    <Box sx={{ mt: 2.5 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
                            <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 700 }}>Outras cautelas deste militar: marcar junto?</Typography>
                            <Button size="small" onClick={() => setMarcadas(todas ? [] : outras.map((m) => m.id))} disabled={busy} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>
                                {todas ? 'Desmarcar todas' : 'Marcar todas'}
                            </Button>
                        </Box>
                        {outras.some((m) => m.prazo_longo) && (
                            <Typography variant="body2" color="text.secondary">Só as marcadas mudam. As desmarcadas ficam como estão.</Typography>
                        )}
                        {outras.map((m) => (
                            <FormControlLabel
                                key={m.id}
                                disabled={busy}
                                control={<Checkbox checked={marcadas.includes(m.id)} onChange={() => alternar(m.id)} />}
                                sx={{ display: 'flex', alignItems: 'flex-start', mr: 0, py: 0.25 }}
                                label={(
                                    <Box sx={{ pt: 1 }}>
                                        <Typography variant="body2" sx={{ fontWeight: 600, wordBreak: 'break-word' }}>{m.material_description || '—'}</Typography>
                                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                                            {m.quantity} un. · cautelada em {fmtData(m.date)}{m.prazo_longo ? ` · ${m.prazo_longo.motivo}, até ${fmtData(m.prazo_longo.ate)}` : ''}
                                        </Typography>
                                    </Box>
                                )}
                            />
                        ))}
                    </Box>
                )}

                {erro && <Alert severity="error" role="alert" sx={{ mt: 2 }}>{erro}</Alert>}
            </DialogContent>

            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: '1px solid', borderColor: 'divider', flexWrap: 'wrap', rowGap: 1 }}>
                {comPrazo.length > 0 && (
                    <Button onClick={() => gravar(comPrazo, null)} disabled={espera} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 40, px: 1.5, mr: 'auto' }}>
                        {comPrazo.length > 1 ? `Tirar o prazo das ${comPrazo.length} cautelas` : 'Tirar o prazo longo'}
                    </Button>
                )}
                <Button onClick={onClose} disabled={busy} sx={{ textTransform: 'none', fontWeight: 600, minHeight: 40, px: 1.5 }}>Cancelar</Button>
                <Button
                    variant="contained"
                    disableElevation
                    onClick={() => gravar(movs, { motivo, ate })}
                    disabled={espera || !valido}
                    startIcon={busy ? <CircularProgress size={16} color="inherit" /> : null}
                    sx={{ textTransform: 'none', fontWeight: 700, minHeight: 40 }}
                >
                    {movs.length > 1 ? `Salvar nas ${movs.length} cautelas` : 'Salvar'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/** Botão dos detalhes de uma cautela em aberto, já com a janela. `onSalvo(mensagem)` depois de gravar. */
export function BotaoPrazoLongo({ mov, onSalvo }) {
    const [aberta, setAberta] = useState(null); // a cautela como estava ao abrir
    return (
        <>
            <Button size="small" startIcon={<EventOutlined />} onClick={() => setAberta(mov)} sx={{ textTransform: 'none', fontWeight: 700 }}>
                {emPrazoLongo(mov) ? 'Mudar o prazo longo' : 'Prazo longo'}
            </Button>
            {aberta && <PrazoLongoDialog mov={aberta} onClose={() => setAberta(null)} onSalvo={onSalvo} />}
        </>
    );
}
