import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Box, Grid, Paper, Typography, Chip, Alert, Button, ButtonBase, Skeleton, alpha, useTheme } from '@mui/material';
import {
    Search, Inventory2Outlined, PersonSearchOutlined, LocalShippingOutlined, AssignmentOutlined, BuildOutlined,
    ImportExportOutlined, ManageHistoryOutlined, ChevronRight, AlarmOutlined,
} from '@mui/icons-material';
import { PageHeader } from '../../components/pesquisa/PesquisaUi';
import BuscaUnificada from '../../components/pesquisa/BuscaUnificada';
import { useCautelasAbertas, useReparosAbertos, useAgora } from '../../hooks/useCautelasAbertas';
import useCurrentUser from '../../hooks/useCurrentUser';
import { PRAZO_CAUTELA_DIAS, diasDesde, situacaoPrazo } from '../../utils/cautelaPrazo';

function CartaoConsulta({ icon, cor, titulo, pergunta, descricao, onClick }) {
    const theme = useTheme();
    const Icon = icon;
    return (
        <ButtonBase onClick={onClick} sx={{ width: '100%', height: '100%', textAlign: 'left', borderRadius: 3, display: 'block' }}>
            <Paper elevation={0} sx={{
                p: { xs: 2, sm: 2.5 }, height: '100%', borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`,
                display: 'flex', gap: 1.75, alignItems: 'flex-start', transition: 'all 0.2s ease',
                '&:hover': { borderColor: cor, boxShadow: `0 10px 26px ${alpha(cor, 0.16)}`, transform: 'translateY(-2px)' },
                '&:hover .seta': { transform: 'translateX(3px)', color: cor },
            }}>
                <Box sx={{ width: 48, height: 48, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(cor, 0.12), color: cor, flexShrink: 0 }}>
                    <Icon />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="overline" sx={{ color: cor, fontWeight: 800, lineHeight: 1.4, letterSpacing: '0.08em' }}>{titulo}</Typography>
                    <Typography variant="subtitle1" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{pergunta}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{descricao}</Typography>
                </Box>
                <ChevronRight className="seta" sx={{ color: 'text.disabled', transition: 'all 0.2s ease', alignSelf: 'center' }} />
            </Paper>
        </ButtonBase>
    );
}

function CartaoAcompanhar({ icon, cor, titulo, valor, legenda, chips = [], loading, onClick }) {
    const theme = useTheme();
    const Icon = icon;
    return (
        <ButtonBase onClick={onClick} sx={{ width: '100%', height: '100%', textAlign: 'left', borderRadius: 3, display: 'block' }}>
            <Paper elevation={0} sx={{
                p: { xs: 1.75, sm: 2.25 }, height: '100%', borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`,
                background: `linear-gradient(160deg, ${alpha(cor, 0.08)} 0%, ${alpha(cor, 0.015)} 100%)`,
                transition: 'all 0.2s ease', display: 'flex', flexDirection: 'column', gap: 1,
                '&:hover': { borderColor: cor, boxShadow: `0 10px 24px ${alpha(cor, 0.16)}`, transform: 'translateY(-2px)' },
            }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ width: 34, height: 34, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(cor, 0.14), color: cor }}>
                        <Icon sx={{ fontSize: 19 }} />
                    </Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 800, flex: 1 }}>{titulo}</Typography>
                    <ChevronRight sx={{ color: 'text.disabled' }} />
                </Box>
                {valor !== undefined && (
                    loading ? <Skeleton variant="text" width={90} height={40} /> : (
                        <Typography sx={{ fontWeight: 900, fontSize: '1.9rem', lineHeight: 1.05, letterSpacing: '-0.02em' }}>
                            {valor}
                            {legenda && <Box component="span" sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'text.secondary', ml: 0.75 }}>{legenda}</Box>}
                        </Typography>
                    )
                )}
                {valor === undefined && legenda && <Typography variant="body2" color="text.secondary">{legenda}</Typography>}
                {chips.length > 0 && !loading && (
                    <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 'auto' }}>
                        {chips.map((c) => <Chip key={c.label} size="small" label={c.label} color={c.cor} variant={c.variante || 'filled'} sx={{ fontWeight: 700 }} />)}
                    </Box>
                )}
            </Paper>
        </ButtonBase>
    );
}

