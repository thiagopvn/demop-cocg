import { useEffect, useState } from 'react';
import {
    Dialog, DialogTitle, DialogContent, DialogActions, Button, TextField, Box, Typography, Alert, IconButton,
    alpha, useMediaQuery, useTheme,
} from '@mui/material';
import { Close, NoteAddOutlined, PersonOutline, Inventory2Outlined, HistoryOutlined } from '@mui/icons-material';
import { salvarJustificativaAtraso } from '../../services/cautelaService';
import {
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, fmtData, fmtDataHora, historicoJustificativas, situacaoPrazo,
} from '../../utils/cautelaPrazo';
import { PrazoChip } from './PrazoCautela';

/**
 * Registrar o motivo de uma cautela estar há mais de 7 dias em aberto.
 * Grava texto + quem escreveu + data/hora; o histórico de motivos anteriores aparece abaixo.
 */
export default function JustificativaAtrasoDialog({ open, onClose, mov, autor, onSalvo }) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    const [texto, setTexto] = useState('');
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState('');

    useEffect(() => {
        if (open) { setTexto(''); setErro(''); setSalvando(false); }
    }, [open, mov?.id]);

    if (!mov) return null;
    const s = situacaoPrazo(mov);
    const historico = historicoJustificativas(mov);

    const salvar = async () => {
        setErro('');
        if (texto.trim().length < 3) { setErro('Escreva o motivo do atraso.'); return; }
        setSalvando(true);
        try {
            await salvarJustificativaAtraso({ mov, texto, autor });
            onSalvo?.();
            onClose();
        } catch (e) {
            console.error('Justificativa de atraso:', e);
            setErro(e?.code === 'permission-denied' ? 'Sem permissão. Saia e entre de novo no app e tente outra vez.' : (e?.message || 'Não foi possível salvar.'));
        } finally {
            setSalvando(false);
        }
    };

    return (
        <Dialog open={open} onClose={salvando ? undefined : onClose} fullWidth maxWidth="sm" fullScreen={fullScreen} PaperProps={{ sx: { borderRadius: fullScreen ? 0 : 3 } }}>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.25, pr: 6 }}>
                <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(theme.palette.warning.main, 0.15), color: 'warning.dark' }}>
                    <NoteAddOutlined fontSize="small" />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.2 }}>Motivo do atraso</Typography>
                    <Typography variant="caption" color="text.secondary">Fica registrado com seu nome, data e hora</Typography>
                </Box>
                <IconButton onClick={onClose} disabled={salvando} aria-label="Fechar" sx={{ position: 'absolute', right: 12, top: 12 }}><Close /></IconButton>
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                <Box sx={{ p: 1.5, borderRadius: 2, border: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Inventory2Outlined fontSize="small" color="action" />
                        <Typography variant="subtitle2" sx={{ fontWeight: 800, flex: 1, minWidth: 0 }}>{mov.material_description} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 600 }}>· {mov.quantity} un.</Box></Typography>
                        <PrazoChip mov={mov} />
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <PersonOutline fontSize="small" color="action" />
                        <Typography variant="body2">{mov.user_name || '—'}</Typography>
                    </Box>
                    <Typography variant="caption" color="text.secondary">
                        Cautelada em {fmtData(mov.date)} · prazo de {PRAZO_CAUTELA_DIAS} dias venceu em {fmtData(s.venceEm)}
                    </Typography>
                </Box>

                <TextField
                    label="Por que a cautela ainda está em aberto?"
                    placeholder="Ex.: material em uso na operação X até 10/12; militar de férias, devolve no retorno..."
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    multiline
                    minRows={3}
                    maxRows={8}
                    fullWidth
                    autoFocus
                    disabled={salvando}
                    inputProps={{ maxLength: 600 }}
                    helperText={`${texto.trim().length}/600 · a justificativa vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias; depois a cautela volta para a cobrança`}
                    onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) salvar(); }}
                />

                {erro && <Alert severity="error" sx={{ borderRadius: 2 }}>{erro}</Alert>}

                {historico.length > 0 && (
                    <Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
                            <HistoryOutlined fontSize="small" color="action" />
                            <Typography variant="subtitle2" sx={{ fontWeight: 800 }}>Justificativas anteriores ({historico.length})</Typography>
                        </Box>
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxHeight: 260, overflowY: 'auto', pr: 0.5 }}>
                            {historico.map((j, i) => (
                                <Box key={`${j.autor_id || ''}-${i}`} sx={{ pl: 1.5, borderLeft: `3px solid ${i === 0 ? theme.palette.warning.main : alpha(theme.palette.text.primary, 0.15)}` }}>
                                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{j.texto}</Typography>
                                    <Typography variant="caption" color="text.secondary">{j.autor_nome || 'Militar'} · {fmtDataHora(j.em)}</Typography>
                                </Box>
                            ))}
                        </Box>
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button onClick={onClose} disabled={salvando} sx={{ textTransform: 'none', fontWeight: 700 }}>Cancelar</Button>
                <Button onClick={salvar} variant="contained" disabled={salvando || texto.trim().length < 3} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                    {salvando ? 'Salvando...' : 'Salvar justificativa'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
