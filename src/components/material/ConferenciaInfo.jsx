import { Box, Typography, useTheme } from '@mui/material';

const DIA_MS = 86400000;
const DIAS_ALERTA = 180; // mais de 6 meses sem conferência

/** Data da última conferência (sem ela, a da última movimentação, como a tela sempre considerou). */
const dataConferencia = (material) =>
    material?.ultima_conferencia?.toDate?.() || material?.ultima_movimentacao?.toDate?.() || null;

const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

const haQuantoTempo = (dias) => {
    if (dias <= 0) return 'hoje';
    if (dias === 1) return 'ontem';
    if (dias < 30) return `há ${dias} dias`;
    if (dias < 365) return `há ${plural(Math.floor(dias / 30), 'mês', 'meses')}`;
    return `há mais de ${plural(Math.floor(dias / 365), 'ano', 'anos')}`;
};

/**
 * Última conferência de um material: quando, há quanto tempo e quem conferiu.
 * `linha` = tudo em uma linha, para caber embaixo da descrição no celular.
 * Passa de 6 meses: o tempo fica em vermelho.
 */
export default function ConferenciaInfo({ material, linha = false, sx }) {
    const theme = useTheme();
    const data = dataConferencia(material);
    const por = material?.conferido_por || null;
    const tom = theme.palette.mode === 'dark' ? 'light' : 'dark';

    if (!data) {
        return (
            <Typography variant="caption" sx={{ display: 'block', color: theme.palette.warning[tom], fontWeight: 600, lineHeight: 1.35, ...sx }}>
                Nunca conferido
            </Typography>
        );
    }

    const dias = Math.floor((Date.now() - data.getTime()) / DIA_MS);
    const antigo = dias > DIAS_ALERTA;
    const dia = data.toLocaleDateString('pt-BR');
    const hora = data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    const corTempo = antigo ? theme.palette.error[tom] : 'text.secondary';

    // Celular: duas linhas curtas embaixo da descrição
    if (linha) {
        return (
            <Box sx={{ color: 'text.secondary', fontSize: '0.75rem', lineHeight: 1.35, fontVariantNumeric: 'tabular-nums', ...sx }}>
                <Box sx={{ whiteSpace: 'nowrap' }}>Conferido em {dia}</Box>
                <Box sx={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    <Box component="span" sx={{ color: corTempo, fontWeight: antigo ? 700 : 400 }}>{haQuantoTempo(dias)}</Box>
                    {por ? ` · ${por}` : ''}
                </Box>
            </Box>
        );
    }

    return (
        <Box sx={{ display: 'inline-flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', gap: 0.125, ...sx }}>
            <Typography variant="body2" sx={{ fontSize: '0.8125rem', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                {dia} <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>{hora}</Box>
            </Typography>
            <Typography variant="caption" sx={{ lineHeight: 1.3, color: corTempo, fontWeight: antigo ? 700 : 400, whiteSpace: 'nowrap' }}>
                {haQuantoTempo(dias)}{antigo ? ' sem conferir' : ''}
            </Typography>
            {por && (
                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.3, maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`Conferido por ${por}`}>
                    por {por}
                </Typography>
            )}
        </Box>
    );
}
