import { useEffect, useRef } from 'react';
import { Box, Typography, Chip, IconButton, Tooltip, TextField, InputAdornment, ButtonBase, Skeleton, alpha, useTheme } from '@mui/material';
import {
    Search, Clear, WhatsApp, AssignmentOutlined, MoveToInboxOutlined, OutboxOutlined, BuildOutlined,
    SwapHorizOutlined, LocalShippingOutlined, CompareArrowsOutlined,
} from '@mui/icons-material';
import { linkWhatsApp } from '../../services/cautelaService';

/* ------------------------------------------------------------------ */
/* Tipos e status das movimentações                                    */
/* ------------------------------------------------------------------ */
export const TIPOS = {
    cautela: { label: 'Cautela', icon: AssignmentOutlined, cor: 'primary' },
    entrada: { label: 'Entrada', icon: MoveToInboxOutlined, cor: 'info' },
    'saída': { label: 'Saída', icon: OutboxOutlined, cor: 'secondary' },
    reparo: { label: 'Reparo', icon: BuildOutlined, cor: 'warning' },
    troca: { label: 'Troca c/ viatura', icon: SwapHorizOutlined, cor: 'secondary' },
    alocado: { label: 'Alocado', icon: LocalShippingOutlined, cor: 'primary' },
};
export const infoTipo = (type) => TIPOS[type] || { label: type || '—', icon: CompareArrowsOutlined, cor: 'default' };

export function infoStatus(m) {
    switch (m?.status) {
        case 'cautelado': return { label: 'Em aberto', cor: 'warning' };
        case 'devolvido': return { label: 'Devolvida', cor: 'success' };
        case 'transferido': return { label: m.transferido_para_nome ? `Transferida p/ ${m.transferido_para_nome}` : 'Transferida', cor: 'info' };
        case 'emEstoque': return { label: 'No estoque', cor: 'info' };
        case 'descartado': return m.subtype === 'viatura'
            ? { label: 'Enviada à viatura', cor: 'secondary' }
            : { label: m.subtype === 'consumo' ? 'Consumida' : 'Saída concluída', cor: 'secondary' };
        case 'emReparo': return { label: 'Em reparo', cor: 'warning' };
        case 'devolvidaDeReparo': return { label: 'Voltou do reparo', cor: 'success' };
        // Reparos de 2025 foram gravados assim e nunca tiveram retorno lançado (ver src/utils/reparos.js)
        case 'em Reparo': return { label: 'Reparo (registro antigo)', cor: 'default' };
        case 'alocado': return { label: 'Alocado', cor: 'primary' };
        case 'pendente': return { label: 'Pendente', cor: 'default' };
        default: return { label: m?.status || '—', cor: 'default' };
    }
}

/** Tipo da movimentação: ícone discreto + nome. */
export function TipoRotulo({ type, sx }) {
    const t = infoTipo(type);
    const Icon = t.icon;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.875rem', whiteSpace: 'nowrap', ...sx }}>
            <Icon sx={{ fontSize: 17, color: 'text.secondary' }} />
            {t.label}
        </Box>
    );
}

/** Situação do registro: ponto colorido + texto (a cor nunca é a única pista). */
export function StatusRotulo({ mov, sx }) {
    const theme = useTheme();
    const s = infoStatus(mov);
    const cor = theme.palette[s.cor]?.main || theme.palette.text.disabled;
    return (
        <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75, fontSize: '0.875rem', minWidth: 0, ...sx }}>
            <Box component="span" sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: cor, flexShrink: 0 }} />
            <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.label}</Box>
        </Box>
    );
}

/** Assinatura: só a falta dela chama atenção. */
export function AssinaturaRotulo({ signed, size = 'small' }) {
    return signed
        ? <Typography component="span" variant="body2" color="text.secondary">Assinada</Typography>
        : <Chip size={size} color="error" label="Sem assinatura" sx={{ fontWeight: 700 }} />;
}

/* ------------------------------------------------------------------ */
/* Cabeçalho de uma tela ou de uma ficha                               */
/* ------------------------------------------------------------------ */
export function PageHeader({ titulo, subtitulo, acoes, antes }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 2, flexWrap: 'wrap' }}>
            {antes}
            <Box sx={{ minWidth: 0, flex: '1 1 260px' }}>
                <Typography variant="h5" component="h2" sx={{ fontSize: { xs: '1.15rem', sm: '1.35rem' }, fontWeight: 700, lineHeight: 1.25, wordBreak: 'break-word' }}>
                    {titulo}
                </Typography>
                {subtitulo && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{subtitulo}</Typography>}
            </Box>
            {acoes && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>{acoes}</Box>}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* Resumo em uma linha: "12 no DEMOP · 3 com militares · ..."          */
