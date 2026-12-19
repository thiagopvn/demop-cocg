import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Tabs, Tab, Typography, Button, IconButton, Tooltip, TextField, MenuItem } from '@mui/material';
import { DrawOutlined, ForumOutlined, FileDownloadOutlined, Refresh } from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useAgora, useMensagensCobranca } from '../../hooks/useCautelasAbertas';
import { useUsuariosPesquisa } from '../../hooks/useListasPesquisa';
import { aplicarComentario, emPrazoLongo, fmtData, fmtHora, isCautelaAberta, paraData, situacaoPrazo } from '../../utils/cautelaPrazo';
import { linkCobranca } from '../../services/cautelaService';
import { BotaoPrazoLongo } from '../../dialogs/PrazoLongoDialog';
import { PageHeader, Resumo, EstadoVazio, TipoRotulo, StatusRotulo, AssinaturaRotulo, BotaoWhatsApp, FiltroPilulas, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import { PrazoChip, ComentarioCelula } from '../../components/cautelas/PrazoCautela';
import UserAvatar, { ROLE_LABELS } from '../../components/UserAvatar';

const FILTROS_HIST = [
    { valor: 'todas', label: 'Todas', teste: () => true },
    { valor: 'abertas', label: 'Cautelas abertas', teste: (m) => m.type === 'cautela' && m.status !== 'devolvido' && m.status !== 'transferido' },
    { valor: 'devolvidas', label: 'Devolvidas', teste: (m) => m.type === 'cautela' && (m.status === 'devolvido' || m.status === 'transferido') },
    { valor: 'saidas', label: 'Saídas', teste: (m) => m.type === 'saída' },
];

const ts = (v) => paraData(v)?.getTime() || 0;

/** Ficha de um militar: o que está com ele, o que falta assinar e o histórico. Chega-se aqui pelo campo de busca. */
export default function PesquisaMilitar() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const { itens: usuarios, loading: carregandoUsuarios } = useUsuariosPesquisa();
    const currentUser = useCurrentUser();
    const agora = useAgora();
    const textosWhatsApp = useMensagensCobranca();

    const id = params.get('id');
    const militar = useMemo(() => usuarios.find((u) => u.id === id) || null, [usuarios, id]);

    const [aba, setAba] = useState('abertas');
    const [filtroHist, setFiltroHist] = useState('todas');
    const [categoria, setCategoria] = useState('');
    const [movs, setMovs] = useState([]);
    const [carregando, setCarregando] = useState(false);
    const [aberto, setAberto] = useState(null); // { id, mov, comentar }

    const role = currentUser.role;
    // Detalhes sempre com a versão mais nova do registro (ex.: depois de comentar)
    const detalhe = aberto ? (movs.find((x) => x.id === aberto.id) || aberto.mov) : null;
    const verDetalhes = (mov) => setAberto({ id: mov.id, mov, comentar: false });
    const comentar = (mov) => setAberto({ id: mov.id, mov, comentar: true });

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
        setAberto(null);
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
            paraCobrar: abertas.filter((m) => !emPrazoLongo(m, agora)).length,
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

    const colMaterial = (sub) => ({
        key: 'material', label: 'Material', minWidth: 200, ordenar: (m) => m.material_description || '',
        render: (m) => (
            <Box>
                <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                <Typography variant="caption" color="text.secondary">{m.quantity} un.{sub(m) ? ` · ${sub(m)}` : ''}</Typography>
            </Box>
        ),
    });

    const colunasAbertas = [
        colMaterial((m) => m.categoria),
        {
            key: 'data', label: 'Cautelada em', minWidth: 140, ordenar: (m) => ts(m.date),
            render: (m) => (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, alignItems: 'flex-start' }}>
                    <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)}</Typography>
                    <PrazoChip mov={m} agora={agora} />
                    {m.sender_name && <Typography variant="caption" color="text.secondary" sx={clamp(1)}>por {m.sender_name}</Typography>}
                </Box>
            ),
        },
        { key: 'assin', label: 'Assinatura', minWidth: 120, render: (m) => <AssinaturaRotulo signed={m.signed} /> },
        { key: 'obs', label: 'Comentários', minWidth: 240, width: 360, render: (m) => <ComentarioCelula mov={m} agora={agora} onComentar={comentar} /> },
        {
            key: 'acoes', label: '', align: 'right', width: 56,
            render: (m) => {
                if (m.signed && emPrazoLongo(m, agora)) return null;
                const rotulo = m.signed ? 'Cobrar a devolução pelo chat' : 'Cobrar a assinatura pelo chat';
                return (
                    <Tooltip title={rotulo}>
                        <IconButton size="small" aria-label={rotulo} onClick={(e) => { e.stopPropagation(); navigate(linkCobranca(m, m.signed ? 'devolucao' : 'assinatura')); }}><ForumOutlined fontSize="small" /></IconButton>
                    </Tooltip>
                );
            },
        },
    ];

    const colunasHistorico = [
        { key: 'data', label: 'Data', minWidth: 130, ordenar: (m) => ts(m.date), render: (m) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography> },
        colMaterial((m) => m.viatura_description),
        { key: 'tipo', label: 'Tipo', minWidth: 130, render: (m) => <TipoRotulo type={m.type} /> },
        { key: 'status', label: 'Situação', minWidth: 140, render: (m) => <StatusRotulo mov={m} /> },
        { key: 'assin', label: 'Assinatura', minWidth: 120, render: (m) => (m.signed === undefined ? '—' : <AssinaturaRotulo signed={m.signed} />) },
        { key: 'devolvida', label: 'Devolvida em', minWidth: 120, ordenar: (m) => ts(m.returned_date), render: (m) => <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{m.returned_date ? fmtData(m.returned_date) : '—'}</Typography> },
        { key: 'obs', label: 'Comentários', minWidth: 220, width: 300, render: (m) => (m.type === 'cautela' ? <ComentarioCelula mov={m} agora={agora} onComentar={comentar} /> : null) },
    ];

    const listaAtual = aba === 'abertas' ? abertas : historico;

    if (!id) {
        return <EstadoVazio titulo="Qual militar?" descricao="Digite o nome ou o RG no campo de busca acima. A ficha mostra as cautelas em aberto, o que falta assinar e o histórico dele." />;
    }
    if (!militar) {
        return carregandoUsuarios ? null : <EstadoVazio titulo="Militar não encontrado" descricao="O cadastro pode ter sido excluído. Busque outro militar no campo acima." />;
    }

    return (
        <Box>
            <PageHeader
                antes={<UserAvatar src={militar.foto_url} name={militar.full_name} role={militar.role} size={52} />}
                titulo={militar.full_name || militar.username}
                subtitulo={(
                    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap', fontVariantNumeric: 'tabular-nums' }}>
                        {[militar.posto, militar.rg && `RG ${militar.rg}`, militar.OBM, ROLE_LABELS[militar.role], militar.telefone].filter(Boolean).join(' · ')}
                        {textosWhatsApp && <BotaoWhatsApp telefone={militar.telefone} texto={textosWhatsApp.get(militar.id)} />}
                    </Box>
                )}
                acoes={(
                    <>
                        {resumo.semAssinatura > 0 && <Button variant="outlined" startIcon={<DrawOutlined />} onClick={() => cobrar('assinatura')} sx={{ textTransform: 'none', fontWeight: 700 }}>Cobrar a assinatura</Button>}
                        {resumo.paraCobrar > 0 && <Button variant="outlined" startIcon={<ForumOutlined />} onClick={() => cobrar('devolucao')} sx={{ textTransform: 'none', fontWeight: 700 }}>Cobrar a devolução</Button>}
                        <Tooltip title="Recarregar"><span><IconButton onClick={() => carregar(militar.id)} disabled={carregando} aria-label="Recarregar"><Refresh /></IconButton></span></Tooltip>
                        <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={listaAtual.length === 0} onClick={() => exportarMovimentacoes(listaAtual, `movimentacoes_${militar.full_name || militar.username}`)} sx={{ textTransform: 'none', fontWeight: 700 }}>Excel</Button>
                    </>
                )}
            />

            <Resumo
                loading={carregando}
                itens={[
                    { label: resumo.abertas === 1 ? 'cautela em aberto' : 'cautelas em aberto', valor: resumo.abertas, onClick: () => setAba('abertas'), ativo: aba === 'abertas' },
                    { label: 'sem assinatura', valor: resumo.semAssinatura, cor: 'error.main' },
                    { label: 'atrasadas, sem justificativa', valor: resumo.atrasadas, cor: 'error.main' },
                    { label: 'já devolvidas', valor: resumo.devolvidas, onClick: () => { setAba('historico'); setFiltroHist('devolvidas'); }, ativo: aba === 'historico' && filtroHist === 'devolvidas' },
                ]}
            />

            <Tabs value={aba} onChange={(_, v) => setAba(v)} sx={{ mb: 1.5, borderBottom: '1px solid', borderColor: 'divider', '& .MuiTab-root': { textTransform: 'none', fontWeight: 600, minWidth: 0 } }}>
                <Tab value="abertas" label={`Em aberto (${resumo.abertas})`} />
                <Tab value="historico" label={`Histórico (${movs.length})`} />
            </Tabs>

            {aba === 'abertas' ? (
                <ResultList rows={abertas} columns={colunasAbertas} loading={carregando} onRowClick={verDetalhes}
                    vazio={{ titulo: 'Nenhuma cautela em aberto', descricao: 'Este militar não está com material do DEMOP.' }} />
            ) : (
                <>
                    <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: 1.5 }}>
                        <FiltroPilulas valor={filtroHist} onChange={setFiltroHist} rotulo="Tipo de movimentação" sx={{ flex: 1, minWidth: 0 }} opcoes={FILTROS_HIST.map((f) => ({ valor: f.valor, label: f.label, contagem: contagemFiltro[f.valor] }))} />
                        {categorias.length > 0 && (
                            <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180 }}>
                                <MenuItem value="">Todas</MenuItem>
                                {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                            </TextField>
                        )}
                    </Box>
                    <ResultList rows={historico} columns={colunasHistorico} loading={carregando} onRowClick={verDetalhes}
                        vazio={{ titulo: 'Nenhuma movimentação', descricao: movs.length ? 'Nenhuma movimentação com este filtro.' : 'Este militar não tem movimentações registradas.' }} />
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
