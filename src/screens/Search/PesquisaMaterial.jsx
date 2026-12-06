import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Paper, Tabs, Tab, Typography, Chip, Button, IconButton, Tooltip, Avatar, alpha, useTheme } from '@mui/material';
import {
    Inventory2Outlined, WarehouseOutlined, PersonOutline, LocalShippingOutlined, BuildOutlined, ForumOutlined,
    FileDownloadOutlined, Refresh, OpenInNew, Close, HistoryOutlined,
} from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { useMaterials } from '../../contexts/MaterialContext';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useAgora } from '../../hooks/useCautelasAbertas';
import { getQtdInoperante, getTotalUnidades } from '../../utils/materialStatus';
import { fmtData, fmtHora, isCautelaAberta, paraData } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { linkCobranca } from '../../services/cautelaService';
import { KpiTile } from '../../components/dashboard/PainelWidgets';
import { PageHeader, EstadoVazio, TipoChip, StatusChip, AssinaturaChip, BotaoWhatsApp, FiltroPilulas, clamp } from '../../components/pesquisa/PesquisaUi';
import SeletorBusca from '../../components/pesquisa/SeletorBusca';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import { PrazoChip, JustificativaCelula } from '../../components/cautelas/PrazoCautela';
import JustificativaAtrasoDialog from '../../components/cautelas/JustificativaAtrasoDialog';
import BuscaPorFoto from '../../components/BuscaPorFoto';

const FILTROS_HIST = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido', cor: 'warning' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido'), cor: 'success' },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída', cor: 'secondary' },
    { valor: 'viatura', label: 'Com viatura', teste: (m) => Boolean(m.viatura_description && String(m.viatura_description).trim()), cor: 'info' },
    { valor: 'reparo', label: 'Reparo', teste: (m) => m.type === 'reparo', cor: 'warning' },
    { valor: 'entradas', label: 'Entradas', teste: (m) => m.type === 'entrada', cor: 'info' },
];

const ordenarPorData = (lista, campo) => [...lista].sort((a, b) => (paraData(b[campo])?.getTime() || 0) - (paraData(a[campo])?.getTime() || 0));