export default function SearchHub() {
    const theme = useTheme();
    const navigate = useNavigate();
    const { role } = useCurrentUser();
    const agora = useAgora();
    const { cautelas, loading: carregandoCautelas } = useCautelasAbertas();
    const { reparos, loading: carregandoReparos } = useReparosAbertos();

    const resumo = useMemo(() => {
        let atrasadas = 0;
        let justificadas = 0;
        for (const c of cautelas) {
            const s = situacaoPrazo(c, agora).codigo;
            if (s === 'atrasada') atrasadas++;
            else if (s === 'justificada') justificadas++;
        }
        return {
            abertas: cautelas.length,
            semAssinatura: cautelas.filter((c) => !c.signed).length,
            atrasadas,
            justificadas,
            reparos: reparos.length,
            reparosAntigos: reparos.filter((r) => diasDesde(r.date, agora) > 30).length,
        };
    }, [cautelas, reparos, agora]);

    const p = theme.palette;

    return (
        <Box>
            <PageHeader icon={Search} titulo="Central de Pesquisa" subtitulo="Encontre materiais, militares e viaturas e acompanhe cautelas e reparos" />

            <Box sx={{ maxWidth: 820, mb: 3 }}>
                <BuscaUnificada />
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75, pl: 0.5 }}>
                    Dica: digite parte do nome. Ex.: “motosserra”, “silva”, “ABT 12”.
                </Typography>
            </Box>

            {resumo.atrasadas > 0 && (
                <Alert
                    severity="error"
                    icon={<AlarmOutlined />}
                    sx={{ mb: 3, borderRadius: 3, alignItems: 'center' }}
                    action={<Button color="error" variant="contained" disableElevation size="small" onClick={() => navigate('/search/cautelas?f=atrasadas')} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Resolver</Button>}
                >
                    <strong>{resumo.atrasadas}</strong> {resumo.atrasadas === 1 ? 'cautela está' : 'cautelas estão'} há mais de {PRAZO_CAUTELA_DIAS} dias sem justificativa: cobre a devolução ou registre o motivo.
                </Alert>
            )}

            <Typography variant="overline" sx={{ fontWeight: 800, color: 'text.secondary', letterSpacing: '0.1em' }}>Consultar</Typography>
            <Grid container spacing={2} sx={{ mb: 3, mt: 0 }}>
                <Grid item xs={12} md={4}>
                    <CartaoConsulta icon={Inventory2Outlined} cor={p.primary.main} titulo="Material" pergunta="Consultar localização de determinado material" descricao="Quem está com ele, em quais viaturas e todo o histórico." onClick={() => navigate('/search/material')} />
                </Grid>
                <Grid item xs={12} md={4}>
                    <CartaoConsulta icon={PersonSearchOutlined} cor={p.success.dark} titulo="Militar" pergunta="Históricos e cautelas de um determinado militar" descricao="Cautelas em aberto, assinaturas pendentes, atrasos e histórico." onClick={() => navigate('/search/militar')} />
                </Grid>
                <Grid item xs={12} md={4}>
                    <CartaoConsulta icon={LocalShippingOutlined} cor={p.info.main} titulo="Viatura" pergunta="Consultar os materiais de cada viatura" descricao="Materiais alocados e movimentações ligadas à viatura." onClick={() => navigate('/search/viatura')} />
                </Grid>
            </Grid>

            <Typography variant="overline" sx={{ fontWeight: 800, color: 'text.secondary', letterSpacing: '0.1em' }}>Acompanhar</Typography>
            <Grid container spacing={2} sx={{ mt: 0 }}>
                <Grid item xs={12} sm={6} lg={3}>
                    <CartaoAcompanhar
                        icon={AssignmentOutlined}
                        cor={p.secondary.main}
                        titulo="Cautelas"
                        valor={resumo.abertas}
                        legenda="em aberto"
                        loading={carregandoCautelas}
                        onClick={() => navigate('/search/cautelas')}
                        chips={[
                            resumo.semAssinatura > 0 && { label: `${resumo.semAssinatura} sem assinatura`, cor: 'secondary' },
                            resumo.atrasadas > 0 && { label: `${resumo.atrasadas} atrasada${resumo.atrasadas > 1 ? 's' : ''}`, cor: 'error' },
                            resumo.justificadas > 0 && { label: `${resumo.justificadas} justificada${resumo.justificadas > 1 ? 's' : ''}`, cor: 'warning', variante: 'outlined' },
                        ].filter(Boolean)}
                    />
                </Grid>
                <Grid item xs={12} sm={6} lg={3}>
                    <CartaoAcompanhar
                        icon={BuildOutlined}
                        cor={p.warning.main}
                        titulo="Reparo"
                        valor={resumo.reparos}
                        legenda="em reparo"
                        loading={carregandoReparos}
                        onClick={() => navigate('/search/reparo')}
                        chips={resumo.reparosAntigos > 0 ? [{ label: `${resumo.reparosAntigos} há mais de 30 dias`, cor: 'warning', variante: 'outlined' }] : []}
                    />
                </Grid>
                <Grid item xs={12} sm={6} lg={3}>
                    <CartaoAcompanhar icon={ImportExportOutlined} cor={p.info.main} titulo="Entradas e saídas" legenda="Entradas no estoque e saídas por consumo ou para viatura." onClick={() => navigate('/search/entradas-saidas')} />
                </Grid>
                {role === 'admingeral' && (
                    <Grid item xs={12} sm={6} lg={3}>
                        <CartaoAcompanhar icon={ManageHistoryOutlined} cor={p.primary.main} titulo="Histórico de movimentações" legenda="Tudo o que cada administrador registrou. Visível só para o Admin Geral." onClick={() => navigate('/search/historico')} />
                    </Grid>
                )}
            </Grid>
        </Box>
    );
}
