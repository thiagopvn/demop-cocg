import { Box, Button, Chip, IconButton, Tooltip, Typography, alpha, useTheme } from '@mui/material';
import { AlarmOn, ErrorOutline, EditNote, HourglassBottom, CheckCircleOutline, NoteAddOutlined } from '@mui/icons-material';
import {
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, fmtData, fmtDataHora, situacaoPrazo,
} from '../../utils/cautelaPrazo';

/** Selo do prazo: "No prazo · 3 dias", "Atrasada · 12 dias", "Justificada · 2d". */
export function PrazoChip({ mov, agora, size = 'small', sx }) {
    const s = situacaoPrazo(mov, agora);
    if (s.codigo === 'encerrada') return null;
    if (s.codigo === 'no_prazo') {
        return (
            <Tooltip title={`Prazo de ${PRAZO_CAUTELA_DIAS} dias: vence em ${fmtData(s.venceEm)}`}>
                <Chip size={size} variant="outlined" icon={<AlarmOn sx={{ fontSize: '1rem !important' }} />} label={`${s.dias} ${s.dias === 1 ? 'dia' : 'dias'}`} sx={{ fontWeight: 700, ...sx }} />
            </Tooltip>
        );
    }
    if (s.codigo === 'justificada') {
        return (
            <Tooltip title={`Justificada em ${fmtDataHora(s.justificadaEm)}. Volta a ficar atrasada em ${fmtData(s.validaAte)} se ninguém atualizar.`}>
                <Chip size={size} color="warning" variant="outlined" icon={<HourglassBottom sx={{ fontSize: '1rem !important' }} />} label={`${s.dias} dias · justificada`} sx={{ fontWeight: 700, ...sx }} />
            </Tooltip>
        );
    }
    return (
        <Tooltip title={s.justificativaVencida ? `A justificativa venceu em ${fmtData(s.validaAte)}. Atualize o motivo ou cobre a devolução.` : `Passou do prazo de ${PRAZO_CAUTELA_DIAS} dias em ${fmtData(s.venceEm)}. Registre o motivo ou cobre a devolução.`}>
            <Chip size={size} color="error" icon={<ErrorOutline sx={{ fontSize: '1rem !important' }} />} label={`${s.dias} dias · atrasada`} sx={{ fontWeight: 700, ...sx }} />
        </Tooltip>
    );
}

/**
 * Coluna "Observação do atraso".
 * Até 7 dias não pede nada; depois mostra o motivo (com autor e data/hora) ou o botão para justificar.
 */
export function JustificativaCelula({ mov, agora, onJustificar, podeEditar = true, compacto = false }) {
    const theme = useTheme();
    const s = situacaoPrazo(mov, agora);

    if (s.codigo === 'encerrada') {
        const j = mov?.justificativa_atraso;
        if (!j?.texto) return <Typography variant="caption" color="text.disabled">—</Typography>;
        return <Typography variant="caption" color="text.secondary" sx={{ display: 'block', whiteSpace: 'normal' }}>{j.texto}</Typography>;
    }

    if (s.codigo === 'no_prazo') {
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, color: 'text.secondary' }}>
                <CheckCircleOutline sx={{ fontSize: 16, color: 'success.main' }} />
                <Typography variant="caption">
                    Dentro do prazo{s.diasRestantes > 0 ? ` · faltam ${s.diasRestantes} ${s.diasRestantes === 1 ? 'dia' : 'dias'}` : ' · vence hoje'}
                </Typography>
            </Box>
        );
    }

    const parar = (e) => e.stopPropagation();
    const j = s.justificativa;
    const vencida = s.codigo === 'atrasada' && s.justificativaVencida;
    const cor = s.codigo === 'justificada' ? theme.palette.warning.main : theme.palette.error.main;

    if (!j) {
        return (
            <Box onClick={parar} sx={{ display: 'flex', flexDirection: compacto ? 'row' : 'column', alignItems: compacto ? 'center' : 'flex-start', gap: 0.75, flexWrap: 'wrap' }}>
                <Typography variant="caption" sx={{ color: 'error.main', fontWeight: 700 }}>
                    Sem justificativa · {s.diasAtraso} {s.diasAtraso === 1 ? 'dia' : 'dias'} além do prazo
                </Typography>
                {podeEditar && onJustificar && (
                    <Button size="small" variant="contained" color="error" disableElevation startIcon={<NoteAddOutlined />} onClick={() => onJustificar(mov)} sx={{ borderRadius: 2, textTransform: 'none', fontWeight: 700, py: 0.25 }}>
                        Justificar
                    </Button>
                )}
            </Box>
        );
    }

    return (
        <Box onClick={parar} sx={{ display: 'flex', gap: 0.75, alignItems: 'flex-start', p: 1, borderRadius: 2, bgcolor: alpha(cor, theme.palette.mode === 'dark' ? 0.12 : 0.06), borderLeft: `3px solid ${cor}`, minWidth: 0 }}>
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="body2" sx={{ fontSize: '0.8rem', lineHeight: 1.35, whiteSpace: 'normal', wordBreak: 'break-word', color: vencida ? 'text.secondary' : 'text.primary', fontStyle: vencida ? 'italic' : 'normal' }}>
                    {j.texto}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25, lineHeight: 1.3 }}>
                    {j.autor_nome || 'Militar'} · {fmtDataHora(s.justificadaEm)}
                </Typography>
                <Typography variant="caption" sx={{ display: 'block', fontWeight: 700, color: vencida ? 'error.main' : 'warning.dark', lineHeight: 1.3 }}>
                    {vencida
                        ? `Venceu ${s.vencidaHa === 0 ? 'hoje' : `há ${s.vencidaHa} ${s.vencidaHa === 1 ? 'dia' : 'dias'}`} · atualize`
                        : `Vale até ${fmtData(s.validaAte)} (${s.diasParaVencer} ${s.diasParaVencer === 1 ? 'dia' : 'dias'})`}
                </Typography>
            </Box>
            {podeEditar && onJustificar && (
                <Tooltip title={vencida ? 'Atualizar o motivo' : 'Atualizar / ver histórico'}>
                    <IconButton size="small" onClick={() => onJustificar(mov)} sx={{ color: vencida ? 'error.main' : 'warning.dark', mt: -0.25 }} aria-label="Atualizar justificativa">
                        <EditNote fontSize="small" />
                    </IconButton>
                </Tooltip>
            )}
        </Box>
    );
}

export const REGRA_PRAZO_TEXTO = `Cautela em aberto há mais de ${PRAZO_CAUTELA_DIAS} dias entra na cobrança. Registre o motivo para justificar: ele vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias e depois precisa ser atualizado.`;