export default function PesquisaMaterial() {
    const theme = useTheme();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const { materials, loading: carregandoMateriais } = useMaterials();
    const currentUser = useCurrentUser();
    const agora = useAgora();

    const id = params.get('id');
    const material = useMemo(() => materials.find((m) => m.id === id) || null, [materials, id]);

    const [aba, setAba] = useState('com_quem');
    const [filtroHist, setFiltroHist] = useState('todas');
    const [movs, setMovs] = useState([]);
    const [alocacoes, setAlocacoes] = useState([]);
    const [carregando, setCarregando] = useState(false);
    const [detalhe, setDetalhe] = useState(null);
    const [justificando, setJustificando] = useState(null);

    const role = currentUser.role;
    const autor = { userId: currentUser.userId, nome: currentUser.fullName || currentUser.username, username: currentUser.username };

    const selecionar = (m) => {
        const p = new URLSearchParams(params);
        if (m) p.set('id', m.id); else p.delete('id');
        setParams(p);
    };

    const carregar = useCallback(async (materialId) => {
        setCarregando(true);
        try {
            const [movSnap, alocSnap] = await Promise.all([
                getDocs(query(collection(db, 'movimentacoes'), where('material', '==', materialId), orderBy('date', 'desc'))),
                getDocs(query(collection(db, 'viatura_materiais'), where('material_id', '==', materialId), where('status', '==', 'alocado'))),
            ]);
            setMovs(movSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
            setAlocacoes(ordenarPorData(alocSnap.docs.map((d) => {
                const a = d.data();
                return {
                    id: d.id, origem: 'alocado', viatura_id: a.viatura_id, viatura_prefixo: a.viatura_prefixo,
                    viatura_description: `${a.viatura_prefixo || ''} - ${a.viatura_description || ''}`.trim().replace(/^- /, '').replace(/ -$/, ''),
                    categoria: a.categoria || '', quantity: a.quantidade || 1, date: a.data_alocacao, user_name: a.alocado_por_nome || 'Sistema',
                    material_description: a.material_description, type: 'alocado', status: 'alocado',
                };
            }), 'date'));
        } catch (e) {
            console.error('Pesquisa por material:', e);
            setMovs([]);
            setAlocacoes([]);
        } finally {
            setCarregando(false);
            setCarregadoPara(materialId);
        }
    }, []);

    useEffect(() => {
        setDetalhe(null);
        setFiltroHist('todas');
        if (id) carregar(id); else { setMovs([]); setAlocacoes([]); }
    }, [id, carregar]);

    const cautelasAbertas = useMemo(() => movs.filter(isCautelaAberta), [movs]);
    const historico = useMemo(() => {
        const f = FILTROS_HIST.find((x) => x.valor === filtroHist) || FILTROS_HIST[0];
        return movs.filter(f.teste);
    }, [movs, filtroHist]);

    const resumo = useMemo(() => ({
        comMilitares: cautelasAbertas.reduce((s, m) => s + (Number(m.quantity) || 0), 0),
        emViaturas: alocacoes.reduce((s, a) => s + (Number(a.quantity) || 0), 0),
    }), [cautelasAbertas, alocacoes]);

    // Aba inicial (uma vez por material, após a 1ª carga): com quem está > viaturas > histórico
    const abaEscolhidaPara = useRef(null);
    const [carregadoPara, setCarregadoPara] = useState(null);
    useEffect(() => {
        if (!id || carregadoPara !== id || abaEscolhidaPara.current === id) return;
        abaEscolhidaPara.current = id;
        setAba(cautelasAbertas.length > 0 ? 'com_quem' : alocacoes.length > 0 ? 'viaturas' : 'historico');
    }, [id, carregadoPara, cautelasAbertas.length, alocacoes.length]);

    const colunasCautelas = [
        {
            key: 'militar', label: 'Militar', minWidth: 180,
            render: (m) => (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.user_name || '—'}</Typography>
                        {m.user_rg && <Typography variant="caption" color="text.secondary">RG {m.user_rg}</Typography>}
                    </Box>
                    <BotaoWhatsApp telefone={m.telefone_responsavel} />
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'center', width: 70, render: (m) => <Chip size="small" label={m.quantity} sx={{ fontWeight: 800 }} /> },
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
        { key: 'obs', label: 'Observação do atraso', minWidth: 240, width: 320, render: (m) => <JustificativaCelula mov={m} agora={agora} onJustificar={setJustificando} /> },
        {
            key: 'acoes', label: '', align: 'right', width: 60,
            render: (m) => m.user ? (
                <Tooltip title={m.signed ? 'Cobrar devolução pelo chat' : 'Cobrar assinatura pelo chat'}>
                    <IconButton size="small" color="primary" onClick={(e) => { e.stopPropagation(); navigate(linkCobranca(m, m.signed ? 'devolucao' : 'assinatura')); }}><ForumOutlined fontSize="small" /></IconButton>
                </Tooltip>
            ) : null,
        },
    ];

    const colunasViaturas = [
        {
            key: 'viatura', label: 'Viatura', minWidth: 200,
            render: (a) => (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <LocalShippingOutlined sx={{ color: 'info.main', fontSize: 20 }} />
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{a.viatura_description || '—'}</Typography>
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'center', width: 70, render: (a) => <Chip size="small" color="info" label={a.quantity} sx={{ fontWeight: 800 }} /> },
        { key: 'por', label: 'Alocado por', minWidth: 150, render: (a) => <Typography variant="body2">{a.user_name}</Typography> },
        { key: 'data', label: 'Desde', minWidth: 110, render: (a) => <Typography variant="body2">{fmtData(a.date)}</Typography> },
        {
            key: 'abrir', label: '', align: 'right', width: 60,
            render: (a) => a.viatura_id ? (
                <Tooltip title="Abrir a viatura">
                    <IconButton size="small" onClick={(e) => { e.stopPropagation(); navigate(`/viatura/${a.viatura_id}`); }}><OpenInNew fontSize="small" /></IconButton>
                </Tooltip>
            ) : null,
        },
    ];

    const colunasHistorico = [
        { key: 'data', label: 'Data', minWidth: 110, render: (m) => <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        { key: 'tipo', label: 'Tipo', minWidth: 120, render: (m) => <TipoChip type={m.type} /> },
        {
            key: 'quem', label: 'Militar / viatura', minWidth: 180,
            render: (m) => (
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.user_name || m.viatura_description || m.repairLocation || '—'}</Typography>
                    {m.user_name && m.viatura_description && <Typography variant="caption" color="text.secondary">{m.viatura_description}</Typography>}
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'center', width: 60, render: (m) => <Typography variant="body2" sx={{ fontWeight: 800 }}>{m.quantity ?? '—'}</Typography> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusChip mov={m} /> },
        { key: 'por', label: 'Registrada por', minWidth: 130, render: (m) => <Typography variant="caption" color="text.secondary">{m.sender_name || '—'}</Typography> },
    ];

    const contagemFiltro = useMemo(() => Object.fromEntries(FILTROS_HIST.map((f) => [f.valor, movs.filter(f.teste).length])), [movs]);

    return (
        <Box>
            <PageHeader
                icon={Inventory2Outlined}
                titulo="Consultar localização de determinado material"
                subtitulo="Quem está com ele, em quais viaturas e o histórico completo"
                voltarPara="/search"
            />

            <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 2.5, maxWidth: 860 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <SeletorBusca
                        itens={materials}
                        valor={material}
                        onChange={selecionar}
                        loading={carregandoMateriais}
                        autoFocus={!id}
                        icon={Inventory2Outlined}
                        placeholder="Digite o nome do material..."
                        textoBusca={(m) => `${m.description || ''} ${m.categoria || ''}`}
                        titulo={(m) => m.description}
                        subtitulo={(m) => [m.categoria, `${Number(m.estoque_atual) || 0} disponível(is)`].filter(Boolean).join(' · ')}
                        imagem={(m) => m.image_url}
                    />
                </Box>
                {['admin', 'admingeral', 'BensPatrimoniais'].includes(role) && (
                    <BuscaPorFoto variant="button" onSelecionarMaterial={selecionar} onTermo={(termo) => { const n = normalizar(termo); const achado = materials.find((x) => normalizar(x.description).includes(n)); if (achado) selecionar(achado); }} />
                )}
            </Box>

            {!id ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px dashed ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio icon={Inventory2Outlined} cor={theme.palette.primary.main} titulo="Escolha um material" descricao="Digite o nome no campo acima (ou use a câmera). Você verá quem está com ele, em quais viaturas está alocado e todas as movimentações." />
                </Paper>
            ) : !material && !carregandoMateriais ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio titulo="Material não encontrado" descricao="Ele pode ter sido excluído. Busque outro material." />
                </Paper>
            ) : material && (
                <>
                    <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, mb: 2, borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', gap: 1.75, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Avatar src={material.image_url || undefined} variant="rounded" sx={{ width: 56, height: 56, bgcolor: alpha(theme.palette.primary.main, 0.1), color: 'primary.main' }}>
                            <Inventory2Outlined />
                        </Avatar>
                        <Box sx={{ flex: 1, minWidth: 200 }}>
                            <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{material.description}</Typography>
                            <Box sx={{ display: 'flex', gap: 0.75, mt: 0.5, flexWrap: 'wrap' }}>
                                {material.categoria && <Chip size="small" label={material.categoria} variant="outlined" />}
                                <Chip size="small" label={`${getTotalUnidades(material)} no total`} variant="outlined" />
                            </Box>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 0.5 }}>
                            <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(material.id)} disabled={carregando}><Refresh /></IconButton></span></Tooltip>
                            <Tooltip title="Limpar"><IconButton onClick={() => selecionar(null)}><Close /></IconButton></Tooltip>
                        </Box>
                    </Paper>

                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, mb: 2.5 }}>
                        <KpiTile titulo="No DEMOP" valor={Number(material.estoque_atual) || 0} icon={WarehouseOutlined} cor={theme.palette.success.main} ajuda="disponível agora" />
                        <KpiTile titulo="Com militares" valor={resumo.comMilitares} icon={PersonOutline} cor={theme.palette.secondary.main} ajuda={`${cautelasAbertas.length} cautela(s) aberta(s)`} loading={carregando} onClick={() => setAba('com_quem')} ativo={aba === 'com_quem'} />
                        <KpiTile titulo="Em viaturas" valor={resumo.emViaturas} icon={LocalShippingOutlined} cor={theme.palette.info.main} ajuda={`${alocacoes.length} viatura(s)`} loading={carregando} onClick={() => setAba('viaturas')} ativo={aba === 'viaturas'} />
                        <KpiTile titulo="Inoperantes" valor={getQtdInoperante(material)} icon={BuildOutlined} cor={theme.palette.warning.main} ajuda="em reparo / inoperante" />
                    </Box>

                    <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, overflow: 'hidden' }}>
                        <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.1 : 0.03), px: { xs: 0.5, sm: 1.5 }, display: 'flex', alignItems: 'center' }}>
                            <Tabs value={aba} onChange={(_, v) => setAba(v)} variant="scrollable" allowScrollButtonsMobile sx={{ flex: 1, '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3 } }}>
                                <Tab value="com_quem" icon={<PersonOutline sx={{ fontSize: 19 }} />} iconPosition="start" label={`Com quem está (${cautelasAbertas.length})`} />
                                <Tab value="viaturas" icon={<LocalShippingOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Em viaturas (${alocacoes.length})`} />
                                <Tab value="historico" icon={<HistoryOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Histórico (${movs.length})`} />
                            </Tabs>
                            {aba === 'historico' && historico.length > 0 && (
                                <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => exportarMovimentacoes(historico, `movimentacoes_${material.description}`)} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>Excel</Button>
                            )}
                            {aba === 'viaturas' && alocacoes.length > 0 && (
                                <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => exportarMovimentacoes(alocacoes, `material_viaturas_${material.description}`)} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>Excel</Button>
                            )}
                            {aba === 'com_quem' && cautelasAbertas.length > 0 && (
                                <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => exportarMovimentacoes(cautelasAbertas, `cautelas_abertas_${material.description}`)} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>Excel</Button>
                            )}
                        </Box>
                        <Box sx={{ p: { xs: 1, sm: 1.5 } }}>
                            {aba === 'com_quem' && (
                                <ResultList rows={cautelasAbertas} columns={colunasCautelas} loading={carregando} onRowClick={setDetalhe} semBorda
                                    vazio={{ icon: PersonOutline, titulo: 'Ninguém está com este material', descricao: 'Não há cautela em aberto para ele.' }} />
                            )}
                            {aba === 'viaturas' && (
                                <ResultList rows={alocacoes} columns={colunasViaturas} loading={carregando} onRowClick={setDetalhe} semBorda
                                    vazio={{ icon: LocalShippingOutlined, titulo: 'Não está alocado em viatura', descricao: 'Veja também o filtro “Com viatura” no histórico.' }} />
                            )}
                            {aba === 'historico' && (
                                <>
                                    <FiltroPilulas valor={filtroHist} onChange={setFiltroHist} sx={{ mb: 1.5 }} opcoes={FILTROS_HIST.map((f) => ({ valor: f.valor, label: f.label, cor: f.cor, contagem: contagemFiltro[f.valor] }))} />
                                    <ResultList rows={historico} columns={colunasHistorico} loading={carregando} onRowClick={setDetalhe} semBorda
                                        vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nenhuma movimentação com este filtro.' : 'Este material não tem movimentações registradas.' }} />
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
                onSalvo={() => { if (material) carregar(material.id); setDetalhe(null); }} />
        </Box>
    );
}
