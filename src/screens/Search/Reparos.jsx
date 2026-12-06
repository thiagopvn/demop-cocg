import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
    Box, Grid, Paper, Tabs, Tab, Typography, Chip, Button, IconButton, Tooltip, Badge, TextField, MenuItem,
    ToggleButtonGroup, ToggleButton, Dialog, DialogTitle, DialogContent, DialogActions, Alert, LinearProgress,
    alpha, useTheme,
} from '@mui/material';
import {
    BuildOutlined, AttachFile, CheckCircleOutline, DeleteForever, PlaceOutlined, DescriptionOutlined, EventOutlined,
    PersonOutline, ViewModuleOutlined, ViewListOutlined, FileDownloadOutlined, HistoryToggleOffOutlined, TaskAltOutlined,
    Inventory2Outlined, ContentCopy,
} from '@mui/icons-material';
import { collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import { logAudit } from '../../firebase/auditLog';
import { aposRetornoDeReparo } from '../../services/inoperanciaService';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useDebounce } from '../../hooks/useDebounce';
import { useAgora } from '../../hooks/useCautelasAbertas';
import { diasDesde, fmtData, paraData } from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { KpiTile } from '../../components/dashboard/PainelWidgets';
import { PageHeader, CampoBusca, StatusChip, EstadoVazio, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import ExcluirMovDialog from '../../components/pesquisa/ExcluirMovDialog';
import MaterialLocalHint from '../../components/locais/MaterialLocalHint';
import AnexosDialog from '../../dialogs/AnexosDialog';

const ABAS = ['emReparo', 'retornaram', 'todos'];
const LIMITE_ANTIGO = 30;
const POR_PAGINA_CARTOES = 24;

/** Cor pelo tempo em reparo: até 15 dias azul, até 30 âmbar, depois vermelho. */
const corIdade = (theme, dias, retornou) => {
    if (retornou) return theme.palette.success.main;
    if (dias > LIMITE_ANTIGO) return theme.palette.error.main;
    if (dias > 15) return theme.palette.warning.main;
    return theme.palette.info.main;
};

const textoBusca = (m) => normalizar([m.material_description, m.repairLocation, m.seiNumber, m.motivoReparo, m.sender_name, m.user_name, m.categoria, m.devolvido_por_nome].filter(Boolean).join(' '));

function CartaoReparo({ m, agora, onAbrir, onAnexos, onRetorno, onExcluir }) {
    const theme = useTheme();
    const retornou = m.status === 'devolvidaDeReparo';
    const fim = retornou ? (paraData(m.returned_date) || agora) : agora;
    const dias = diasDesde(m.date, fim);
    const cor = corIdade(theme, dias, retornou);
    const anexos = m.anexos?.length || 0;
    const responsavel = m.sender_name || m.user_name;
    const [copiado, setCopiado] = useState(false);

    const copiarSei = (e) => {
        e.stopPropagation();
        navigator.clipboard?.writeText(m.seiNumber).then(() => { setCopiado(true); setTimeout(() => setCopiado(false), 1500); }).catch(() => {});
    };

    return (
        <Paper
            elevation={0}
            onClick={() => onAbrir(m)}
            sx={{
                height: '100%', borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, overflow: 'hidden', cursor: 'pointer',
                display: 'flex', flexDirection: 'column', transition: 'all 0.2s ease',
                '&:hover': { borderColor: cor, boxShadow: `0 10px 24px ${alpha(cor, 0.14)}`, transform: 'translateY(-2px)' },
            }}
        >
            <Box sx={{ height: 4, bgcolor: cor }} />
            <Box sx={{ p: 1.75, display: 'flex', flexDirection: 'column', gap: 1.1, flex: 1 }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 800, lineHeight: 1.3, flex: 1, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                    <Chip size="small" label={`${m.quantity || 0} un.`} sx={{ fontWeight: 800, bgcolor: alpha(cor, 0.14), color: cor }} />
                </Box>

                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                    <Chip size="small" variant="outlined" icon={<PlaceOutlined sx={{ fontSize: '1rem !important' }} />} label={m.repairLocation || 'Local não informado'} sx={{ maxWidth: '100%', fontWeight: 600 }} />
                    {m.seiNumber && (
                        <Tooltip title={copiado ? 'Copiado!' : 'Copiar nº SEI'}>
                            <Chip size="small" variant="outlined" icon={<DescriptionOutlined sx={{ fontSize: '1rem !important' }} />} deleteIcon={<ContentCopy sx={{ fontSize: '0.9rem !important' }} />} onDelete={copiarSei} label={`SEI ${m.seiNumber}`} sx={{ maxWidth: '100%', fontFamily: 'monospace', fontWeight: 600 }} />
                        </Tooltip>
                    )}
                </Box>

                {m.motivoReparo && (
                    <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem', ...clamp(2) }} title={m.motivoReparo}>
                        {m.motivoReparo}
                    </Typography>
                )}

                <Box sx={{ mt: 'auto' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
                        <EventOutlined sx={{ fontSize: 16, color: 'text.secondary' }} />
                        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
                            {retornou ? `Enviado ${fmtData(m.date)} · voltou ${fmtData(m.returned_date)}` : `Enviado em ${fmtData(m.date)}`}
                        </Typography>
                        <Typography variant="caption" sx={{ fontWeight: 800, color: cor }}>
                            {retornou ? `${dias} dia(s) fora` : dias === 0 ? 'hoje' : `há ${dias} ${dias === 1 ? 'dia' : 'dias'}`}
                        </Typography>
                    </Box>
                    {!retornou && (
                        <LinearProgress variant="determinate" value={Math.min(100, (dias / 60) * 100)} sx={{ height: 5, borderRadius: 3, bgcolor: alpha(cor, 0.14), '& .MuiLinearProgress-bar': { bgcolor: cor, borderRadius: 3 } }} />
                    )}
                    {(responsavel || (retornou && m.devolvido_por_nome)) && (
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.75 }}>
                            <PersonOutline sx={{ fontSize: 16, color: 'text.secondary' }} />
                            <Typography variant="caption" color="text.secondary" noWrap>
                                {responsavel ? `Enviado por ${responsavel}` : ''}{retornou && m.devolvido_por_nome ? `${responsavel ? ' · ' : ''}recebido por ${m.devolvido_por_nome}` : ''}
                            </Typography>
                        </Box>
                    )}
                </Box>
            </Box>
            <Box onClick={(e) => e.stopPropagation()} sx={{ px: 1, py: 0.75, borderTop: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Button size="small" onClick={() => onAnexos(m)} startIcon={<Badge badgeContent={anexos} color="primary" max={99}><AttachFile fontSize="small" /></Badge>} sx={{ textTransform: 'none', fontWeight: 700 }}>
                    Anexos
                </Button>
                <Box sx={{ flex: 1 }} />
                {onExcluir && (
                    <Tooltip title="Excluir movimentação">
                        <IconButton size="small" onClick={() => onExcluir(m)} sx={{ color: 'error.main' }} aria-label="Excluir"><DeleteForever fontSize="small" /></IconButton>
                    </Tooltip>
                )}
                {retornou ? (
                    <Chip size="small" color="success" icon={<CheckCircleOutline sx={{ fontSize: '1rem !important' }} />} label="Retornou" sx={{ fontWeight: 700 }} />
                ) : (
                    <Button size="small" variant="contained" color="success" disableElevation startIcon={<CheckCircleOutline />} onClick={() => onRetorno(m)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                        Registrar retorno
                    </Button>
                )}
            </Box>
        </Paper>
    );
}

export default function Reparos() {
    const theme = useTheme();
    const [params, setParams] = useSearchParams();
    const currentUser = useCurrentUser();
    const agora = useAgora();

    const abaParam = params.get('aba');
    const aba = ABAS.includes(abaParam) ? abaParam : 'emReparo';
    const soAntigos = params.get('f') === 'antigos';

    const [movs, setMovs] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);
    const [categoria, setCategoria] = useState('');
    const [visao, setVisao] = useState(() => localStorage.getItem('reparos_visao') || 'cartoes');
    const [limiteCartoes, setLimiteCartoes] = useState(POR_PAGINA_CARTOES);

    const [detalhe, setDetalhe] = useState(null);
    const [anexosMov, setAnexosMov] = useState(null);
    const [retornoMov, setRetornoMov] = useState(null);
    const [salvandoRetorno, setSalvandoRetorno] = useState(false);
    const [erroRetorno, setErroRetorno] = useState('');
    const [excluindo, setExcluindo] = useState(null);

    const role = currentUser.role;
    const isAdminGeral = role === 'admingeral';
    const nomeUsuario = currentUser.fullName || currentUser.username || '';

    useEffect(() => {
        const q = query(collection(db, 'movimentacoes'), where('type', '==', 'reparo'), orderBy('date', 'desc'));
        return onSnapshot(q, (snap) => {
            setMovs(snap.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) })).filter((m) => m.status === 'emReparo' || m.status === 'devolvidaDeReparo'));
            setLoading(false);
        }, (e) => { console.error('Reparos:', e); setLoading(false); });
    }, []);

    useEffect(() => { setLimiteCartoes(POR_PAGINA_CARTOES); }, [aba, buscaDeb, categoria, soAntigos]);
    useEffect(() => { localStorage.setItem('reparos_visao', visao); }, [visao]);
    // Detalhe acompanha o tempo real (anexos, retorno)
    useEffect(() => {
        if (!detalhe) return;
        const atual = movs.find((m) => m.id === detalhe.id);
        if (atual && atual !== detalhe) setDetalhe(atual);
    }, [movs, detalhe]);

    const mudar = (novaAba, filtro) => {
        const p = new URLSearchParams(params);
        if (novaAba && novaAba !== 'emReparo') p.set('aba', novaAba); else p.delete('aba');
        if (filtro) p.set('f', filtro); else p.delete('f');
        setParams(p, { replace: true });
    };

    const resumo = useMemo(() => {
        const em = movs.filter((m) => m.status === 'emReparo');
        return {
            emReparo: em.length,
            unidades: em.reduce((s, m) => s + (Number(m.quantity) || 0), 0),
            antigos: em.filter((m) => diasDesde(m.date, agora) > LIMITE_ANTIGO).length,
            retornaram: movs.length - em.length,
        };
    }, [movs, agora]);

    const categorias = useMemo(() => [...new Set(movs.map((m) => m.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')), [movs]);

    const linhas = useMemo(() => {
        let base = movs;
        if (aba === 'emReparo') base = base.filter((m) => m.status === 'emReparo');
        else if (aba === 'retornaram') base = base.filter((m) => m.status === 'devolvidaDeReparo');
        if (aba === 'emReparo' && soAntigos) base = base.filter((m) => diasDesde(m.date, agora) > LIMITE_ANTIGO);
        if (categoria) base = base.filter((m) => m.categoria === categoria);
        if (buscaDeb.trim()) {
            const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
            base = base.filter((m) => { const t = textoBusca(m); return palavras.every((p) => t.includes(p)); });
        }
        if (aba === 'retornaram') return [...base].sort((a, b) => (paraData(b.returned_date)?.getTime() || 0) - (paraData(a.returned_date)?.getTime() || 0));
        return base;
    }, [movs, aba, soAntigos, categoria, buscaDeb, agora]);

    const confirmarRetorno = async () => {
        const mov = retornoMov;
        if (!mov) return;
        setSalvandoRetorno(true);
        setErroRetorno('');
        try {
            await updateDoc(doc(db, 'movimentacoes', mov.id), {
                status: 'devolvidaDeReparo',
                returned_date: serverTimestamp(),
                devolvido_por: currentUser.userId || null,
                devolvido_por_nome: nomeUsuario || null,
            });
            // Volta ao estoque disponível, deixa de ser inoperante e sai da prateleira de inoperantes
            await aposRetornoDeReparo({ movimentacao: mov, userId: currentUser.userId, userName: nomeUsuario, estoqueJaRestaurado: false });
            logAudit({
                action: 'reparo_devolucao',
                userId: currentUser.userId,
                userName: nomeUsuario,
                targetCollection: 'movimentacoes',
                targetId: mov.material,
                targetName: mov.material_description,
                details: {
                    material: mov.material_description,
                    materialId: mov.material,
                    movimentacaoId: mov.id,
                    quantidade: mov.quantity,
                    local_reparo: mov.repairLocation || undefined,
                    sei: mov.seiNumber || undefined,
                    recebido_por: nomeUsuario,
                },
            });
            setRetornoMov(null);
        } catch (e) {
            console.error('Retorno de reparo:', e);
            setErroRetorno(e?.code === 'permission-denied' ? 'Sem permissão. Saia e entre de novo no app.' : (e?.message || 'Não foi possível registrar o retorno.'));
        } finally {
            setSalvandoRetorno(false);
        }
    };

    const colunas = [
        {
            key: 'material', label: 'Material', minWidth: 200,
            render: (m) => (
                <Box>
                    <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description}</Typography>
                    <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.sender_name ? ` · por ${m.sender_name}` : ''}</Typography>
                </Box>
            ),
        },
        { key: 'local', label: 'Local', minWidth: 120, render: (m) => <Chip size="small" variant="outlined" icon={<PlaceOutlined sx={{ fontSize: '1rem !important' }} />} label={m.repairLocation || 'N/I'} sx={{ fontWeight: 600 }} /> },
        { key: 'sei', label: 'SEI', minWidth: 120, render: (m) => <Typography variant="body2" sx={{ fontFamily: 'monospace' }}>{m.seiNumber || '—'}</Typography> },
        { key: 'motivo', label: 'Motivo', minWidth: 180, render: (m) => <Typography variant="body2" sx={{ ...clamp(2), fontSize: '0.82rem' }} title={m.motivoReparo}>{m.motivoReparo || '—'}</Typography> },
        {
            key: 'tempo', label: 'Enviado em', minWidth: 130,
            render: (m) => {
                const retornou = m.status === 'devolvidaDeReparo';
                const dias = diasDesde(m.date, retornou ? (paraData(m.returned_date) || agora) : agora);
                return (
                    <Box>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)}</Typography>
                        <Typography variant="caption" sx={{ fontWeight: 700, color: corIdade(theme, dias, retornou) }}>{retornou ? `voltou ${fmtData(m.returned_date)}` : `há ${dias} dia(s)`}</Typography>
                    </Box>
                );
            },
        },
        { key: 'status', label: 'Situação', minWidth: 130, render: (m) => <StatusChip mov={m} /> },
        {
            key: 'acoes', label: '', align: 'right', width: 150,
            render: (m) => (
                <Box sx={{ display: 'flex', gap: 0.25, justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                    <Tooltip title="Anexos / comprovantes">
                        <IconButton size="small" color="primary" onClick={() => setAnexosMov(m)}><Badge badgeContent={m.anexos?.length || 0} color="primary" max={99}><AttachFile fontSize="small" /></Badge></IconButton>
                    </Tooltip>
                    {m.status === 'emReparo' && (
                        <Tooltip title="Registrar retorno"><IconButton size="small" color="success" onClick={() => setRetornoMov(m)}><CheckCircleOutline fontSize="small" /></IconButton></Tooltip>
                    )}
                    {isAdminGeral && (
                        <Tooltip title="Excluir movimentação"><IconButton size="small" sx={{ color: 'error.main' }} onClick={() => setExcluindo(m)}><DeleteForever fontSize="small" /></IconButton></Tooltip>
                    )}
                </Box>
            ),
        },
    ];

    return (
        <Box>
            <PageHeader
                icon={BuildOutlined}
                cor={theme.palette.warning.main}
                titulo="Materiais em reparo"
                subtitulo="Inoperantes enviados para conserto · registre o retorno quando o material voltar"
                voltarPara="/search"
                acoes={(
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} disabled={linhas.length === 0} onClick={() => exportarMovimentacoes(linhas, aba === 'retornaram' ? 'reparos_retornados' : 'materiais_em_reparo')} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                        Excel
                    </Button>
                )}
            />

            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, 1fr)', md: 'repeat(4, 1fr)' }, mb: 2.5 }}>
                <KpiTile titulo="Em reparo" valor={resumo.emReparo} icon={BuildOutlined} cor={theme.palette.warning.main} ajuda={`${resumo.unidades} unidade(s)`} loading={loading} ativo={aba === 'emReparo' && !soAntigos} onClick={() => mudar('emReparo')} />
                <KpiTile titulo={`Há +${LIMITE_ANTIGO} dias`} valor={resumo.antigos} icon={HistoryToggleOffOutlined} cor={theme.palette.error.main} ajuda="cobrar a empresa/oficina" loading={loading} ativo={aba === 'emReparo' && soAntigos} onClick={() => mudar('emReparo', 'antigos')} />
                <KpiTile titulo="Retornaram" valor={resumo.retornaram} icon={TaskAltOutlined} cor={theme.palette.success.main} ajuda="voltaram ao estoque" loading={loading} ativo={aba === 'retornaram'} onClick={() => mudar('retornaram')} />
                <KpiTile titulo="Unidades fora" valor={resumo.unidades} icon={Inventory2Outlined} cor={theme.palette.info.main} ajuda="somando todos os envios" loading={loading} />
            </Box>

            <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, mb: 2, overflow: 'hidden' }}>
                <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.warning.main, theme.palette.mode === 'dark' ? 0.1 : 0.04), px: { xs: 0.5, sm: 1.5 } }}>
                    <Tabs value={aba} onChange={(_, v) => mudar(v)} variant="scrollable" allowScrollButtonsMobile textColor="inherit"
                        sx={{ '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .Mui-selected': { color: 'warning.dark' }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3, bgcolor: 'warning.main' } }}>
                        <Tab value="emReparo" label={`Em reparo (${resumo.emReparo})`} />
                        <Tab value="retornaram" label={`Retornaram (${resumo.retornaram})`} />
                        <Tab value="todos" label="Todos" />
                    </Tabs>
                </Box>
                <Box sx={{ p: { xs: 1.25, sm: 1.75 }, display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar por material, local, SEI, motivo ou responsável..." />
                    </Box>
                    {categorias.length > 0 && (
                        <TextField select size="small" label="Categoria" value={categoria} onChange={(e) => setCategoria(e.target.value)} sx={{ minWidth: 180, '& .MuiOutlinedInput-root': { borderRadius: 2.5 } }}>
                            <MenuItem value="">Todas</MenuItem>
                            {categorias.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
                        </TextField>
                    )}
                    <ToggleButtonGroup size="small" exclusive value={visao} onChange={(_, v) => v && setVisao(v)} aria-label="Modo de exibição">
                        <ToggleButton value="cartoes" aria-label="Cartões"><Tooltip title="Cartões"><ViewModuleOutlined fontSize="small" /></Tooltip></ToggleButton>
                        <ToggleButton value="lista" aria-label="Lista"><Tooltip title="Lista"><ViewListOutlined fontSize="small" /></Tooltip></ToggleButton>
                    </ToggleButtonGroup>
                    <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto', fontWeight: 600 }}>
                        {loading ? 'Carregando...' : `${linhas.length} registro(s)`}
                    </Typography>
                </Box>
            </Paper>

            {visao === 'lista' ? (
                <ResultList
                    rows={linhas}
                    columns={colunas}
                    loading={loading}
                    onRowClick={setDetalhe}
                    vazio={aba === 'emReparo'
                        ? { icon: TaskAltOutlined, titulo: 'Nenhum material em reparo', descricao: 'Todos os materiais estão operacionais no momento.', cor: theme.palette.success.main }
                        : { titulo: 'Nada encontrado', descricao: 'Tente outro filtro ou outra busca.' }}
                />
            ) : loading ? (
                <Grid container spacing={1.5}>
                    {Array.from({ length: 6 }).map((_, i) => (
                        <Grid item xs={12} sm={6} lg={4} xl={3} key={i}><Paper elevation={0} sx={{ height: 210, borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}` }} /></Grid>
                    ))}
                </Grid>
            ) : linhas.length === 0 ? (
                <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                    {aba === 'emReparo' && !busca && !categoria && !soAntigos
                        ? <EstadoVazio icon={TaskAltOutlined} cor={theme.palette.success.main} titulo="Nenhum material em reparo" descricao="Todos os materiais estão operacionais no momento." />
                        : <EstadoVazio titulo="Nada encontrado" descricao="Tente outro filtro ou outra busca." />}
                </Paper>
            ) : (
                <>
                    <Grid container spacing={1.5}>
                        {linhas.slice(0, limiteCartoes).map((m) => (
                            <Grid item xs={12} sm={6} lg={4} xl={3} key={m.id}>
                                <CartaoReparo m={m} agora={agora} onAbrir={setDetalhe} onAnexos={setAnexosMov} onRetorno={setRetornoMov} onExcluir={isAdminGeral ? setExcluindo : null} />
                            </Grid>
                        ))}
                    </Grid>
                    {linhas.length > limiteCartoes && (
                        <Box sx={{ textAlign: 'center', mt: 2 }}>
                            <Button variant="outlined" onClick={() => setLimiteCartoes((l) => l + POR_PAGINA_CARTOES)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                                Mostrar mais ({linhas.length - limiteCartoes} restantes)
                            </Button>
                        </Box>
                    )}
                </>
            )}

            <MovDetalhesDrawer
                open={Boolean(detalhe)}
                mov={detalhe}
                agora={agora}
                onClose={() => setDetalhe(null)}
                podeEditarObs={role === 'admin' || role === 'admingeral'}
                acoes={detalhe ? (
                    <>
                        <Button size="small" startIcon={<AttachFile />} onClick={() => setAnexosMov(detalhe)} sx={{ textTransform: 'none', fontWeight: 700 }}>Anexos ({detalhe.anexos?.length || 0})</Button>
                        {detalhe.status === 'emReparo' && (
                            <Button size="small" variant="contained" color="success" disableElevation startIcon={<CheckCircleOutline />} onClick={() => setRetornoMov(detalhe)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Registrar retorno</Button>
                        )}
                    </>
                ) : null}
            />

            {/* Confirmação do retorno */}
            <Dialog open={Boolean(retornoMov)} onClose={salvandoRetorno ? undefined : () => setRetornoMov(null)} PaperProps={{ sx: { borderRadius: 3 } }} maxWidth="xs" fullWidth>
                <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 800 }}>
                    <CheckCircleOutline color="success" /> Registrar retorno do reparo
                </DialogTitle>
                <DialogContent>
                    <Typography variant="body2">
                        Confirmar que <strong>{retornoMov?.quantity} un. de {retornoMov?.material_description}</strong> voltaram do reparo
                        {retornoMov?.repairLocation ? <> ({retornoMov.repairLocation})</> : null}?
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                        O material volta ao estoque disponível e deixa de contar como inoperante.
                    </Typography>
                    {retornoMov?.material && <MaterialLocalHint materialId={retornoMov.material} titulo="Guardar em" />}
                    {erroRetorno && <Alert severity="error" sx={{ mt: 1.5, borderRadius: 2 }}>{erroRetorno}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2 }}>
                    <Button onClick={() => setRetornoMov(null)} disabled={salvandoRetorno} sx={{ textTransform: 'none', fontWeight: 700 }}>Cancelar</Button>
                    <Button onClick={confirmarRetorno} disabled={salvandoRetorno} variant="contained" color="success" startIcon={<CheckCircleOutline />} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                        {salvandoRetorno ? 'Registrando...' : 'Confirmar retorno'}
                    </Button>
                </DialogActions>
            </Dialog>

            <AnexosDialog open={Boolean(anexosMov)} onClose={() => setAnexosMov(null)} movimentacao={anexosMov} userRole={role} username={currentUser.username} />

            <ExcluirMovDialog mov={excluindo} onClose={() => setExcluindo(null)} onExcluida={(m) => { if (detalhe?.id === m.id) setDetalhe(null); }} />
        </Box>
    );
}
