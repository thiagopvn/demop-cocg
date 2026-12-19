import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Paper, Typography, Button, IconButton, Tooltip, Chip, Grid, alpha, useTheme } from '@mui/material';
import {
    DrawOutlined, AlarmOutlined, ChevronRight, ForumOutlined, ChatBubbleOutline, NotificationsActiveOutlined, HourglassBottom,
} from '@mui/icons-material';
import { useCautelasAbertas, useAgora } from '../../hooks/useCautelasAbertas';
import { linkCobranca } from '../../services/cautelaService';
import { PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, diasDesde, situacaoPrazo, textoDias } from '../../utils/cautelaPrazo';
import MovDetalhesDrawer from '../pesquisa/MovDetalhesDrawer';
import { BotaoPrazoLongo } from '../../dialogs/PrazoLongoDialog';

const MAX_ITENS = 4;

function ItemCautela({ mov, detalhe, detalheCor, acoes, onAbrir }) {
    const theme = useTheme();
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, px: 1.25, borderRadius: 2, '&:hover': { bgcolor: alpha(theme.palette.text.primary, 0.03) } }}>
            <Box
                role="button"
                tabIndex={0}
                onClick={() => onAbrir(mov)}
                onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onAbrir(mov); } }}
                sx={{ minWidth: 0, flex: 1, cursor: 'pointer', borderRadius: 1, '&:focus-visible': { outline: `2px solid ${theme.palette.primary.main}`, outlineOffset: 2 } }}
            >
                <Typography variant="body2" sx={{ fontWeight: 700, lineHeight: 1.3 }} noWrap title={mov.material_description}>
                    {mov.material_description} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 600 }}>· {mov.quantity} un.</Box>
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                    {mov.user_name || '—'} · <Box component="span" sx={{ color: detalheCor, fontWeight: 700 }}>{detalhe}</Box>
                </Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 0.25, flexShrink: 0 }}>{acoes}</Box>
        </Box>
    );
}

function Coluna({ titulo, subtitulo, icon, cor, total, children, verTodas }) {
    const theme = useTheme();
    const Icon = icon;
    return (
        <Box sx={{ height: '100%', borderRadius: 2.5, border: `1px solid ${alpha(cor, 0.35)}`, bgcolor: alpha(cor, theme.palette.mode === 'dark' ? 0.08 : 0.035), display: 'flex', flexDirection: 'column' }}>
            <Box sx={{ px: 1.75, pt: 1.5, pb: 1, display: 'flex', alignItems: 'center', gap: 1.25 }}>
                <Box sx={{ width: 36, height: 36, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(cor, 0.16), color: cor, flexShrink: 0 }}>
                    <Icon sx={{ fontSize: 20 }} />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 800, lineHeight: 1.2 }}>{titulo}</Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>{subtitulo}</Typography>
                </Box>
                <Typography sx={{ fontWeight: 900, fontSize: '1.6rem', color: cor, lineHeight: 1 }}>{total}</Typography>
            </Box>
            <Box sx={{ px: 0.5, flex: 1 }}>{children}</Box>
            {total > 0 && (
                <Button onClick={verTodas} endIcon={<ChevronRight />} sx={{ m: 1, mt: 0.5, alignSelf: 'flex-end', textTransform: 'none', fontWeight: 700, color: cor }}>
                    Ver {total > MAX_ITENS ? `todas (${total})` : 'na pesquisa'}
                </Button>
            )}
        </Box>
    );
}

/**
 * Painel da tela inicial dos administradores: cautelas sem assinatura e cautelas
 * fora do prazo sem justificativa válida (cobrança). As de prazo longo não entram até a data
 * prevista. Some quando não há pendência.
 */
