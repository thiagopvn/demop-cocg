import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Tabs, Tab, Typography, Button, IconButton, Tooltip, TextField, MenuItem } from '@mui/material';
import { FileDownloadOutlined, Refresh, OpenInNew } from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useViaturasPesquisa, nomeViatura } from '../../hooks/useListasPesquisa';
import { aplicarComentario, fmtData, fmtHora, paraData } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { PageHeader, Resumo, EstadoVazio, TipoRotulo, StatusRotulo, FiltroPilulas, CampoBusca, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';

const FILTROS_MOV = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido') },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída' },
];

/** Ficha de uma viatura: materiais alocados e movimentações ligadas a ela. Chega-se aqui pelo campo de busca. */
export default function PesquisaViatura() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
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
    const [abertoId, setAbertoId] = useState(null);
    const [abertoMov, setAbertoMov] = useState(null);
    // Detalhes sempre com a versão mais nova do registro (ex.: depois de comentar)
    const detalhe = abertoId ? (movs.find((x) => x.id === abertoId) || abertoMov) : null;
    const setDetalhe = useCallback((mov) => { setAbertoId(mov?.id || null); setAbertoMov(mov || null); }, []);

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
    }, [viatura?.id, carregar, setDetalhe]);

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
            key: 'material', label: 'Material', minWidth: 220, ordenar: (a) => a.material_description || '',
            render: (a) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{a.material_description || '—'}</Typography>
                    {a.categoria && <Typography variant="caption" color="text.secondary">{a.categoria}</Typography>}
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'right', width: 70, ordenar: (a) => Number(a.quantity) || 0, render: (a) => <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{a.quantity}</Typography> },
        { key: 'por', label: 'Alocado por', minWidth: 150, render: (a) => <Typography variant="body2">{a.user_name}</Typography> },
        { key: 'data', label: 'Desde', minWidth: 110, ordenar: (a) => paraData(a.date)?.getTime() || 0, render: (a) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(a.date)}</Typography> },
    ];

    const colunasMovs = [
        { key: 'data', label: 'Data', minWidth: 130, ordenar: (m) => paraData(m.date)?.getTime() || 0, render: (m) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        {
            key: 'material', label: 'Material', minWidth: 200, ordenar: (m) => m.material_description || '',
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.</Typography>
                </Box>
            ),
        },
        { key: 'tipo', label: 'Tipo', minWidth: 110, render: (m) => <TipoRotulo type={m.type} /> },
        { key: 'resp', label: 'Responsável', minWidth: 150, render: (m) => <Typography variant="body2">{m.user_name || m.sender_name || '—'}</Typography> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusRotulo mov={m} /> },
    ];

    const ultimaMov = movs[0] ? paraData(movs[0].date) : null;

    const listaAtual = aba === 'alocados' ? linhasAlocados : linhasMovs;

    if (!id) {
        return <EstadoVazio titulo="Qual viatura?" descricao="Digite o prefixo ou o nome no campo de busca acima. A ficha mostra os materiais alocados e as movimentações ligadas a ela." />;
    }
    if (!viatura) {
        return carregandoViaturas ? null : <EstadoVazio titulo="Viatura não encontrada" descricao="Ela pode ter sido excluída. Busque outra viatura no campo acima." />;
    }

    return (
        <Box>
            <PageHeader
                titulo={nomeViatura(viatura)}
                subtitulo={[viatura.placa, ultimaMov && `última movimentação em ${ultimaMov.toLocaleDateString('pt-BR')}`].filter(Boolean).join(' · ') || 'Viatura'}
                acoes={(
                    <>
                        <Button variant="outlined" startIcon={<OpenInNew />} onClick={() => navigate(`/viatura/${viatura.id}`)} sx={{ textTransform: 'none', fontWeight: 700 }}>Abrir a viatura</Button>
                        <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(viatura)} disabled={carregando} aria-label="Recarregar"><Refresh /></IconButton></span></Tooltip>
                        <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={listaAtual.length === 0} onClick={() => exportarMovimentacoes(listaAtual, `materiais_viatura_${nomeViatura(viatura)}`)} sx={{ textTransform: 'none', fontWeight: 700 }}>Excel</Button>
                    </>
                )}
            />

            <Resumo
                loading={carregando}
                itens={[
                    { label: resumo.itens === 1 ? 'material alocado' : 'materiais alocados', valor: resumo.itens, onClick: () => setAba('alocados'), ativo: aba === 'alocados' },
                    { label: 'unidades alocadas', valor: resumo.unidades },
                    { label: 'unidades por saída ou cautela', valor: resumo.emUso, onClick: () => setAba('movs'), ativo: aba === 'movs' },
                    { label: 'unidades no total', valor: resumo.total },
                ]}
            />

            <Tabs value={aba} onChange={(_, v) => setAba(v)} sx={{ mb: 1.5, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, minWidth: 0 } }}>
                <Tab value="alocados" label={`Materiais alocados (${alocados.length})`} />
                <Tab value="movs" label={`Movimentações (${movs.length})`} />
            </Tabs>

            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                <Box sx={{ flex: '1 1 240px', minWidth: 0, maxWidth: 520 }}>
                    <CampoBusca value={busca} onChange={setBusca} placeholder="Filtrar por material ou responsável" />
                </Box>
                {categorias.length > 0 && (
                    <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180 }}>
                        <MenuItem value="">Todas</MenuItem>
                        {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                    </TextField>
                )}
            </Box>
            {aba === 'movs' && (
                <FiltroPilulas valor={filtroMov} onChange={setFiltroMov} rotulo="Tipo de movimentação" sx={{ mb: 1.5 }} opcoes={FILTROS_MOV.map((f) => ({ valor: f.valor, label: f.label, contagem: contagemFiltro[f.valor] }))} />
            )}
            {aba === 'alocados' ? (
                <ResultList rows={linhasAlocados} columns={colunasAlocados} loading={carregando} onRowClick={setDetalhe}
                    vazio={{ titulo: 'Nenhum material alocado', descricao: alocados.length ? 'Nada bate com o filtro.' : 'Esta viatura não tem materiais alocados.' }} />
            ) : (
                <ResultList rows={linhasMovs} columns={colunasMovs} loading={carregando} onRowClick={setDetalhe}
                    vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nada bate com o filtro.' : 'Não há movimentações ligadas a esta viatura.' }} />
            )}

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} onClose={() => setDetalhe(null)}
                podeEditarObs={currentUser.role === 'admin' || currentUser.role === 'admingeral'}
                onObsSalva={(mov, novo) => setMovs((l) => l.map((x) => (x.id === mov.id ? { ...x, observacoes: novo } : x)))}
                onComentado={(mov, registro) => setMovs((l) => l.map((x) => (x.id === mov.id ? aplicarComentario(x, registro) : x)))} />
        </Box>
    );
}
