import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Tabs, Tab, Typography, Button, IconButton, Tooltip, Avatar } from '@mui/material';
import { Inventory2Outlined, ForumOutlined, FileDownloadOutlined, Refresh, OpenInNew } from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { useMaterials } from '../../contexts/MaterialContext';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useAgora, useMensagensCobranca } from '../../hooks/useCautelasAbertas';
import { getQtdInoperante, getTotalUnidades } from '../../utils/materialStatus';
import { aplicarComentario, emPrazoLongo, fmtData, fmtHora, isCautelaAberta, paraData } from '../../utils/cautelaPrazo';
import { linkCobranca } from '../../services/cautelaService';
import { BotaoPrazoLongo } from '../../dialogs/PrazoLongoDialog';
import { PageHeader, Resumo, EstadoVazio, TipoRotulo, StatusRotulo, AssinaturaRotulo, BotaoWhatsApp, FiltroPilulas, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import { PrazoChip, ComentarioCelula } from '../../components/cautelas/PrazoCautela';

const FILTROS_HIST = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido') },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída' },
    { valor: 'viatura', label: 'Com viatura', teste: (m) => Boolean(m.viatura_description && String(m.viatura_description).trim()) },
    { valor: 'reparo', label: 'Reparo', teste: (m) => m.type === 'reparo' },
    { valor: 'entradas', label: 'Entradas', teste: (m) => m.type === 'entrada' },
];

const ordenarPorData = (lista, campo) => [...lista].sort((a, b) => (paraData(b[campo])?.getTime() || 0) - (paraData(a[campo])?.getTime() || 0));