export default function CautelasPendentesPanel() {
    const theme = useTheme();
    const navigate = useNavigate();
    const { cautelas, loading } = useCautelasAbertas();
    const agora = useAgora();
    const [aberta, setAberta] = useState(null); // { id, comentar }

    const { semAssinatura, atrasadas, justificadas } = useMemo(() => {
        const sem = cautelas.filter((c) => !c.signed).sort((a, b) => diasDesde(b.date, agora) - diasDesde(a.date, agora));
        const atr = [];
        let just = 0;
        for (const c of cautelas) {
            const s = situacaoPrazo(c, agora);
            if (s.codigo === 'atrasada') atr.push({ mov: c, s });
            else if (s.codigo === 'justificada') just++;
        }
        atr.sort((a, b) => b.s.dias - a.s.dias);
        return { semAssinatura: sem, atrasadas: atr, justificadas: just };
    }, [cautelas, agora]);

    // Sempre a versão em tempo real: o comentário recém-escrito aparece na hora
    const movAberta = aberta ? cautelas.find((c) => c.id === aberta.id) || null : null;
    // Com os detalhes abertos o painel fica: resolver a última pendência não pode fechar a janela no meio
    if (loading || (!movAberta && semAssinatura.length === 0 && atrasadas.length === 0)) return null;

    const corAssin = theme.palette.secondary.main;
    const corAtraso = theme.palette.error.main;
    const abrir = (mov) => setAberta({ id: mov.id, comentar: false });
    const comentar = (mov) => setAberta({ id: mov.id, comentar: true });

    const botaoCobrar = (mov, subtipo) => mov.user && (
        <Tooltip title={subtipo === 'assinatura' ? 'Cobrar assinatura pelo chat' : 'Cobrar devolução pelo chat'}>
            <IconButton size="small" onClick={() => navigate(linkCobranca(mov, subtipo))} aria-label="Cobrar pelo chat" sx={{ color: 'primary.main' }}>
                <ForumOutlined fontSize="small" />
            </IconButton>
        </Tooltip>
    );

    return (
        <Paper elevation={0} sx={{ mb: 3, borderRadius: 3, border: `1px solid ${alpha(corAtraso, 0.3)}`, overflow: 'hidden' }}>
            <Box sx={{ px: { xs: 1.75, sm: 2.25 }, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap', borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                <NotificationsActiveOutlined sx={{ color: corAtraso }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.25 }}>Cautelas que precisam de atenção</Typography>
                    <Typography variant="caption" color="text.secondary">
                        Prazo de {PRAZO_CAUTELA_DIAS} dias · um comentário na cautela atrasada vale como justificativa por {VALIDADE_JUSTIFICATIVA_DIAS} dias
                    </Typography>
                </Box>
                {justificadas > 0 && (
                    <Chip size="small" icon={<HourglassBottom sx={{ fontSize: '1rem !important' }} />} label={`${justificadas} justificada${justificadas > 1 ? 's' : ''}`} color="warning" variant="outlined" onClick={() => navigate('/search/cautelas?f=justificadas')} sx={{ fontWeight: 700 }} />
                )}
                <Button size="small" onClick={() => navigate('/search/cautelas')} endIcon={<ChevronRight />} sx={{ textTransform: 'none', fontWeight: 700 }}>
                    Abrir cautelas
                </Button>
            </Box>
            <Grid container spacing={1.5} sx={{ p: { xs: 1.25, sm: 1.75 } }}>
                <Grid item xs={12} md={6}>
                    <Coluna titulo="Sem assinatura" subtitulo="O militar ainda não assinou no app" icon={DrawOutlined} cor={corAssin} total={semAssinatura.length} verTodas={() => navigate('/search/cautelas?f=sem_assinatura')}>
                        {semAssinatura.length === 0 ? (
                            <Typography variant="body2" color="text.secondary" sx={{ px: 1.25, py: 1 }}>Todas as cautelas estão assinadas.</Typography>
                        ) : semAssinatura.slice(0, MAX_ITENS).map((m) => (
                            <ItemCautela key={m.id} mov={m} onAbrir={abrir} detalhe={`cautelada ${textoDias(diasDesde(m.date, agora))}`} detalheCor="text.secondary" acoes={botaoCobrar(m, 'assinatura')} />
                        ))}
                    </Coluna>
                </Grid>
                <Grid item xs={12} md={6}>
                    <Coluna titulo={`Atrasadas (+${PRAZO_CAUTELA_DIAS} dias)`} subtitulo="Cobrar a devolução ou comentar o motivo" icon={AlarmOutlined} cor={corAtraso} total={atrasadas.length} verTodas={() => navigate('/search/cautelas?f=atrasadas')}>
                        {atrasadas.length === 0 ? (
                            <Typography variant="body2" color="text.secondary" sx={{ px: 1.25, py: 1 }}>Nenhuma cautela atrasada sem justificativa.</Typography>
                        ) : atrasadas.slice(0, MAX_ITENS).map(({ mov, s }) => (
                            <ItemCautela
                                key={mov.id}
                                mov={mov}
                                onAbrir={abrir}
                                detalhe={`${s.dias} ${s.dias === 1 ? 'dia' : 'dias'}${s.justificativaVencida ? ' · justificativa vencida' : ' · sem justificativa'}`}
                                detalheCor={corAtraso}
                                acoes={(
                                    <>
                                        <Tooltip title="Comentar o motivo do atraso">
                                            <IconButton size="small" onClick={() => comentar(mov)} aria-label="Comentar o motivo do atraso" sx={{ color: 'warning.dark' }}>
                                                <ChatBubbleOutline fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                        {botaoCobrar(mov, 'devolucao')}
                                    </>
                                )}
                            />
                        ))}
                    </Coluna>
                </Grid>
            </Grid>

            <MovDetalhesDrawer open={Boolean(movAberta)} mov={movAberta} agora={agora} focoComentario={Boolean(aberta?.comentar)} onClose={() => setAberta(null)}
                acoes={movAberta && <BotaoPrazoLongo mov={movAberta} />} />
        </Paper>
    );
}
