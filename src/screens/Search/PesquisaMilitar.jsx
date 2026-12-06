import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Paper, Tabs, Tab, Typography, Chip, Button, IconButton, Tooltip, TextField, MenuItem, alpha, useTheme } from '@mui/material';
import {
    PersonSearchOutlined, AssignmentOutlined, DrawOutlined, AlarmOutlined, TaskAltOutlined, ForumOutlined, FileDownloadOutlined,
    Refresh, Close, HistoryOutlined, PhoneOutlined,
} from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useAgora } from '../../hooks/useCautelasAbertas';
import { useUsuariosPesquisa } from '../../hooks/useListasPesquisa';
import { fmtData, fmtHora, isCautelaAberta, situacaoPrazo } from '../../utils/cautelaPrazo';
import { linkCobranca } from '../../services/cautelaService';
import { KpiTile } from '../../components/dashboard/PainelWidgets';
import { PageHeader, EstadoVazio, TipoChip, StatusChip, AssinaturaChip, BotaoWhatsApp, FiltroPilulas, clamp } from '../../components/pesquisa/PesquisaUi';
import SeletorBusca from '../../components/pesquisa/SeletorBusca';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import { PrazoChip, JustificativaCelula } from '../../components/cautelas/PrazoCautela';
import JustificativaAtrasoDialog from '../../components/cautelas/JustificativaAtrasoDialog';
import UserAvatar, { ROLE_LABELS } from '../../components/UserAvatar';

const FILTROS_HIST = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido', cor: 'warning' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido'), cor: 'success' },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída', cor: 'secondary' },
];

