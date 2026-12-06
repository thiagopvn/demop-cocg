import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Paper, Tabs, Tab, Typography, Chip, Button, IconButton, Tooltip, TextField, MenuItem, alpha, useTheme } from '@mui/material';
import {
    LocalShippingOutlined, Inventory2Outlined, SwapHorizOutlined, FileDownloadOutlined, Refresh, Close, OpenInNew, LayersOutlined,
} from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useViaturasPesquisa, nomeViatura } from '../../hooks/useListasPesquisa';
import { fmtData, fmtHora, paraData } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { KpiTile } from '../../components/dashboard/PainelWidgets';
import { PageHeader, EstadoVazio, TipoChip, StatusChip, FiltroPilulas, CampoBusca, clamp } from '../../components/pesquisa/PesquisaUi';
import SeletorBusca from '../../components/pesquisa/SeletorBusca';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';

const FILTROS_MOV = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido', cor: 'warning' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido'), cor: 'success' },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída', cor: 'secondary' },
];

export default function PesquisaViatura() {
    const theme = useTheme();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const { itens: viaturas, loading: carregandoViaturas } = useViaturasPesquisa();
    const currentUser = useCurrentUser();

    const id = params.get('id');
    const viatura = useMemo(() => viaturas.find((v) => v.id === id) || null, [viaturas, id]);

    const [aba, setAba] = useState('alocados');
    const [filtroMov, setFiltroMov] = useState('todas');
    const [categoria, setCategoria] = useState('');
    const [busca, setBusca] = useState('');
    const [alocados, setAlocados] = useState([]);
    const [movs, setMovs] = useState([]);
    const [carregando, setCarregando] = useState(false);
    const [detalhe, setDetalhe] = useState(null);

    const selecionar = (v) => {
        const p = new URLSearchParams(params);
        if (v) p.set('id', v.id); else p.delete('id');
        setParams(p);
    };

    const carregar = useCallback(async (v) => {
        setCarregando(true);
        try {
            const [alocSnap, movSnap] = await Promise.all([
                getDocs(query(collection(db, 'viatura_materiais'), where('viatura_id', '==', v.id), where('status', '==', 'alocado'))),
                getDocs(query(collection(db, 'movimentacoes'), where('viatura', '==', v.id), orderBy('date', 'desc'))),
            ]);
            setAlocados(alocSnap.docs.map((d) => {
                const a = d.data();
                return {
                    id: d.id, origem: 'alocado', material_id: a.material_id, material_description: a.material_description, categoria: a.categoria || '',
                    quantity: a.quantidade || 1, date: a.data_alocacao, user_name: a.alocado_por_nome || 'Sistema', type: 'alocado', status: 'alocado',
                    viatura_description: nomeViatura(v),
                };
            }).sort((a, b) => String(a.material_description || '').localeCompare(String(b.material_description || ''), 'pt-BR')));
            setMovs(movSnap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (e) {
            console.error('Pesquisa por viatura:', e);
            setAlocados([]);
            setMovs([]);
        } finally {
            setCarregando(false);
        }
    }, []);

    useEffect(() => {
        setDetalhe(null);
        setFiltroMov('todas');
        setCategoria('');
        setBusca('');
        setAba('alocados');
        if (viatura) carregar(viatura); else { setAlocados([]); setMovs([]); }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [viatura?.id, carregar]);

    const resumo = useMemo(() => {
        const unidades = alocados.reduce((s, a) => s + (Number(a.quantity) || 0), 0);
        // Mesma conta da tela antiga: saídas + cautelas não devolvidas ligadas à viatura
        const emUso = movs.filter((m) => m.type === 'saída' || (m.type === 'cautela' && m.status !== 'devolvido')).reduce((s, m) => s + (Number(m.quantity) || 1), 0);
        return { itens: alocados.length, unidades, emUso, total: unidades + emUso };
    }, [alocados, movs]);

    const categorias = useMemo(() => [...new Set([...alocados, ...movs].map((m) => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [alocados, movs]);

    const filtrarTexto = useCallback((lista) => {
        const palavras = normalizar(busca).split(/\s+/).filter(Boolean);
        if (!palavras.length) return lista;
        return lista.filter((m) => { const t = normalizar(`${m.material_description || ''} ${m.user_name || ''} ${m.categoria || ''}`); return palavras.every((p) => t.includes(p)); });
    }, [busca]);

    const linhasAlocados = useMemo(() => filtrarTexto(alocados.filter((a) => !categoria || a.categoria === categoria)), [alocados, categoria, filtrarTexto]);
    const linhasMovs = useMemo(() => {
        const f = FILTROS_MOV.find((x) => x.valor === filtroMov) || FILTROS_MOV[0];
        return filtrarTexto(movs.filter((m) => f.teste(m) && (!categoria || m.categoria === categoria)));
    }, [movs, filtroMov, categoria, filtrarTexto]);
    const contagemFiltro = useMemo(() => Object.fromEntries(FILTROS_MOV.map((f) => [f.valor, movs.filter(f.teste).length])), [movs]);

    const colunasAlocados = [
        {
            key: 'material', label: 'Material', minWidth: 220,
            render: (a) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{a.material_description || '—'}</Typography>
                    {a.categoria && <Typography variant="caption" color="text.secondary">{a.categoria}</Typography>}
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'center', width: 70, render: (a) => <Chip size="small" color="info" label={a.quantity} sx={{ fontWeight: 800, minWidth: 40 }} /> },
        { key: 'por', label: 'Alocado por', minWidth: 150, render: (a) => <Typography variant="body2">{a.user_name}</Typography> },
        { key: 'data', label: 'Desde', minWidth: 110, render: (a) => <Typography variant="body2">{fmtData(a.date)}</Typography> },
    ];

    const colunasMovs = [
        { key: 'data', label: 'Data', minWidth: 110, render: (m) => <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        {
            key: 'material', label: 'Material', minWidth: 200,
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.</Typography>
                </Box>
            ),
        },
        { key: 'tipo', label: 'Tipo', minWidth: 110, render: (m) => <TipoChip type={m.type} /> },
        { key: 'resp', label: 'Responsável', minWidth: 150, render: (m) => <Typography variant="body2">{m.user_name || m.sender_name || '—'}</Typography> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusChip mov={m} /> },
    ];

    const ultimaMov = movs[0] ? paraData(movs[0].date) : null;

    return (
        <Box>
            <PageHeader icon={LocalShippingOutlined} cor={theme.palette.info.main} titulo="Consultar os materiais de cada viatura" subtitulo="Materiais alocados e movimentações ligadas à viatura" voltarPara="/search" />

            <Box sx={{ mb: 2.5, maxWidth: 860 }}>
                <SeletorBusca
                    itens={viaturas}
                    valor={viatura}
                    onChange={selecionar}
                    loading={carregandoViaturas}
                    autoFocus={!id}
                    icon={LocalShippingOutlined}
                    cor={theme.palette.info.main}
                    placeholder="Digite o prefixo ou o nome da viatura..."
                    textoBusca={(v) => `${v.prefixo || ''} ${v.description || ''} ${v.placa || ''}`}
                    titulo={nomeViatura}
                    subtitulo={(v) => [v.placa, v.obm || v.OBM].filter(Boolean).join(' · ')}
                />
            </Box>

            {!id ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px dashed ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio icon={LocalShippingOutlined} cor={theme.palette.info.main} titulo="Escolha uma viatura" descricao="Digite o prefixo ou o nome no campo acima para ver os materiais alocados e as movimentações." />
                </Paper>
            ) : !viatura && !carregandoViaturas ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                    <EstadoVazio titulo="Viatura não encontrada" descricao="Ela pode ter sido excluída. Busque outra viatura." />
                </Paper>
            ) : viatura && (
                <>
                    <Paper elevation={0} sx={{ p: { xs: 1.5, sm: 2 }, mb: 2, borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', gap: 1.75, alignItems: 'center', flexWrap: 'wrap' }}>
                        <Box sx={{ width: 56, height: 56, borderRadius: 2.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(theme.palette.info.main, 0.12), color: 'info.main' }}>
                            <LocalShippingOutlined />
                        </Box>
                        <Box sx={{ flex: 1, minWidth: 200 }}>
                            <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.25 }}>{nomeViatura(viatura)}</Typography>
                            <Typography variant="body2" color="text.secondary">
                                {[viatura.placa, ultimaMov && `última movimentação em ${ultimaMov.toLocaleDateString('pt-BR')}`].filter(Boolean).join(' · ') || 'Viatura'}
                            </Typography>
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                            <Button size="small" variant="outlined" startIcon={<OpenInNew />} onClick={() => navigate(`/viatura/${viatura.id}`)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Abrir viatura</Button>
                            <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(viatura)} disabled={carregando}><Refresh /></IconButton></span></Tooltip>
                            <Tooltip title="Limpar"><IconButton onClick={() => selecionar(null)}><Close /></IconButton></Tooltip>
                        </Box>
                    </Paper>

                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, mb: 2.5 }}>
                        <KpiTile titulo="Itens alocados" valor={resumo.itens} icon={LayersOutlined} cor={theme.palette.info.main} ajuda="materiais diferentes" loading={carregando} onClick={() => setAba('alocados')} ativo={aba === 'alocados'} />
                        <KpiTile titulo="Unidades alocadas" valor={resumo.unidades} icon={Inventory2Outlined} cor={theme.palette.primary.main} ajuda="soma das quantidades" loading={carregando} />
                        <KpiTile titulo="Por movimentação" valor={resumo.emUso} icon={SwapHorizOutlined} cor={theme.palette.secondary.main} ajuda="saídas e cautelas abertas" loading={carregando} onClick={() => setAba('movs')} ativo={aba === 'movs'} />
                        <KpiTile titulo="Total em uso" valor={resumo.total} icon={LocalShippingOutlined} cor={theme.palette.success.main} ajuda="alocados + movimentações" loading={carregando} />
                    </Box>

                    <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, overflow: 'hidden' }}>
                        <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.info.main, theme.palette.mode === 'dark' ? 0.1 : 0.04), px: { xs: 0.5, sm: 1.5 }, display: 'flex', alignItems: 'center' }}>
                            <Tabs value={aba} onChange={(_, v) => setAba(v)} variant="scrollable" allowScrollButtonsMobile sx={{ flex: 1, '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3 } }}>
                                <Tab value="alocados" icon={<LayersOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Materiais alocados (${alocados.length})`} />
                                <Tab value="movs" icon={<SwapHorizOutlined sx={{ fontSize: 19 }} />} iconPosition="start" label={`Movimentações (${movs.length})`} />
                            </Tabs>
                            {(aba === 'alocados' ? linhasAlocados : linhasMovs).length > 0 && (
                                <Button size="small" startIcon={<FileDownloadOutlined />} onClick={() => exportarMovimentacoes(aba === 'alocados' ? linhasAlocados : linhasMovs, `materiais_viatura_${nomeViatura(viatura)}`)} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>Excel</Button>
                            )}
                        </Box>
                        <Box sx={{ p: { xs: 1, sm: 1.5 } }}>
                            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                                <Box sx={{ flex: '1 1 240px', minWidth: 0 }}>
                                    <CampoBusca value={busca} onChange={setBusca} placeholder="Filtrar por material ou responsável..." />
                                </Box>
                                {categorias.length > 0 && (
                                    <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180, '& .MuiOutlinedInput-root': { borderRadius: 2.5 } }}>
                                        <MenuItem value="">Todas</MenuItem>
                                        {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                                    </TextField>
                                )}
                            </Box>
                            {aba === 'movs' && (
                                <FiltroPilulas valor={filtroMov} onChange={setFiltroMov} sx={{ mb: 1.5 }} opcoes={FILTROS_MOV.map((f) => ({ valor: f.valor, label: f.label, cor: f.cor, contagem: contagemFiltro[f.valor] }))} />
                            )}
                            {aba === 'alocados' ? (
                                <ResultList rows={linhasAlocados} columns={colunasAlocados} loading={carregando} onRowClick={setDetalhe} semBorda
                                    vazio={{ icon: LayersOutlined, titulo: 'Nenhum material alocado', descricao: alocados.length ? 'Nada bate com o filtro.' : 'Esta viatura não tem materiais alocados.' }} />
                            ) : (
                                <ResultList rows={linhasMovs} columns={colunasMovs} loading={carregando} onRowClick={setDetalhe} semBorda
                                    vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nada bate com o filtro.' : 'Não há movimentações ligadas a esta viatura.' }} />
                            )}
                        </Box>
                    </Paper>
                </>
            )}

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} onClose={() => setDetalhe(null)}
                podeEditarObs={currentUser.role === 'admin' || currentUser.role === 'admingeral'}
                onObsSalva={(mov, novo) => { setMovs((l) => l.map((x) => (x.id === mov.id ? { ...x, observacoes: novo } : x))); setDetalhe((d) => (d ? { ...d, observacoes: novo } : d)); }} />
        </Box>
    );
}