/* ------------------------------------------------------------------ */
export function Resumo({ itens, loading = false, sx }) {
    return (
        <Box component="dl" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 3.5, rowGap: 1, m: 0, mb: 2, ...sx }}>
            {itens.filter(Boolean).map((i) => {
                const conteudo = (
                    <>
                        <Box component="dd" sx={{ m: 0, fontSize: '1.25rem', fontWeight: 700, lineHeight: 1.2, fontVariantNumeric: 'tabular-nums', color: i.cor && Number(i.valor) > 0 ? i.cor : 'text.primary' }}>
                            {loading && i.carrega !== false ? <Skeleton width={28} /> : i.valor}
                        </Box>
                        <Box component="dt" sx={{ fontSize: '0.8125rem', color: 'text.secondary', lineHeight: 1.3 }}>{i.label}</Box>
                    </>
                );
                return i.onClick ? (
                    <ButtonBase
                        key={i.label}
                        onClick={i.onClick}
                        aria-pressed={Boolean(i.ativo)}
                        sx={{
                            display: 'flex', flexDirection: 'column', alignItems: 'flex-start', textAlign: 'left', borderRadius: 0.5, pb: 0.25,
                            borderBottom: '2px solid', borderColor: i.ativo ? 'primary.main' : 'transparent',
                            '&:hover dt': { color: 'text.primary', textDecoration: 'underline' },
                            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                        }}
                    >
                        {conteudo}
                    </ButtonBase>
                ) : (
                    <Box key={i.label} sx={{ display: 'flex', flexDirection: 'column', pb: 0.25, borderBottom: '2px solid transparent' }}>{conteudo}</Box>
                );
            })}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* Estado vazio                                                         */
/* ------------------------------------------------------------------ */
export function EstadoVazio({ titulo, descricao, acao, compacto = false }) {
    return (
        <Box sx={{ py: compacto ? 3 : { xs: 4, sm: 6 }, px: 2, maxWidth: 520, mx: 'auto', textAlign: 'center' }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>{titulo}</Typography>
            {descricao && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{descricao}</Typography>}
            {acao && <Box sx={{ mt: 1.5 }}>{acao}</Box>}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* Campo para filtrar a lista que está na tela                          */
/* ------------------------------------------------------------------ */
export function CampoBusca({ value, onChange, placeholder = 'Filtrar...', sx, autoFocus }) {
    return (
        <TextField
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            size="small"
            fullWidth
            autoFocus={autoFocus}
            sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'background.paper' }, ...sx }}
            slotProps={{
                htmlInput: { 'aria-label': placeholder },
                input: {
                    startAdornment: <InputAdornment position="start"><Search fontSize="small" color="action" /></InputAdornment>,
                    endAdornment: value ? (
                        <InputAdornment position="end">
                            <IconButton size="small" onClick={() => onChange('')} aria-label="Limpar o filtro"><Clear fontSize="small" /></IconButton>
                        </InputAdornment>
                    ) : null,
                },
            }}
        />
    );
}

/* ------------------------------------------------------------------ */
/* Filtros de uma lista, com a contagem de cada um                      */
/* ------------------------------------------------------------------ */
export function FiltroPilulas({ opcoes, valor, onChange, sx, rotulo = 'Filtro' }) {
    const theme = useTheme();
    const fila = useRef(null);
    // No celular a fila rola de lado: a pílula escolhida por um link ou botão não pode ficar escondida
    useEffect(() => {
        const ativa = fila.current.querySelector('[aria-pressed="true"]');
        if (!ativa) return;
        const [f, a] = [fila.current.getBoundingClientRect(), ativa.getBoundingClientRect()];
        if (a.left < f.left || a.right > f.right) fila.current.scrollLeft += a.left - f.left - 16;
    }, [valor]);
    return (
        <Box ref={fila} role="group" aria-label={rotulo} sx={{ display: 'flex', gap: 0.5, overflowX: 'auto', pb: 0.25, scrollbarWidth: 'thin', ...sx }}>
            {opcoes.map((o) => {
                const ativo = o.valor === valor;
                const alerta = o.cor === 'error' && Number(o.contagem) > 0;
                return (
                    <ButtonBase
                        key={o.valor}
                        onClick={() => onChange(o.valor)}
                        aria-pressed={ativo}
                        sx={{
                            px: 1.25, py: 0.75, minHeight: 36, '@media (pointer: coarse)': { minHeight: 44 }, borderRadius: 1, flexShrink: 0, gap: 0.75, fontSize: '0.875rem', fontWeight: ativo ? 700 : 500,
                            color: ativo ? 'primary.contrastText' : 'text.primary',
                            bgcolor: ativo ? 'primary.main' : 'transparent',
                            transition: 'background-color 0.15s ease',
                            '&:hover': { bgcolor: ativo ? 'primary.main' : alpha(theme.palette.text.primary, 0.06) },
                            '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                        }}
                    >
                        {o.label}
                        {o.contagem !== undefined && o.contagem !== null && (
                            <Box component="span" sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700, color: ativo ? 'inherit' : alerta ? 'error.main' : 'text.secondary' }}>
                                {o.contagem}
                            </Box>
                        )}
                    </ButtonBase>
                );
            })}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* WhatsApp                                                             */
/* ------------------------------------------------------------------ */
export function BotaoWhatsApp({ telefone, texto, size = 'small', titulo }) {
    const href = linkWhatsApp(telefone, texto);
    if (!href) return null;
    return (
        <Tooltip title={titulo || `WhatsApp ${telefone}`}>
            <IconButton
                size={size}
                component="a"
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                aria-label="Abrir WhatsApp"
                sx={{ color: '#25D366', '&:hover': { bgcolor: alpha('#25D366', 0.12) } }}
            >
                <WhatsApp fontSize="small" />
            </IconButton>
        </Tooltip>
    );
}

/** Texto em duas linhas com reticências. */
export const clamp = (linhas = 2) => ({
    display: '-webkit-box', WebkitLineClamp: linhas, WebkitBoxOrient: 'vertical', overflow: 'hidden', wordBreak: 'break-word',
});
