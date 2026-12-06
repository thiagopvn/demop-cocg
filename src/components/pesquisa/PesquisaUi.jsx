import { Box, Paper, Typography, Chip, IconButton, Tooltip, TextField, InputAdornment, ButtonBase, alpha, useTheme } from '@mui/material';
import {
    ArrowBack, Search, Clear, WhatsApp, AssignmentOutlined, MoveToInboxOutlined, OutboxOutlined, BuildOutlined,
    SwapHorizOutlined, LocalShippingOutlined, CheckCircleOutline, ScheduleOutlined, CompareArrowsOutlined,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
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
        case 'cautelado': return { label: 'Em aberto', cor: 'warning', icon: ScheduleOutlined };
        case 'devolvido': return { label: 'Devolvida', cor: 'success', icon: CheckCircleOutline };
        case 'transferido': return { label: m.transferido_para_nome ? `Transferida p/ ${m.transferido_para_nome}` : 'Transferida', cor: 'info', icon: CompareArrowsOutlined };
        case 'emEstoque': return { label: 'No estoque', cor: 'info', icon: MoveToInboxOutlined };
        case 'descartado': return m.subtype === 'viatura'
            ? { label: 'Enviada à viatura', cor: 'secondary', icon: LocalShippingOutlined }
            : { label: m.subtype === 'consumo' ? 'Consumida' : 'Saída concluída', cor: 'secondary', icon: OutboxOutlined };
        case 'emReparo': return { label: 'Em reparo', cor: 'warning', icon: BuildOutlined };
        case 'devolvidaDeReparo': return { label: 'Voltou do reparo', cor: 'success', icon: CheckCircleOutline };
        case 'alocado': return { label: 'Alocado', cor: 'primary', icon: LocalShippingOutlined };
        case 'pendente': return { label: 'Pendente', cor: 'default', icon: ScheduleOutlined };
        default: return { label: m?.status || '—', cor: 'default', icon: null };
    }
}

export function TipoChip({ type, size = 'small', sx }) {
    const t = infoTipo(type);
    const Icon = t.icon;
    return <Chip size={size} variant="outlined" color={t.cor} icon={<Icon sx={{ fontSize: '1rem !important' }} />} label={t.label} sx={{ fontWeight: 600, ...sx }} />;
}

export function StatusChip({ mov, size = 'small', sx }) {
    const s = infoStatus(mov);
    const Icon = s.icon;
    return <Chip size={size} color={s.cor} variant={s.cor === 'default' ? 'outlined' : 'filled'} icon={Icon ? <Icon sx={{ fontSize: '1rem !important' }} /> : undefined} label={s.label} sx={{ fontWeight: 600, maxWidth: 220, ...sx }} />;
}

export function AssinaturaChip({ signed, size = 'small' }) {
    return signed
        ? <Chip size={size} color="success" variant="outlined" icon={<CheckCircleOutline sx={{ fontSize: '1rem !important' }} />} label="Assinada" sx={{ fontWeight: 600 }} />
        : <Chip size={size} color="error" variant="filled" icon={<ScheduleOutlined sx={{ fontSize: '1rem !important' }} />} label="Sem assinatura" sx={{ fontWeight: 600 }} />;
}

/* ------------------------------------------------------------------ */
/* Cabeçalho das telas da pesquisa                                     */
/* ------------------------------------------------------------------ */
export function PageHeader({ icon: Icon, titulo, subtitulo, cor, voltarPara, acoes }) {
    const theme = useTheme();
    const navigate = useNavigate();
    const c = cor || theme.palette.primary.main;
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: { xs: 1.25, sm: 1.75 }, mb: 2.5, flexWrap: 'wrap' }}>
            {voltarPara && (
                <Tooltip title="Voltar para a Central de Pesquisa">
                    <IconButton onClick={() => navigate(voltarPara)} aria-label="Voltar" sx={{ border: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: 'background.paper' }}>
                        <ArrowBack />
                    </IconButton>
                </Tooltip>
            )}
            {Icon && (
                <Box sx={{ width: { xs: 42, sm: 48 }, height: { xs: 42, sm: 48 }, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', background: `linear-gradient(135deg, ${c} 0%, ${alpha(c, 0.75)} 100%)`, boxShadow: `0 6px 16px ${alpha(c, 0.28)}`, flexShrink: 0 }}>
                    <Icon />
                </Box>
            )}
            <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography variant="h4" sx={{ fontSize: { xs: '1.15rem', sm: '1.5rem' }, fontWeight: 800, color: 'text.primary', lineHeight: 1.2 }}>
                    {titulo}
                </Typography>
                {subtitulo && <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>{subtitulo}</Typography>}
            </Box>
            {acoes && <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>{acoes}</Box>}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* Bloco com borda (seção)                                              */
/* ------------------------------------------------------------------ */
export function Secao({ titulo, subtitulo, icon: Icon, acao, children, sx, semPadding = false, cor }) {
    const theme = useTheme();
    return (
        <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, overflow: 'hidden', ...sx }}>
            {(titulo || acao) && (
                <Box sx={{ px: { xs: 1.75, sm: 2.25 }, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                    {Icon && (
                        <Box sx={{ width: 32, height: 32, borderRadius: 1.75, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(cor || theme.palette.primary.main, 0.12), color: cor || 'primary.main', flexShrink: 0 }}>
                            <Icon sx={{ fontSize: 18 }} />
                        </Box>
                    )}
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                        {titulo && <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{titulo}</Typography>}
                        {subtitulo && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.35 }}>{subtitulo}</Typography>}
                    </Box>
                    {acao}
                </Box>
            )}
            <Box sx={semPadding ? undefined : { p: { xs: 1.5, sm: 2.25 } }}>{children}</Box>
        </Paper>
    );
}

