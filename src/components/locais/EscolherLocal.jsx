import { useEffect, useMemo, useState } from 'react';
import { Box, ButtonBase, Typography, useTheme } from '@mui/material';
import { formatarNumero } from '../../services/localizacaoService';
import { FiltroPilulas } from '../pesquisa/PesquisaUi';

const OUTROS = '__outros';

/**
 * Escolha de um local em dois toques: o tipo (Prateleiras, Box, Gavetas...) e o número.
 * No celular é bem mais rápido do que digitar numa lista com dezenas de locais.
 *
 * @param locais       todos os locais (useLocaisArmazenamento)
 * @param tipos        tipos presentes (useLocaisArmazenamento)
 * @param valor        local escolhido (ou null)
 * @param onChange     (local) => void
 * @param quantidades  Map local_id -> unidades DESTE material no local (mostra onde ele já está)
 * @param excluirId    local que não pode ser escolhido (ex.: a origem, ao mover)
 * @param aoEscolherTipo  (tipoKey) => void — opcional (filtros): mostra a opção "Qualquer" do tipo aberto
 * @param tipoMarcado     tipo escolhido por "Qualquer" (para marcar a opção)
 */
export default function EscolherLocal({ locais = [], tipos = [], valor, onChange, quantidades, excluirId, disabled = false, rotulo = 'Local', aoEscolherTipo, tipoMarcado }) {
    const theme = useTheme();
    const tom = theme.palette.mode === 'dark' ? 'light' : 'dark';

    // Tipos com um único local (CSM, Gaiola do compressor...) ficam juntos em "Outros"
    const grupos = useMemo(() => {
        const porTipo = new Map();
        for (const l of locais) {
            if (l.id === excluirId) continue;
            const k = l.tipo || OUTROS;
            if (!porTipo.has(k)) porTipo.set(k, []);
            porTipo.get(k).push(l);
        }
        const out = [];
        const outros = [];
        for (const t of tipos) {
            const itens = porTipo.get(t.key) || [];
            porTipo.delete(t.key);
            if (itens.length > 1) out.push({ key: t.key, label: t.plural || t.label, itens });
            else outros.push(...itens);
        }
        for (const itens of porTipo.values()) outros.push(...itens);
        if (outros.length) out.push({ key: OUTROS, label: out.length ? 'Outros' : 'Locais', itens: outros });
        return out;
    }, [locais, tipos, excluirId]);

    const grupoDe = (localId) => grupos.find((g) => g.itens.some((l) => l.id === localId))?.key;
    const [aba, setAba] = useState(null);

    // Abre no tipo do local escolhido; sem escolha, no tipo em que o material já tem mais unidades
    useEffect(() => {
        if (valor?.id) {
            const g = grupoDe(valor.id);
            if (g) setAba(g);
            return;
        }
        if (tipoMarcado && grupos.some((g) => g.key === tipoMarcado)) { setAba(tipoMarcado); return; }
        setAba((atual) => {
            if (atual && grupos.some((g) => g.key === atual)) return atual;
            let melhor = null;
            let max = 0;
            for (const g of grupos) {
                const n = g.itens.reduce((acc, l) => acc + (quantidades?.get(l.id) || 0), 0);
                if (n > max) { max = n; melhor = g.key; }
            }
            return melhor || grupos[0]?.key || null;
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [valor?.id, grupos, tipoMarcado]);

    const grupo = grupos.find((g) => g.key === aba) || grupos[0];
    if (!grupo) return null;

    const estiloOpcao = (escolhido, largo) => ({
        minWidth: largo ? 0 : 56, minHeight: 48, px: largo ? 1.5 : 0.5, py: 0.5,
        display: 'flex', flexDirection: 'column', justifyContent: 'center', borderRadius: 1,
        border: '1px solid', borderColor: escolhido ? 'primary.main' : 'divider',
        bgcolor: escolhido ? 'primary.main' : 'background.paper',
        color: escolhido ? 'primary.contrastText' : 'text.primary',
        transition: 'background-color 0.12s ease, border-color 0.12s ease',
        '&:hover': { borderColor: escolhido ? 'primary.main' : 'text.secondary' },
        '&.Mui-focusVisible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        '&.Mui-disabled': { opacity: 0.5 },
    });
    const qualquer = aoEscolherTipo && grupo.key !== OUTROS;

    return (
        <Box>
            {grupos.length > 1 && (
                <FiltroPilulas
                    rotulo={`Tipo de ${rotulo.toLowerCase()}`}
                    valor={grupo.key}
                    onChange={setAba}
                    opcoes={grupos.map((g) => ({ valor: g.key, label: g.label }))}
                    sx={{ mb: 1 }}
                />
            )}
            <Box role="radiogroup" aria-label={rotulo} sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                {qualquer && (
                    <ButtonBase
                        role="radio"
                        aria-checked={tipoMarcado === grupo.key}
                        aria-label={`Qualquer local em ${grupo.label}`}
                        disabled={disabled}
                        onClick={() => aoEscolherTipo(grupo.key)}
                        sx={estiloOpcao(tipoMarcado === grupo.key, true)}
                    >
                        <Typography component="span" sx={{ fontSize: '0.875rem', fontWeight: 700, lineHeight: 1.2 }}>Qualquer</Typography>
                    </ButtonBase>
                )}
                {grupo.itens.map((l) => {
                    const escolhido = valor?.id === l.id;
                    const temNumero = Number.isFinite(Number(l.numero)) && grupo.key !== OUTROS;
                    const aqui = quantidades?.get(l.id) || 0;
                    return (
                        <ButtonBase
                            key={l.id}
                            role="radio"
                            aria-checked={escolhido}
                            aria-label={`${l.nome}${aqui > 0 ? `, já tem ${aqui}` : ''}${l.inoperantes ? ', local de inoperantes' : ''}`}
                            disabled={disabled}
                            onClick={() => onChange(escolhido ? null : l)}
                            sx={estiloOpcao(escolhido, !temNumero)}
                        >
                            <Typography component="span" sx={{ fontSize: temNumero ? '1rem' : '0.875rem', fontWeight: 700, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums' }}>
                                {temNumero ? formatarNumero(l.numero) : l.nome}
                            </Typography>
                            {(aqui > 0 || l.inoperantes) && (
                                <Typography component="span" sx={{ fontSize: '0.6875rem', lineHeight: 1.2, fontWeight: 600, color: escolhido ? 'inherit' : l.inoperantes ? theme.palette.error[tom] : 'text.secondary' }}>
                                    {l.inoperantes ? 'inop.' : ''}{l.inoperantes && aqui > 0 ? ' · ' : ''}{aqui > 0 ? `tem ${aqui}` : ''}
                                </Typography>
                            )}
                        </ButtonBase>
                    );
                })}
            </Box>
        </Box>
    );
}