export default function PesquisaMaterial() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { materials, loading: carregandoMateriais } = useMaterials();
    const currentUser = useCurrentUser();
    const agora = useAgora();
    const textosWhatsApp = useMensagensCobranca(); // tudo o que está com o militar, não só este material

    const id = params.get('id');
    const material = useMemo(() => materials.find((m) => m.id === id) || null, [materials, id]);

    const [aba, setAba] = useState('com_quem');
    const [filtroHist, setFiltroHist] = useState('todas');
    const [movs, setMovs] = useState([]);
    const [alocacoes, setAlocacoes] = useState([]);
    const [carregando, setCarregando] = useState(false);
    const [aberto, setAberto] = useState(null); // { id, mov, comentar }

    const role = currentUser.role;
    // Detalhes sempre com a versão mais nova do registro (ex.: depois de comentar)
    const detalhe = aberto ? (movs.find((x) => x.id === aberto.id) || aberto.mov) : null;
    const setDetalhe = (mov) => setAberto(mov ? { id: mov.id, mov, comentar: false } : null);
    const comentar = (mov) => setAberto({ id: mov.id, mov, comentar: true });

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
        setAberto(null);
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
                    {textosWhatsApp && <BotaoWhatsApp telefone={m.telefone_responsavel} texto={textosWhatsApp.get(m.user)} />}
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'right', width: 70, ordenar: (m) => Number(m.quantity) || 0, render: (m) => <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{m.quantity}</Typography> },
        {
            key: 'data', label: 'Cautelada em', minWidth: 130, ordenar: (m) => paraData(m.date)?.getTime() || 0,
            render: (m) => (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, alignItems: 'flex-start' }}>
                    <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)}</Typography>
                    <PrazoChip mov={m} agora={agora} />
                </Box>
            ),
        },
        { key: 'assin', label: 'Assinatura', minWidth: 120, render: (m) => <AssinaturaRotulo signed={m.signed} /> },
        { key: 'obs', label: 'Comentários', minWidth: 240, width: 340, render: (m) => <ComentarioCelula mov={m} agora={agora} onComentar={comentar} /> },
        {
            key: 'acoes', label: '', align: 'right', width: 60,
            render: (m) => m.user && !(m.signed && emPrazoLongo(m, agora)) ? (
                <Tooltip title={m.signed ? 'Cobrar devolução pelo chat' : 'Cobrar assinatura pelo chat'}>
                    <IconButton size="small" aria-label={m.signed ? 'Cobrar devolução pelo chat' : 'Cobrar assinatura pelo chat'} onClick={(e) => { e.stopPropagation(); navigate(linkCobranca(m, m.signed ? 'devolucao' : 'assinatura')); }}><ForumOutlined fontSize="small" /></IconButton>
                </Tooltip>
            ) : null,
        },
    ];

    const colunasViaturas = [
        {
            key: 'viatura', label: 'Viatura', minWidth: 200,
            ordenar: (a) => a.viatura_description || '',
            render: (a) => <Typography variant="body2" sx={{ fontWeight: 600 }}>{a.viatura_description || '—'}</Typography>,
        },
        { key: 'qtd', label: 'Qtd', align: 'right', width: 70, ordenar: (a) => Number(a.quantity) || 0, render: (a) => <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{a.quantity}</Typography> },
        { key: 'por', label: 'Alocado por', minWidth: 150, render: (a) => <Typography variant="body2">{a.user_name}</Typography> },
        { key: 'data', label: 'Desde', minWidth: 110, render: (a) => <Typography variant="body2">{fmtData(a.date)}</Typography> },
        {
            key: 'abrir', label: '', align: 'right', width: 60,
            render: (a) => a.viatura_id ? (
                <Tooltip title="Abrir a viatura">
                    <IconButton size="small" aria-label="Abrir a viatura" onClick={(e) => { e.stopPropagation(); navigate(`/viatura/${a.viatura_id}`); }}><OpenInNew fontSize="small" /></IconButton>
                </Tooltip>
            ) : null,
        },
    ];

    const colunasHistorico = [
        { key: 'data', label: 'Data', minWidth: 130, ordenar: (m) => paraData(m.date)?.getTime() || 0, render: (m) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        { key: 'tipo', label: 'Tipo', minWidth: 130, render: (m) => <TipoRotulo type={m.type} /> },
        {
            key: 'quem', label: 'Militar / viatura', minWidth: 180,
            render: (m) => (
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.user_name || m.viatura_description || m.repairLocation || '—'}</Typography>
                    {m.user_name && m.viatura_description && <Typography variant="caption" color="text.secondary">{m.viatura_description}</Typography>}
                </Box>
            ),
        },
        { key: 'qtd', label: 'Qtd', align: 'right', width: 60, render: (m) => <Typography variant="body2" sx={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{m.quantity ?? '—'}</Typography> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusRotulo mov={m} /> },
        { key: 'por', label: 'Registrada por', minWidth: 130, render: (m) => <Typography variant="caption" color="text.secondary">{m.sender_name || '—'}</Typography> },
    ];

    const contagemFiltro = useMemo(() => Object.fromEntries(FILTROS_HIST.map((f) => [f.valor, movs.filter(f.teste).length])), [movs]);

    const exportar = {
        com_quem: [cautelasAbertas, 'cautelas_abertas'],
        viaturas: [alocacoes, 'material_viaturas'],
        historico: [historico, 'movimentacoes'],
    }[aba];

    return (
        <Box>
            {!id ? (
                <EstadoVazio titulo="Qual material?" descricao="Digite o nome no campo de busca acima (ou use a câmera). A ficha mostra quem está com ele, em quais viaturas está e todas as movimentações." />
            ) : !material && !carregandoMateriais ? (
                <EstadoVazio titulo="Material não encontrado" descricao="Ele pode ter sido excluído. Busque outro material no campo acima." />
            ) : material && (
                <>
                    <PageHeader
                        antes={<Avatar src={material.image_url || undefined} variant="rounded" sx={{ width: 52, height: 52, bgcolor: 'action.hover', color: 'text.secondary' }}><Inventory2Outlined /></Avatar>}
                        titulo={material.description}
                        subtitulo={[material.categoria, `${getTotalUnidades(material)} no total`].filter(Boolean).join(' · ')}
                        acoes={(
                            <>
                                <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(material.id)} disabled={carregando} aria-label="Recarregar"><Refresh /></IconButton></span></Tooltip>
                                <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={exportar[0].length === 0} onClick={() => exportarMovimentacoes(exportar[0], `${exportar[1]}_${material.description}`)} sx={{ textTransform: 'none', fontWeight: 700 }}>Excel</Button>
                            </>
                        )}
                    />

                    <Resumo
                        loading={carregando}
                        itens={[
                            { label: 'no DEMOP, disponíveis', valor: Number(material.estoque_atual) || 0, carrega: false },
                            { label: `com militares (${cautelasAbertas.length} ${cautelasAbertas.length === 1 ? 'cautela' : 'cautelas'})`, valor: resumo.comMilitares, onClick: () => setAba('com_quem'), ativo: aba === 'com_quem' },
                            { label: `em viaturas (${alocacoes.length})`, valor: resumo.emViaturas, onClick: () => setAba('viaturas'), ativo: aba === 'viaturas' },
                            { label: 'inoperantes', valor: getQtdInoperante(material), carrega: false, cor: 'warning.dark' },
                        ]}
                    />

                    <Tabs value={aba} onChange={(_, v) => setAba(v)} variant="scrollable" allowScrollButtonsMobile sx={{ mb: 1.5, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, minWidth: 0 } }}>
                        <Tab value="com_quem" label={`Com quem está (${cautelasAbertas.length})`} />
                        <Tab value="viaturas" label={`Em viaturas (${alocacoes.length})`} />
                        <Tab value="historico" label={`Histórico (${movs.length})`} />
                    </Tabs>

                    {aba === 'com_quem' && (
                        <ResultList rows={cautelasAbertas} columns={colunasCautelas} loading={carregando} onRowClick={setDetalhe}
                            vazio={{ titulo: 'Ninguém está com este material', descricao: 'Não há cautela em aberto para ele.' }} />
                    )}
                    {aba === 'viaturas' && (
                        <ResultList rows={alocacoes} columns={colunasViaturas} loading={carregando} onRowClick={setDetalhe}
                            vazio={{ titulo: 'Não está alocado em viatura', descricao: 'Veja também o filtro “Com viatura” no histórico.' }} />
                    )}
                    {aba === 'historico' && (
                        <>
                            <FiltroPilulas valor={filtroHist} onChange={setFiltroHist} rotulo="Tipo de movimentação" sx={{ mb: 1.5 }} opcoes={FILTROS_HIST.map((f) => ({ valor: f.valor, label: f.label, contagem: contagemFiltro[f.valor] }))} />
                            <ResultList rows={historico} columns={colunasHistorico} loading={carregando} onRowClick={setDetalhe}
                                vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nenhuma movimentação com este filtro.' : 'Este material não tem movimentações registradas.' }} />
                        </>
                    )}
                </>
            )}

            <MovDetalhesDrawer open={Boolean(detalhe)} mov={detalhe} agora={agora} focoComentario={Boolean(aberto?.comentar)} onClose={() => setAberto(null)}
                acoes={isCautelaAberta(detalhe) && <BotaoPrazoLongo mov={detalhe} onSalvo={() => carregar(id)} />}
                podeEditarObs={role === 'admin' || role === 'admingeral'}
                onObsSalva={(mov, novo) => setMovs((l) => l.map((x) => (x.id === mov.id ? { ...x, observacoes: novo } : x)))}
                onComentado={(mov, registro) => setMovs((l) => l.map((x) => (x.id === mov.id ? aplicarComentario(x, registro) : x)))} />
        </Box>
    );
}
