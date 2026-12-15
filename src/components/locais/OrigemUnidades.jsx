import { Box, FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, Typography } from '@mui/material';
import { ORIGEM_NOVAS } from '../../services/localizacaoService';

const Opcao = ({ titulo, detalhe }) => (
    <Box sx={{ py: 0.25 }}>
        <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.3 }}>{titulo}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>{detalhe}</Typography>
    </Box>
);

/**
 * "De onde saem as unidades?" — aparece só quando a quantidade a guardar passa do que está
 * sem local. A pessoa escolhe entre tirar de outro local (o estoque não muda) ou dizer que
 * são unidades novas (o estoque sobe). Antes o estoque subia sozinho e era preciso baixar depois.
 *
 * @param plano       resultado de planejarGuarda()
 * @param totalAtual  total de unidades do material hoje
 * @param valor       origem que vale agora: id de um local, ORIGEM_NOVAS ou null (resolverOrigem)
 */
export default function OrigemUnidades({ plano, totalAtual, valor, onChange, disabled = false, sx }) {
    if (!plano || plano.falta === 0) return null;
    const { falta, doSemLocal, fontes } = plano;
    const pergunta = doSemLocal > 0
        ? `${doSemLocal === 1 ? '1 sai' : `${doSemLocal} saem`} das que estão sem local. De onde ${falta === 1 ? 'sai a outra' : `saem as outras ${falta}`}?`
        : `Não há unidade sem local. De onde ${falta === 1 ? 'sai esta unidade' : `saem estas ${falta} unidades`}?`;

    return (
        <FormControl component="fieldset" disabled={disabled} sx={{ display: 'block', ...sx }}>
            <FormLabel component="legend" sx={{ typography: 'body2', fontWeight: 700, color: 'text.primary', mb: 0.25, '&.Mui-focused': { color: 'text.primary' } }}>
                {pergunta}
            </FormLabel>
            <RadioGroup value={valor ?? ''} onChange={(e) => onChange(e.target.value)}>
                {fontes.map((f) => {
                    const basta = f.quantidade >= falta;
                    const resto = f.quantidade - falta;
                    return (
                        <FormControlLabel
                            key={f.local.id}
                            value={f.local.id}
                            disabled={!basta}
                            control={<Radio size="small" />}
                            label={<Opcao titulo={`Tirar de ${f.local.nome}`} detalhe={basta ? `tem ${f.quantidade}; ${resto === 0 ? 'não fica nenhuma lá' : resto === 1 ? 'fica 1 lá' : `ficam ${resto} lá`}` : `tem só ${f.quantidade}, não basta`} />}
                        />
                    );
                })}
                <FormControlLabel
                    value={ORIGEM_NOVAS}
                    control={<Radio size="small" />}
                    label={<Opcao titulo={falta === 1 ? 'É uma unidade nova' : 'São unidades novas'} detalhe={`o total do material passa de ${totalAtual} para ${totalAtual + falta}`} />}
                />
            </RadioGroup>
        </FormControl>
    );
}
