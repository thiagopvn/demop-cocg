import { Box, Button, Chip, Tooltip, Typography } from '@mui/material';
import {
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, comentariosDe, fmtData, fmtDataHora, paraData, situacaoPrazo,
} from '../../utils/cautelaPrazo';
import { clamp } from '../pesquisa/PesquisaUi';

const dias = (n) => `${n} ${n === 1 ? 'dia' : 'dias'}`;

/**
 * Há quanto tempo a cautela está em aberto. Dentro do prazo é texto simples;
 * só o que pede atenção (atrasada / justificada) vira selo colorido.
 */
export function PrazoChip({ mov, agora, size = 'small', sx }) {
    const s = situacaoPrazo(mov, agora);
    if (s.codigo === 'encerrada') return null;
    if (s.codigo === 'no_prazo') {
        return (
            <Tooltip title={`Prazo de ${PRAZO_CAUTELA_DIAS} dias: vence em ${fmtData(s.venceEm)}`}>
                <Typography component="span" variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums', ...sx }}>
                    {s.dias === 0 ? 'hoje' : `há ${dias(s.dias)}`}
                </Typography>
            </Tooltip>
        );
    }
    if (s.codigo === 'prazo_longo') {
        return (
            <Tooltip title={`${mov.prazo_longo.motivo}. Fora da cobrança de devolução até ${fmtData(s.venceEm)}.`}>
                <Chip size={size} variant="outlined" label={`${s.dias === 0 ? 'hoje' : dias(s.dias)} · prazo longo`} sx={{ fontWeight: 700, ...sx }} />
            </Tooltip>
        );
    }
    if (s.codigo === 'justificada') {
        return (
            <Tooltip title={`Justificada em ${fmtDataHora(s.justificadaEm)}. Volta a ficar atrasada em ${fmtData(s.validaAte)} se ninguém comentar.`}>
                <Chip size={size} color="warning" variant="outlined" label={`${dias(s.dias)} · justificada`} sx={{ fontWeight: 700, ...sx }} />
            </Tooltip>
        );
    }
    return (
        <Tooltip title={s.justificativaVencida ? `A justificativa venceu em ${fmtData(s.validaAte)}. Comente de novo ou cobre a devolução.` : `${mov.prazo_longo ? 'O prazo longo terminou' : `Passou do prazo de ${PRAZO_CAUTELA_DIAS} dias`} em ${fmtData(s.venceEm)}. Comente o motivo ou cobre a devolução.`}>
            <Chip size={size} color="error" label={`${dias(s.dias)} · atrasada`} sx={{ fontWeight: 700, ...sx }} />
        </Tooltip>
    );
}

const dataCurta = (v) => {
    const d = paraData(v);
    return d ? `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` : '';
};

/**
 * Coluna "Comentários" das listas: o último comentário (autor e hora), quantos há e o botão
 * para comentar. Em cautela fora do prazo, diz se está justificada e até quando; na de prazo
 * longo, o motivo e a data prevista.
 */
export function ComentarioCelula({ mov, agora, onComentar }) {
    const s = situacaoPrazo(mov, agora);
    const lista = comentariosDe(mov);
    const ultimo = lista[0];
    const semJustificativa = s.codigo === 'atrasada';

    // O atraso em si já aparece no selo do prazo; aqui só o que o selo não diz
    const tom = (cor) => (t) => t.palette[cor][t.palette.mode === 'dark' ? 'light' : 'dark'];
    let prazo = null;
    if (s.codigo === 'prazo_longo') prazo = { cor: 'text.secondary', texto: `${mov.prazo_longo.motivo} · até ${fmtData(s.venceEm)}` };
    else if (s.codigo === 'justificada') prazo = { cor: tom('warning'), texto: `Justificada até ${fmtData(s.validaAte)}` };
    else if (semJustificativa && s.justificativaVencida) prazo = { cor: tom('error'), texto: 'A justificativa venceu' };
    else if (semJustificativa && mov.prazo_longo) prazo = { cor: tom('error'), texto: `${mov.prazo_longo.motivo}: o prazo longo terminou em ${fmtData(s.venceEm)}` };

    return (
        <Box onClick={(e) => e.stopPropagation()} sx={{ minWidth: 0, cursor: 'default' }}>
            {ultimo && (
                <>
                    <Typography variant="body2" sx={{ fontSize: '0.8125rem', lineHeight: 1.4, ...clamp(2) }}>{ultimo.texto}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4, fontVariantNumeric: 'tabular-nums' }}>
                        {ultimo.autor_nome || 'Militar'} · {dataCurta(ultimo.em)}{lista.length > 1 ? ` · mais ${lista.length - 1}` : ''}
                    </Typography>
                </>
            )}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                {prazo && <Typography variant="caption" sx={{ color: prazo.cor, fontWeight: 700 }}>{prazo.texto}</Typography>}
                {onComentar && (
                    <Button
                        size="small"
                        color={semJustificativa ? 'error' : 'primary'}
                        variant={semJustificativa ? 'outlined' : 'text'}
                        onClick={() => onComentar(mov)}
                        sx={{ textTransform: 'none', fontWeight: 700, minWidth: 0, py: 0, px: semJustificativa ? 1 : 0.5, ml: semJustificativa ? 0 : -0.5 }}
                    >
                        {semJustificativa ? 'Justificar' : 'Comentar'}
                    </Button>
                )}
            </Box>
        </Box>
    );
}

export const REGRA_PRAZO_TEXTO = `Cautela em aberto há mais de ${PRAZO_CAUTELA_DIAS} dias entra na cobrança. Um comentário escrito depois disso vale como justificativa por ${VALIDADE_JUSTIFICATIVA_DIAS} dias.`;