export default function PesquisaMilitar() {
    const theme = useTheme();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const { itens: usuarios, loading: carregandoUsuarios } = useUsuariosPesquisa();
    const currentUser = useCurrentUser();
    const agora = useAgora();

    const id = params.get('id');
    const militar = useMemo(() => usuarios.find((u) => u.id === id) || null, [usuarios, id]);

    const [aba, setAba] = useState('abertas');
    const [filtroHist, setFiltroHist] = useState('todas');
    const [categoria, setCategoria] = useState('');
    const [movs, setMovs] = useState([]);
    const [carregando, setCarregando] = useState(false);
    const [detalhe, setDetalhe] = useState(null);
    const [justificando, setJustificando] = useState(null);

    const role = currentUser.role;
    const autor = { userId: currentUser.userId, nome: currentUser.fullName || currentUser.username, username: currentUser.username };

    const selecionar = (u) => {
        const p = new URLSearchParams(params);
        if (u) p.set('id', u.id); else p.delete('id');
        setParams(p);
    };

    const carregar = useCallback(async (userId) => {
        setCarregando(true);
        try {
            const snap = await getDocs(query(collection(db, 'movimentacoes'), where('user', '==', userId), orderBy('date', 'desc')));
            setMovs(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (e) {
            console.error('Pesquisa por militar:', e);
            setMovs([]);
        } finally {
            setCarregando(false);
        }
    }, []);

    useEffect(() => {
        setDetalhe(null);
        setFiltroHist('todas');
        setCategoria('');
        setAba('abertas');
        if (id) carregar(id); else setMovs([]);
    }, [id, carregar]);

    const abertas = useMemo(() => movs.filter(isCautelaAberta), [movs]);
    const resumo = useMemo(() => {
        let atrasadas = 0;
        for (const m of abertas) if (situacaoPrazo(m, agora).codigo === 'atrasada') atrasadas++;
        return {
            abertas: abertas.length,
            semAssinatura: abertas.filter((m) => !m.signed).length,
            atrasadas,
            devolvidas: movs.filter((m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido')).length,
        };
    }, [abertas, movs, agora]);

    const categorias = useMemo(() => [...new Set(movs.map((m) => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [movs]);
    const historico = useMemo(() => {
        const f = FILTROS_HIST.find((x) => x.valor === filtroHist) || FILTROS_HIST[0];
        return movs.filter((m) => f.teste(m) && (!categoria || m.categoria === categoria));
    }, [movs, filtroHist, categoria]);
    const contagemFiltro = useMemo(() => Object.fromEntries(FILTROS_HIST.map((f) => [f.valor, movs.filter(f.teste).length])), [movs]);

    const cobrar = (subtipo) => navigate(`/mensagens?com=${id}&cobrar=${subtipo}`);

    const colunasAbertas = [
        {
            key: 'material', label: 'Material', minWidth: 200,
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.categoria ? ` · ${m.categoria}` : ''}</Typography>
                </Box>
            ),
        },
        {
            key: 'data', label: 'Cautelada em', minWidth: 130,
            render: (m) => (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: 'flex-start' }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)}</Typography>
                    <PrazoChip mov={m} agora={agora} />
                </Box>
            ),
        },
        { key: 'assin', label: 'Assinatura', minWidth: 130, render: (m) => <AssinaturaChip signed={m.signed} /> },
        { key: 'obs', label: 'Observação do atraso', minWidth: 240, width: 340, render: (m) => <JustificativaCelula mov={m} agora={agora} onJustificar={setJustificando} /> },
        { key: 'por', label: 'Registrada por', minWidth: 120, render: (m) => <Typography variant="caption" color="text.secondary">{m.sender_name || '—'}</Typography> },
        {
            key: 'acoes', label: '', align: 'right', width: 60,
            render: (m) => (
                <Tooltip title={m.signed ? 'Cobrar devolução pelo chat' : 'Cobrar assinatura pelo chat'}>
                    <IconButton size="small" color="primary" onClick={(e) => { e.stopPropagation(); navigate(linkCobranca(m, m.signed ? 'devolucao' : 'assinatura')); }}><ForumOutlined fontSize="small" /></IconButton>
                </Tooltip>
            ),
        },
    ];

    const colunasHistorico = [
        { key: 'data', label: 'Data', minWidth: 110, render: (m) => <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        {
            key: 'material', label: 'Material', minWidth: 200,
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.viatura_description ? ` · ${m.viatura_description}` : ''}</Typography>
                </Box>
            ),
        },
        { key: 'tipo', label: 'Tipo', minWidth: 110, render: (m) => <TipoChip type={m.type} /> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusChip mov={m} /> },
        { key: 'assin', label: 'Assinatura', minWidth: 120, render: (m) => (m.signed === undefined ? '—' : <AssinaturaChip signed={m.signed} />) },
        { key: 'devolvida', label: 'Devolvida em', minWidth: 110, render: (m) => <Typography variant="body2">{m.returned_date ? fmtData(m.returned_date) : '—'}</Typography> },
    ];

    return (
        <Box>
            <PageHeader icon={PersonSearchOutlined} cor={theme.palette.success.dark} titulo="Históricos e cautelas de um determinado militar" subtitulo="Cautelas em aberto, assinaturas pendentes, atrasos e histórico" voltarPara="/search" />

            <Box sx={{ mb: 2.5, maxWidth: 860 }}>
                <SeletorBusca
                    itens={usuarios}
                    valor={militar}
                    onChange={selecionar}
                    loading={carregandoUsuarios}
                    autoFocus={!id}
                    icon={PersonSearchOutlined}
                    cor={theme.palette.success.dark}
                    placeholder="Digite o nome, nome de guerra ou RG..."
                    textoBusca={(u) => `${u.full_name || ''} ${u.username || ''} ${u.rg || ''} ${u.OBM || ''} ${u.posto || ''}`}
                    titulo={(u) => u.full_name || u.username}
                    subtitulo={(u) => [u.posto, u.rg && `RG ${u.rg}`, u.OBM].filter(Boolean).join(' · ')}
                    imagem={(u) => u.foto_url}
                />
            </Box>

            {!id ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px dashed ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio icon={PersonSearchOutlined} cor={theme.palette.success.dark} titulo="Escolha um militar" descricao="Digite o nome ou o RG no campo acima para ver as cautelas em aberto, o que falta assinar e o histórico." />
                </Paper>
            ) : !militar && !carregandoUsuarios ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio titulo="Militar não encontrado" descricao="O cadastro pode ter sido excluído. Busque outro militar." />
                </Paper>
            ) : militar && (
                <>
                    <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, mb: 2, borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', gap: 1.75, alignItems: 'center', flexWrap: 'wrap' }}>
                        <UserAvatar src={militar.foto_url} name={militar.full_name} role={militar.role} size={56} />
                        <Box sx={{ flex: 1, minWidth: 200 }}>
                            <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{militar.full_name || militar.username}</Typography>
                            <Typography variant="body2" color="text.secondary">{[militar.posto, militar.rg && `RG ${militar.rg}`, militar.OBM, ROLE_LABELS[militar.role]].filter(Boolean).join(' · ')}</Typography>
                            {militar.telefone && (
                                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
                                    <PhoneOutlined sx={{ fontSize: 16, color: 'text.secondary' }} />
                                    <Typography variant="body2" color="text.secondary">{militar.telefone}</Typography>
                                    <BotaoWhatsApp telefone={militar.telefone} />
                                </Box>
                            )}
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
                            {resumo.semAssinatura > 0 && <Button size="small" variant="outlined" color="secondary" startIcon={<DrawOutlined />} onClick={() => cobrar('assinatura')} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Cobrar assinatura</Button>}
                            {resumo.abertas > 0 && <Button size="small" variant="contained" disableElevation startIcon={<ForumOutlined />} onClick={() => cobrar('devolucao')} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Cobrar devolução</Button>}
                            <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(militar.id)} disabled={carregando}><Refresh /></IconButton></span></Tooltip>
                            <Tooltip title="Limpar"><IconButton onClick={() => selecionar(null)}><Close /></IconButton></Tooltip>
                        </Box>
                    </Paper>

                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, mb: 2.5 }}>
                        <KpiTile titulo="Em aberto" valor={resumo.abertas} icon={AssignmentOutlined} cor={theme.palette.primary.main} ajuda="cautelas abertas" loading={carregando} onClick={() => setAba('abertas')} ativo={aba === 'abertas'} />
                        <KpiTile titulo="Sem assinatura" valor={resumo.semAssinatura} icon={DrawOutlined} cor={theme.palette.secondary.main} ajuda="aguardando o militar" loading={carregando} />
                        <KpiTile titulo="Atrasadas" valor={resumo.atrasadas} icon={AlarmOutlined} cor={theme.palette.error.main} ajuda="+7 dias sem justificativa" loading={carregando} />
                        <KpiTile titulo="Devolvidas" valor={resumo.devolvidas} icon={TaskAltOutlined} cor={theme.palette.success.main} ajuda="no histórico" loading={carregando} onClick={() => { setAba('historico'); setFiltroHist('devolvidas'); }} ativo={aba === 'historico' && filtroHist === 'devolvidas'} />
                    </Box>

                    <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, overflow: 'hidden' }}>
                        <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.success.main, theme.palette.mode === 'dark' ? 0.1 : 0.04), px: { xs: 0.5, sm: 1.5 }, display: 'flex', alignItems: 'center' }}>
                            <Tabs value={aba} onChange={(_, v) => setAba(v)} variant="scrollable" allowScrollButtonsMobile sx={{ flex: 1, '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3 } }}>
                                <Tab value="abertas" icon={<AssignmentOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Em aberto (${resumo.abertas})`} />
                                <Tab value="historico" icon={<HistoryOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Histórico (${movs.length})`} />
                            </Tabs>
                            {(aba === 'abertas' ? abertas : historico).length > 0 && (
                                <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => exportarMovimentacoes(aba === 'abertas' ? abertas : historico, `movimentacoes_${militar.full_name || militar.username}`)} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>Excel</Button>
                            )}
                        </Box>
                        <Box sx={{ p: { xs: 1, sm: 1.5 } }}>
                            {aba === 'abertas' ? (
                                <ResultList rows={abertas} columns={colunasAbertas} loading={carregando} onRowClick={setDetalhe} semBorda
                                    vazio={{ icon: TaskAltOutlined, titulo: 'Nenhuma cautela em aberto', descricao: 'Este militar não está com material do DEMOP.', cor: theme.palette.success.main }} />
                            ) : (
                                <>
                                    <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                                        <FiltroPilulas valor={filtroHist} onChange={setFiltroHist} sx={{ flex: 1, minWidth: 0 }} opcoes={FILTROS_HIST.map((f) => ({ valor: f.valor, label: f.label, cor: f.cor, contagem: contagemFiltro[f.valor] }))} />
                                        {categorias.length > 0 && (
                                            <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180, '& .MuiOutlinedInput-root': { borderRadius: 2.5 } }}>
                                                <MenuItem value="">Todas</MenuItem>
                                                {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                                            </TextField>
                                        )}
                                    </Box>
                                    <ResultList rows={historico} columns={colunasHistorico} loading={carregando} onRowClick={setDetalhe} semBorda
                                        vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nenhuma movimentação com este filtro.' : 'Este militar não tem movimentações registradas.' }} />
                                </>
                            )}
                        </Box>
                    </Paper>
                </>
            )}

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} agora={agora} onClose={() => setDetalhe(null)} onJustificar={setJustificando}
                podeEditarObs={role === 'admin' || role === 'admingeral'}
                onObsSalva={(mov, novo) => { setMovs((l) => l.map((x) => (x.id === mov.id ? { ...x, observacoes: novo } : x))); setDetalhe((d) => (d ? { ...d, observacoes: novo } : d)); }} />
            <JustificativaAtrasoDialog open={Boolean(justificando)} mov={justificando} onClose={() => setJustificando(null)} autor={autor}
                onSalvo={() => { if (militar) carregar(militar.id); setDetalhe(null); }} />
        </Box>
    );
}
