import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
    Box, Tabs, Tab, Typography, IconButton, Tooltip, Menu, MenuItem, ListItemIcon, ListItemText, Divider, Button,
    TextField, Paper, alpha, useTheme,
} from '@mui/material';
import {
    AssignmentOutlined, DrawOutlined, AlarmOutlined, HourglassBottom, TaskAltOutlined, MoreVert, ForumOutlined,
    VisibilityOutlined, NoteAddOutlined, WhatsApp, TransferWithinAStation, DeleteForever, FileDownloadOutlined,
    PictureAsPdfOutlined, GridOnOutlined, Refresh, InfoOutlined, PersonOutline,
} from '@mui/icons-material';
import { collection, getDocs, orderBy, query, where } from 'firebase/firestore';
import db from '../../firebase/db';
import { exportarMovimentacoes } from '../../firebase/xlsx';
import { useCautelasAbertas, useAgora } from '../../hooks/useCautelasAbertas';
import useCurrentUser from '../../hooks/useCurrentUser';
import { useDebounce } from '../../hooks/useDebounce';
import { linkCobranca, linkWhatsApp } from '../../services/cautelaService';
import { textoCobranca } from '../../services/chatService';
import {
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, diasDesde, fmtData, fmtHora, paraData, situacaoPrazo, textoDias,
} from '../../utils/cautelaPrazo';
import { normalizar } from '../../components/dashboard/painelUtils';
import { KpiTile } from '../../components/dashboard/PainelWidgets';
import { PageHeader, CampoBusca, StatusChip, AssinaturaChip, BotaoWhatsApp, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import ExcluirMovDialog from '../../components/pesquisa/ExcluirMovDialog';
import { PrazoChip, JustificativaCelula } from '../../components/cautelas/PrazoCautela';
import JustificativaAtrasoDialog from '../../components/cautelas/JustificativaAtrasoDialog';
import TransferTypeDialog from '../../dialogs/TransferTypeDialog';
import ExportMovimentacoesPdfDialog from '../../dialogs/ExportMovimentacoesPdfDialog';

const ABAS = ['abertas', 'devolvidas', 'todas'];
const FILTROS = ['todas', 'sem_assinatura', 'assinadas', 'atrasadas', 'justificadas'];
const ENCERRADAS = ['devolvido', 'transferido', 'devolvidaDeReparo'];
const NOMES_ARQUIVO = { todas: 'cautelas_em_aberto', sem_assinatura: 'cautelas_sem_assinatura', assinadas: 'cautelas_assinadas', atrasadas: 'cautelas_atrasadas', justificadas: 'cautelas_justificadas' };

const textoBusca = (m) => normalizar([
    m.material_description, m.user_name, m.user_rg, m.sender_name, m.categoria, m.devolvido_por_nome,
    m.justificativa_atraso?.texto, m.justificativa_atraso?.autor_nome, m.observacoes,
].filter(Boolean).join(' '));

export default function Cautelas() {
    const theme = useTheme();
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const currentUser = useCurrentUser();
    const agora = useAgora();
    const { cautelas: abertas, loading: carregandoAbertas } = useCautelasAbertas();

    const fParam = params.get('f');
    const filtro = FILTROS.includes(fParam) ? fParam : 'todas';
    const abaParam = params.get('aba');
    const aba = ABAS.includes(abaParam) ? abaParam : 'abertas';

    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);
    const [ordem, setOrdem] = useState('auto');

    const [historico, setHistorico] = useState(null); // todas as cautelas (getDocs), carregadas sob demanda
    const [carregandoHist, setCarregandoHist] = useState(false);

    const [detalhe, setDetalhe] = useState(null);
    const [justificando, setJustificando] = useState(null);
    const [excluindo, setExcluindo] = useState(null);
    const [transferindo, setTransferindo] = useState(null);
    const [pdfAberto, setPdfAberto] = useState(false);
    const [menu, setMenu] = useState(null); // { anchor, mov }
    const [menuExportar, setMenuExportar] = useState(null);

    const role = currentUser.role;
    const isAdminGeral = role === 'admingeral';
    const podeEditarObs = role === 'admin' || role === 'admingeral';
    const autor = { userId: currentUser.userId, nome: currentUser.fullName || currentUser.username, username: currentUser.username };

    const mudar = (novaAba, novoFiltro) => {
        const p = new URLSearchParams(params);
        if (novaAba && novaAba !== 'abertas') p.set('aba', novaAba); else p.delete('aba');
        if (novoFiltro && novoFiltro !== 'todas') p.set('f', novoFiltro); else p.delete('f');
        setParams(p, { replace: true });
    };

    const carregarHistorico = useCallback(async () => {
        setCarregandoHist(true);
        try {
            const snap = await getDocs(query(collection(db, 'movimentacoes'), where('type', '==', 'cautela'), orderBy('date', 'desc')));
            setHistorico(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (e) {
            console.error('Histórico de cautelas:', e);
            setHistorico([]);
        } finally {
            setCarregandoHist(false);
        }
    }, []);

    useEffect(() => {
        if (aba !== 'abertas' && historico === null && !carregandoHist) carregarHistorico();
    }, [aba, historico, carregandoHist, carregarHistorico]);

    // Mantém o detalhe aberto em sincronia com o tempo real (ex.: justificativa recém-salva)
    useEffect(() => {
        if (!detalhe) return;
        const atual = abertas.find((m) => m.id === detalhe.id);
        if (atual && atual !== detalhe) setDetalhe(atual);
    }, [abertas, detalhe]);

    const contagens = useMemo(() => {
        const c = { todas: abertas.length, sem_assinatura: 0, assinadas: 0, atrasadas: 0, justificadas: 0 };
        for (const m of abertas) {
            if (m.signed) c.assinadas++; else c.sem_assinatura++;
            const s = situacaoPrazo(m, agora).codigo;
            if (s === 'atrasada') c.atrasadas++;
            else if (s === 'justificada') c.justificadas++;
        }
        return c;
    }, [abertas, agora]);

    const encerradas = useMemo(() => (historico || []).filter((m) => ENCERRADAS.includes(m.status)), [historico]);

    const linhas = useMemo(() => {
        let base;
        if (aba === 'abertas') {
            base = abertas.filter((m) => {
                switch (filtro) {
                    case 'sem_assinatura': return !m.signed;
                    case 'assinadas': return Boolean(m.signed);
                    case 'atrasadas': return situacaoPrazo(m, agora).codigo === 'atrasada';
                    case 'justificadas': return situacaoPrazo(m, agora).codigo === 'justificada';
                    default: return true;
                }
            });
        } else if (aba === 'devolvidas') {
            base = encerradas;
        } else {
            // Abertas em tempo real + encerradas do histórico
            const vistos = new Set(abertas.map((m) => m.id));
            base = [...abertas, ...(historico || []).filter((m) => !vistos.has(m.id) && m.status !== 'cautelado')];
        }
        if (buscaDeb.trim()) {
            const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
            base = base.filter((m) => { const t = textoBusca(m); return palavras.every((p) => t.includes(p)); });
        }
        const maisAntigasPrimeiro = ordem === 'antigas' || (ordem === 'auto' && aba === 'abertas' && (filtro === 'atrasadas' || filtro === 'justificadas'));
        const ts = (m) => paraData(aba === 'devolvidas' ? (m.returned_date || m.date) : m.date)?.getTime() || 0;
        return [...base].sort((a, b) => (maisAntigasPrimeiro ? ts(a) - ts(b) : ts(b) - ts(a)));
    }, [aba, filtro, abertas, encerradas, historico, buscaDeb, ordem, agora]);

    const carregando = aba === 'abertas' ? carregandoAbertas : (carregandoHist || historico === null || (aba === 'todas' && carregandoAbertas));

    const aposExcluir = (mov) => {
        setHistorico((h) => (h ? h.filter((m) => m.id !== mov.id) : h));
        if (detalhe?.id === mov.id) setDetalhe(null);
    };
    const aposObs = (mov, novo) => {
        setHistorico((h) => (h ? h.map((m) => (m.id === mov.id ? { ...m, observacoes: novo } : m)) : h));
        setDetalhe((d) => (d && d.id === mov.id ? { ...d, observacoes: novo } : d));
    };

    /* ------------------------------ ações por linha ------------------------------ */
    const abrirMenu = (e, mov) => { e.stopPropagation(); setMenu({ anchor: e.currentTarget, mov }); };
    const fecharMenu = () => setMenu(null);
    const acao = (fn) => () => { const mov = menu?.mov; fecharMenu(); if (mov) fn(mov); };

    const botaoCobrar = (m) => {
        if (m.status !== 'cautelado' || !m.user) return null;
        const subtipo = m.signed ? 'devolucao' : 'assinatura';
        return (
            <Tooltip title={subtipo === 'assinatura' ? 'Cobrar assinatura pelo chat' : 'Cobrar devolução pelo chat'}>
                <IconButton size="small" onClick={(e) => { e.stopPropagation(); navigate(linkCobranca(m, subtipo)); }} aria-label="Cobrar pelo chat" sx={{ color: 'primary.main' }}>
                    <ForumOutlined fontSize="small" />
                </IconButton>
            </Tooltip>
        );
    };

    const acoesLinha = (m) => (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 0.25 }} onClick={(e) => e.stopPropagation()}>
            {botaoCobrar(m)}
            <Tooltip title="Mais ações">
                <IconButton size="small" onClick={(e) => abrirMenu(e, m)} aria-label="Mais ações"><MoreVert fontSize="small" /></IconButton>
            </Tooltip>
        </Box>
    );

    /* ------------------------------ colunas ------------------------------ */
    const colMaterial = {
        key: 'material', label: 'Material', minWidth: 200,
        render: (m) => (
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 700, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.categoria ? ` · ${m.categoria}` : ''}</Typography>
            </Box>
        ),
    };
    const colMilitar = {
        key: 'militar', label: 'Militar', minWidth: 170,
        render: (m) => (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.user_name || '—'}</Typography>
                    {m.user_rg && <Typography variant="caption" color="text.secondary">RG {m.user_rg}</Typography>}
                </Box>
                <BotaoWhatsApp telefone={m.telefone_responsavel} />
            </Box>
        ),
    };
    const colData = {
        key: 'data', label: 'Cautelada em', minWidth: 130,
        render: (m) => (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: 'flex-start' }}>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box></Typography>
                {m.status === 'cautelado' && <PrazoChip mov={m} agora={agora} />}
            </Box>
        ),
    };
    const colAssinatura = { key: 'assinatura', label: 'Assinatura', minWidth: 130, render: (m) => <AssinaturaChip signed={m.signed} /> };
    const colObs = {
        key: 'obs', label: 'Observação do atraso', minWidth: 260, width: 340,
        render: (m) => <JustificativaCelula mov={m} agora={agora} onJustificar={setJustificando} />,
    };
    const colPor = {
        key: 'por', label: 'Registrada por', minWidth: 130,
        render: (m) => <Typography variant="caption" color="text.secondary" sx={clamp(2)}>{m.sender_name || '—'}</Typography>,
    };
    const colAcoes = { key: 'acoes', label: '', align: 'right', width: 96, render: acoesLinha };
    const colDevolvida = {
        key: 'devolvida', label: 'Encerrada em', minWidth: 130,
        render: (m) => (
            <Box>
                <Typography variant="body2" sx={{ fontWeight: 600 }}>{fmtData(m.returned_date)}</Typography>
                {paraData(m.date) && paraData(m.returned_date) && (
                    <Typography variant="caption" color="text.secondary">ficou {diasDesde(m.date, paraData(m.returned_date))} dia(s)</Typography>
                )}
            </Box>
        ),
    };
    const colSituacao = {
        key: 'situacao', label: 'Situação', minWidth: 150,
        render: (m) => (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, alignItems: 'flex-start' }}>
                <StatusChip mov={m} />
                {m.devolvido_por_nome && <Typography variant="caption" color="text.secondary">recebida por {m.devolvido_por_nome}</Typography>}
            </Box>
        ),
    };

    const colunas = aba === 'abertas'
        ? [colMaterial, colMilitar, colData, colAssinatura, colObs, colPor, colAcoes]
        : aba === 'devolvidas'
            ? [colMaterial, colMilitar, { ...colData, label: 'Cautelada em' }, colDevolvida, colSituacao, colPor, colAcoes]
            : [colMaterial, colMilitar, colData, colSituacao, colAssinatura, colPor, colAcoes];

    /* ------------------------------ cartão do celular ------------------------------ */
    const cartaoMobile = (m) => {
        const s = situacaoPrazo(m, agora);
        const cor = s.codigo === 'atrasada' ? theme.palette.error.main : s.codigo === 'justificada' ? theme.palette.warning.main : null;
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, ...(cor ? { borderLeft: `3px solid ${cor}`, pl: 1.25, ml: -0.25 } : {}) }}>
                <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 800, lineHeight: 1.3, ...clamp(2) }}>{m.material_description}</Typography>
                        <Typography variant="caption" color="text.secondary">{m.quantity} un. · {fmtData(m.date)}{m.status === 'cautelado' ? ` · ${textoDias(diasDesde(m.date, agora))}` : ''}</Typography>
                    </Box>
                    {m.status === 'cautelado' ? <PrazoChip mov={m} agora={agora} /> : <StatusChip mov={m} />}
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    <PersonOutline sx={{ fontSize: 17, color: 'text.secondary' }} />
                    <Typography variant="body2" sx={{ fontWeight: 600, flex: 1, minWidth: 0 }} noWrap>{m.user_name || '—'}</Typography>
                    {(m.status === 'cautelado' || aba === 'todas') && <AssinaturaChip signed={m.signed} />}
                </Box>
                {m.status === 'cautelado' && s.codigo !== 'no_prazo' && <JustificativaCelula mov={m} agora={agora} onJustificar={setJustificando} />}
                {m.status !== 'cautelado' && m.returned_date && (
                    <Typography variant="caption" color="text.secondary">Encerrada em {fmtData(m.returned_date)}{m.devolvido_por_nome ? ` · recebida por ${m.devolvido_por_nome}` : ''}</Typography>
                )}
                <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Typography variant="caption" color="text.secondary" noWrap>por {m.sender_name || '—'}</Typography>
                    <Box sx={{ display: 'flex', alignItems: 'center' }} onClick={(e) => e.stopPropagation()}>
                        <BotaoWhatsApp telefone={m.telefone_responsavel} />
                        {acoesLinha(m)}
                    </Box>
                </Box>
            </Box>
        );
    };

    const rowSx = (m) => {
        if (m.status !== 'cautelado') return {};
        const s = situacaoPrazo(m, agora).codigo;
        if (s === 'atrasada') return { '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${theme.palette.error.main}` }, bgcolor: alpha(theme.palette.error.main, 0.025) };
        if (s === 'justificada') return { '& > td:first-of-type': { boxShadow: `inset 3px 0 0 ${theme.palette.warning.main}` } };
        return {};
    };

    const m = menu?.mov;
    const sm = m ? situacaoPrazo(m, agora) : null;
    const cobrancaWpp = m && m.status === 'cautelado' ? linkWhatsApp(m.telefone_responsavel, textoCobranca(m.user_name, m, m.signed ? 'devolucao' : 'assinatura')) : null;

    const nomeArquivo = aba === 'abertas' ? NOMES_ARQUIVO[filtro] : aba === 'devolvidas' ? 'cautelas_devolvidas' : 'cautelas_todas';

    const tiles = [
        { chave: 'todas', titulo: 'Em aberto', icon: AssignmentOutlined, cor: theme.palette.primary.main, ajuda: 'todas as cautelas abertas' },
        { chave: 'sem_assinatura', titulo: 'Sem assinatura', icon: DrawOutlined, cor: theme.palette.secondary.main, ajuda: 'militar ainda não assinou' },
        { chave: 'assinadas', titulo: 'Assinadas', icon: TaskAltOutlined, cor: theme.palette.success.main, ajuda: 'em aberto e assinadas' },
        { chave: 'atrasadas', titulo: `Atrasadas +${PRAZO_CAUTELA_DIAS}d`, icon: AlarmOutlined, cor: theme.palette.error.main, ajuda: 'cobrar ou justificar' },
        { chave: 'justificadas', titulo: 'Justificadas', icon: HourglassBottom, cor: theme.palette.warning.main, ajuda: `motivo vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias` },
    ];

    return (
        <Box>
            <PageHeader
                icon={AssignmentOutlined}
                cor={theme.palette.secondary.main}
                titulo="Cautelas"
                subtitulo={`Assinaturas, prazos e cobranças · prazo de ${PRAZO_CAUTELA_DIAS} dias; o motivo do atraso vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias`}
                voltarPara="/search"
                acoes={(
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={(e) => setMenuExportar(e.currentTarget)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                        Exportar
                    </Button>
                )}
            />

            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)', md: 'repeat(5, 1fr)' }, mb: 2.5 }}>
                {tiles.map((t) => (
                    <KpiTile
                        key={t.chave}
                        titulo={t.titulo}
                        valor={contagens[t.chave]}
                        icon={t.icon}
                        cor={t.cor}
                        ajuda={t.ajuda}
                        loading={carregandoAbertas}
                        ativo={aba === 'abertas' && filtro === t.chave}
                        onClick={() => mudar('abertas', t.chave)}
                    />
                ))}
            </Box>

            <Paper elevation={0} sx={{ borderRadius: 3, border: `1px solid ${alpha(theme.palette.divider, 1)}`, mb: 2, overflow: 'hidden' }}>
                <Box sx={{ borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}`, bgcolor: alpha(theme.palette.primary.main, theme.palette.mode === 'dark' ? 0.1 : 0.03), px: { xs: 0.5, sm: 1.5 } }}>
                    <Tabs
                        value={aba}
                        onChange={(_, v) => mudar(v, v === 'abertas' ? filtro : null)}
                        variant="scrollable"
                        allowScrollButtonsMobile
                        sx={{ '& .MuiTab-root': { textTransform: 'none', fontWeight: 700, minHeight: 50 }, '& .MuiTabs-indicator': { height: 3, borderRadius: 3 } }}
                    >
                        <Tab value="abertas" label={`Em aberto (${contagens.todas})`} />
                        <Tab value="devolvidas" label={`Devolvidas${historico ? ` (${encerradas.length})` : ''}`} />
                        <Tab value="todas" label="Todas" />
                    </Tabs>
                </Box>
                <Box sx={{ p: { xs: 1.25, sm: 1.75 }, display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap' }}>
                    <Box sx={{ flex: '1 1 280px', minWidth: 0 }}>
                        <CampoBusca value={busca} onChange={setBusca} placeholder="Buscar por material, militar, RG, quem registrou ou justificativa..." />
                    </Box>
                    <TextField select size="small" value={ordem} onChange={(e) => setOrdem(e.target.value)} sx={{ minWidth: 190, '& .MuiOutlinedInput-root': { borderRadius: 2.5 } }} label="Ordenar">
                        <MenuItem value="auto">Automático</MenuItem>
                        <MenuItem value="recentes">Mais recentes primeiro</MenuItem>
                        <MenuItem value="antigas">Mais antigas primeiro</MenuItem>
                    </TextField>
                    {aba !== 'abertas' && (
                        <Tooltip title="Recarregar">
                            <span><IconButton onClick={carregarHistorico} disabled={carregandoHist} aria-label="Recarregar"><Refresh /></IconButton></span>
                        </Tooltip>
                    )}
                    <Typography variant="body2" color="text.secondary" sx={{ ml: 'auto', fontWeight: 600 }}>
                        {carregando ? 'Carregando...' : `${linhas.length} ${linhas.length === 1 ? 'cautela' : 'cautelas'}`}
                    </Typography>
                </Box>
                {aba === 'abertas' && (filtro === 'atrasadas' || filtro === 'justificadas') && (
                    <Box sx={{ mx: { xs: 1.25, sm: 1.75 }, mb: 1.5, px: 1.5, py: 1, borderRadius: 2, bgcolor: 'surface.amber', display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                        <InfoOutlined sx={{ fontSize: 18, color: 'warning.dark', mt: 0.25 }} />
                        <Typography variant="body2" sx={{ color: 'text.primary' }}>
                            {filtro === 'atrasadas'
                                ? `Estas cautelas passaram de ${PRAZO_CAUTELA_DIAS} dias e não têm justificativa válida. Cobre a devolução pelo chat/WhatsApp ou clique em “Justificar” para registrar o motivo.`
                                : `O motivo registrado vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias. Se não for atualizado, a cautela volta para “Atrasadas”.`}
                        </Typography>
                    </Box>
                )}
            </Paper>

            <ResultList
                rows={linhas}
                columns={colunas}
                loading={carregando}
                onRowClick={setDetalhe}
                mobile={cartaoMobile}
                rowSx={rowSx}
                vazio={
                    aba === 'abertas' && filtro === 'atrasadas'
                        ? { icon: TaskAltOutlined, titulo: 'Nenhuma cautela atrasada', descricao: 'Tudo em dia: nenhuma cautela passou do prazo sem justificativa.', cor: theme.palette.success.main }
                        : aba === 'abertas' && filtro === 'sem_assinatura'
                            ? { icon: TaskAltOutlined, titulo: 'Todas assinadas', descricao: 'Não há cautela aguardando assinatura.', cor: theme.palette.success.main }
                            : { titulo: 'Nenhuma cautela encontrada', descricao: busca ? 'Nada bate com a busca. Tente outra palavra.' : 'Não há cautelas neste filtro.' }
                }
            />

            {/* Menu de ações da linha */}
            <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={fecharMenu} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                <MenuItem onClick={acao(setDetalhe)}><ListItemIcon><VisibilityOutlined fontSize="small" /></ListItemIcon><ListItemText>Ver detalhes</ListItemText></MenuItem>
                {m?.status === 'cautelado' && sm && sm.codigo !== 'no_prazo' && (
                    <MenuItem onClick={acao(setJustificando)}><ListItemIcon><NoteAddOutlined fontSize="small" /></ListItemIcon><ListItemText>{sm.justificativa ? 'Atualizar motivo do atraso' : 'Justificar atraso'}</ListItemText></MenuItem>
                )}
                {m?.status === 'cautelado' && m.user && !m.signed && (
                    <MenuItem onClick={acao((x) => navigate(linkCobranca(x, 'assinatura')))}><ListItemIcon><DrawOutlined fontSize="small" /></ListItemIcon><ListItemText>Cobrar assinatura (chat)</ListItemText></MenuItem>
                )}
                {m?.status === 'cautelado' && m.user && (
                    <MenuItem onClick={acao((x) => navigate(linkCobranca(x, 'devolucao')))}><ListItemIcon><ForumOutlined fontSize="small" /></ListItemIcon><ListItemText>Cobrar devolução (chat)</ListItemText></MenuItem>
                )}
                {cobrancaWpp && (
                    <MenuItem component="a" href={cobrancaWpp} target="_blank" rel="noopener noreferrer" onClick={fecharMenu}>
                        <ListItemIcon><WhatsApp fontSize="small" sx={{ color: '#25D366' }} /></ListItemIcon><ListItemText>Cobrar pelo WhatsApp</ListItemText>
                    </MenuItem>
                )}
                {isAdminGeral && <Divider />}
                {isAdminGeral && m?.status === 'cautelado' && (
                    <MenuItem onClick={acao(setTransferindo)}><ListItemIcon><TransferWithinAStation fontSize="small" color="secondary" /></ListItemIcon><ListItemText>Transferir tipo</ListItemText></MenuItem>
                )}
                {isAdminGeral && (
                    <MenuItem onClick={acao(setExcluindo)} sx={{ color: 'error.main' }}><ListItemIcon><DeleteForever fontSize="small" color="error" /></ListItemIcon><ListItemText>Excluir movimentação</ListItemText></MenuItem>
                )}
            </Menu>

            {/* Exportar */}
            <Menu anchorEl={menuExportar} open={Boolean(menuExportar)} onClose={() => setMenuExportar(null)}>
                <MenuItem disabled={linhas.length === 0} onClick={() => { setMenuExportar(null); exportarMovimentacoes(linhas, nomeArquivo); }}>
                    <ListItemIcon><GridOnOutlined fontSize="small" color="success" /></ListItemIcon>
                    <ListItemText primary="Planilha Excel" secondary={`${linhas.length} registro(s) da lista atual`} />
                </MenuItem>
                <MenuItem onClick={() => { setMenuExportar(null); setPdfAberto(true); }}>
                    <ListItemIcon><PictureAsPdfOutlined fontSize="small" color="error" /></ListItemIcon>
                    <ListItemText primary="Relatório em PDF" secondary="Por período e tipos de movimentação" />
                </MenuItem>
            </Menu>

            <MovDetalhesDrawer
                open={Boolean(detalhe)}
                mov={detalhe}
                agora={agora}
                onClose={() => setDetalhe(null)}
                podeEditarObs={podeEditarObs}
                onObsSalva={aposObs}
                onJustificar={setJustificando}
                acoes={detalhe && detalhe.status === 'cautelado' && detalhe.user ? (
                    <>
                        {!detalhe.signed && <Button size="small" startIcon={<DrawOutlined />} onClick={() => navigate(linkCobranca(detalhe, 'assinatura'))} sx={{ textTransform: 'none', fontWeight: 700 }}>Cobrar assinatura</Button>}
                        <Button size="small" variant="contained" disableElevation startIcon={<ForumOutlined />} onClick={() => navigate(linkCobranca(detalhe, 'devolucao'))} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>Cobrar devolução</Button>
                    </>
                ) : null}
            />

            <JustificativaAtrasoDialog open={Boolean(justificando)} mov={justificando} onClose={() => setJustificando(null)} autor={autor} />

            <ExcluirMovDialog mov={excluindo} onClose={() => setExcluindo(null)} onExcluida={aposExcluir} />

            <TransferTypeDialog
                open={Boolean(transferindo)}
                onClose={() => setTransferindo(null)}
                movimentacao={transferindo}
                onTransferComplete={() => { setTransferindo(null); setDetalhe(null); if (historico !== null) carregarHistorico(); }}
                currentUserId={currentUser.userId}
                currentUserName={currentUser.fullName || currentUser.username}
            />

            <ExportMovimentacoesPdfDialog open={pdfAberto} onClose={() => setPdfAberto(false)} searchTerm={busca} />
        </Box>
    );
}