/* ------------------------------------------------------------------ */
/* Estado vazio                                                         */
/* ------------------------------------------------------------------ */
export function EstadoVazio({ icon = Search, titulo, descricao, acao, cor, compacto = false }) {
    const theme = useTheme();
    const Icon = icon;
    const c = cor || theme.palette.text.secondary;
    return (
        <Box sx={{ textAlign: 'center', py: compacto ? 3 : { xs: 5, sm: 7 }, px: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: compacto ? 48 : 64, height: compacto ? 48 : 64, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(c, 0.1), color: c, mb: 0.5 }}>
                <Icon sx={{ fontSize: compacto ? 24 : 32 }} />
            </Box>
            <Typography variant={compacto ? 'subtitle2' : 'subtitle1'} sx={{ fontWeight: 800 }}>{titulo}</Typography>
            {descricao && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 440 }}>{descricao}</Typography>}
            {acao && <Box sx={{ mt: 1 }}>{acao}</Box>}
        </Box>
    );
}

/* ------------------------------------------------------------------ */
/* Campo de busca                                                       */
/* ------------------------------------------------------------------ */
export function CampoBusca({ value, onChange, placeholder = 'Buscar...', sx, autoFocus }) {
    return (
        <TextField
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            size="small"
            fullWidth
            autoFocus={autoFocus}
            sx={{ '& .MuiOutlinedInput-root': { borderRadius: 2.5, bgcolor: 'background.paper' }, ...sx }}
            slotProps={{
                input: {
                    startAdornment: <InputAdornment position="start"><Search fontSize="small" color="action" /></InputAdornment>,
                    endAdornment: value ? (
                        <InputAdornment position="end">
                            <IconButton size="small" onClick={() => onChange('')} aria-label="Limpar busca"><Clear fontSize="small" /></IconButton>
                        </InputAdornment>
                    ) : null,
                },
            }}
        />
    );
}

/* ------------------------------------------------------------------ */
/* Pílulas de filtro (com contagem)                                     */
/* ------------------------------------------------------------------ */
export function FiltroPilulas({ opcoes, valor, onChange, sx }) {
    const theme = useTheme();
    return (
        <Box sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 0.25, scrollbarWidth: 'thin', ...sx }}>
            {opcoes.map((o) => {
                const ativo = o.valor === valor;
                const c = o.cor && theme.palette[o.cor] ? theme.palette[o.cor].main : theme.palette.primary.main;
                return (
                    <ButtonBase
                        key={o.valor}
                        onClick={() => onChange(o.valor)}
                        aria-pressed={ativo}
                        sx={{
                            px: 1.5, py: 0.75, borderRadius: 999, flexShrink: 0, gap: 0.75, fontSize: '0.82rem', fontWeight: 700,
                            border: `1px solid ${ativo ? c : alpha(theme.palette.divider, 1)}`,
                            bgcolor: ativo ? alpha(c, theme.palette.mode === 'dark' ? 0.22 : 0.1) : 'background.paper',
                            color: ativo ? c : 'text.secondary',
                            transition: 'all 0.15s ease',
                            '&:hover': { borderColor: c, color: c },
                        }}
                    >
                        {o.label}
                        {o.contagem !== undefined && o.contagem !== null && (
                            <Box component="span" sx={{ px: 0.75, minWidth: 20, borderRadius: 999, fontSize: '0.72rem', lineHeight: '18px', bgcolor: ativo ? c : alpha(theme.palette.text.primary, 0.08), color: ativo ? theme.palette.getContrastText(c) : 'text.secondary' }}>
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
