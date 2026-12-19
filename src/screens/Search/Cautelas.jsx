import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Box, Typography, IconButton, Tooltip, Menu, MenuItem, ListItemIcon, ListItemText, Divider, Button, Snackbar, Alert } from '@mui/material';
import {
    DrawOutlined, MoreVert, ForumOutlined, VisibilityOutlined, ChatBubbleOutline, WhatsApp, TransferWithinAStation,
    DeleteForever, FileDownloadOutlined, PictureAsPdfOutlined, GridOnOutlined, Refresh, PersonOutline, Inventory2Outlined, EventOutlined,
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
    PRAZO_CAUTELA_DIAS, VALIDADE_JUSTIFICATIVA_DIAS, aplicarComentario, comentariosDe, diasDesde, emPrazoLongo, fmtData, fmtHora, paraData, situacaoPrazo,
} from '../../utils/cautelaPrazo';
import { mensagensCobranca } from '../../utils/cobrancaWhatsApp';
import { normalizar } from '../../components/dashboard/painelUtils';
import { CampoBusca, FiltroPilulas, StatusRotulo, AssinaturaRotulo, BotaoWhatsApp, clamp } from '../../components/pesquisa/PesquisaUi';
import ResultList from '../../components/pesquisa/ResultList';
import MovDetalhesDrawer from '../../components/pesquisa/MovDetalhesDrawer';
import ExcluirMovDialog from '../../components/pesquisa/ExcluirMovDialog';
import { PrazoChip, ComentarioCelula } from '../../components/cautelas/PrazoCautela';
import TransferTypeDialog from '../../dialogs/TransferTypeDialog';
import PassarCadastroDialog from '../../dialogs/PassarCadastroDialog';
import PrazoLongoDialog, { BotaoPrazoLongo } from '../../dialogs/PrazoLongoDialog';
import { useUsuariosPesquisa } from '../../hooks/useListasPesquisa';
import { cadastrosApagados, cadastrosSemAcesso } from '../../services/cadastroService';
import ExportMovimentacoesPdfDialog from '../../dialogs/ExportMovimentacoesPdfDialog';

const ENCERRADAS = ['devolvido', 'transferido', 'devolvidaDeReparo'];
const DAS_ABERTAS = ['sem_assinatura', 'atrasadas', 'justificadas', 'prazo_longo', 'sem_cadastro'];
const ARQUIVO = {
    abertas: 'cautelas_em_aberto', sem_assinatura: 'cautelas_sem_assinatura', atrasadas: 'cautelas_atrasadas',
    justificadas: 'cautelas_justificadas', prazo_longo: 'cautelas_prazo_longo', devolvidas: 'cautelas_devolvidas', todas: 'cautelas_todas', sem_cadastro: 'cautelas_sem_cadastro',
};

const textoBusca = (m) => normalizar([
    m.material_description, m.user_name, m.user_rg, m.sender_name, m.categoria, m.devolvido_por_nome, m.observacoes, m.prazo_longo?.motivo,
    ...comentariosDe(m).flatMap((c) => [c.texto, c.autor_nome]),
].filter(Boolean).join(' '));

const ts = (v) => paraData(v)?.getTime() || 0;

/**
 * Cautelas: uma lista só, com os filtros em uma linha (em aberto, sem assinatura, atrasadas,
 * justificadas, prazo longo, devolvidas, todas). Toda linha mostra o último comentário e deixa comentar.
 * "Em aberto" é a lista de quem cobra: as de prazo longo ficam no filtro delas, com um aviso ali.
 * Os endereços antigos (?aba=...&f=...) continuam valendo.
 */
export default function Cautelas() {
    const navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const currentUser = useCurrentUser();
    const agora = useAgora();
    const { cautelas: abertas, loading: carregandoAbertas, erro: erroAbertas } = useCautelasAbertas();
    const textosWhatsApp = useMemo(() => (carregandoAbertas || erroAbertas ? null : mensagensCobranca(abertas, agora)), [abertas, carregandoAbertas, erroAbertas, agora]);

    const abaParam = params.get('aba');
    const fParam = params.get('f');
    const visao = abaParam === 'devolvidas' || abaParam === 'todas' ? abaParam : DAS_ABERTAS.includes(fParam) ? fParam : 'abertas';
    const soAbertas = visao !== 'devolvidas' && visao !== 'todas';

    const [busca, setBusca] = useState('');
    const buscaDeb = useDebounce(busca, 250);

    const [historico, setHistorico] = useState(null); // todas as cautelas (getDocs), carregadas sob demanda
    const [carregandoHist, setCarregandoHist] = useState(false);
    const [erroHist, setErroHist] = useState(false);

    const [aberto, setAberto] = useState(null); // { id, mov, comentar }
    const [excluindo, setExcluindo] = useState(null);
    const [transferindo, setTransferindo] = useState(null);
    const [passando, setPassando] = useState(null); // cautela de cadastro apagado sendo passada para outro
    const [prazoLongo, setPrazoLongo] = useState(null); // cautela com a janela do prazo longo aberta
    const [aviso, setAviso] = useState(null);
    const { itens: usuarios, loading: carregandoUsuarios } = useUsuariosPesquisa();
    const [apagados, setApagados] = useState(() => new Set()); // ids de militar que não têm mais cadastro
    const [semAcesso, setSemAcesso] = useState(() => new Set()); // ids que nunca abriram o app
    const [pdfAberto, setPdfAberto] = useState(false);
    const [menu, setMenu] = useState(null); // { anchor, mov }
    const [menuExportar, setMenuExportar] = useState(null);

    const role = currentUser.role;
    const isAdminGeral = role === 'admingeral';
    const podeEditarObs = role === 'admin' || role === 'admingeral';
    const podePassar = role === 'admin' || role === 'admingeral' || role === 'BensPatrimoniais';

    // Cautela em aberto de quem não tem mais cadastro: a lista de militares fica em cache, então cada
    // suspeito é conferido no servidor antes de aparecer como "cadastro apagado".
    const suspeitos = useMemo(() => {
        if (carregandoUsuarios || usuarios.length === 0) return '';
        const conhecidos = new Set(usuarios.map((u) => u.id));
        return [...new Set(abertas.map((m) => m.user).filter((id) => id && !conhecidos.has(id)))].sort().join(',');
    }, [abertas, usuarios, carregandoUsuarios]);
    useEffect(() => {
        let ativo = true;
        if (!suspeitos) { setApagados((s) => (s.size ? new Set() : s)); return undefined; }
        cadastrosApagados(suspeitos.split(',')).then((ids) => { if (ativo) setApagados(ids); }).catch((e) => console.error('Cadastros apagados:', e));
        return () => { ativo = false; };
    }, [suspeitos]);

    // Sem assinatura: quem nunca abriu o app não tem como ter visto a cautela
    const semAssinar = useMemo(() => [...new Set(abertas.filter((m) => !m.signed && m.user).map((m) => m.user))].sort().join(','), [abertas]);
    useEffect(() => {
        let ativo = true;
        if (!semAssinar) { setSemAcesso((s) => (s.size ? new Set() : s)); return undefined; }
        cadastrosSemAcesso(semAssinar.split(',')).then((ids) => { if (ativo) setSemAcesso(ids); }).catch((e) => console.error('Acesso ao app:', e));
        return () => { ativo = false; };
    }, [semAssinar]);

    const mudarVisao = (v) => {
        const p = new URLSearchParams(params);
        p.delete('aba');
        p.delete('f');
        if (v === 'devolvidas' || v === 'todas') p.set('aba', v);
        else if (v !== 'abertas') p.set('f', v);
        setParams(p, { replace: true });
    };

    const carregarHistorico = useCallback(async () => {
        setCarregandoHist(true);
        setErroHist(false);
        try {
            const snap = await getDocs(query(collection(db, 'movimentacoes'), where('type', '==', 'cautela'), orderBy('date', 'desc')));
            setHistorico(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
        } catch (e) {
            console.error('Histórico de cautelas:', e);
            setHistorico([]);
            setErroHist(true);
        } finally {
            setCarregandoHist(false);
        }
    }, []);

    useEffect(() => {
        if (!soAbertas && historico === null && !carregandoHist) carregarHistorico();
    }, [soAbertas, historico, carregandoHist, carregarHistorico]);

    const contagens = useMemo(() => {
        const c = { abertas: 0, sem_assinatura: 0, atrasadas: 0, justificadas: 0, prazo_longo: 0, sem_cadastro: 0 };
        for (const m of abertas) {
            if (!m.signed) c.sem_assinatura++;
            if (apagados.has(m.user)) c.sem_cadastro++;
            const s = situacaoPrazo(m, agora).codigo;
            if (s === 'prazo_longo') c.prazo_longo++; else c.abertas++;
            if (s === 'atrasada') c.atrasadas++;
            else if (s === 'justificada') c.justificadas++;
        }
        return c;
    }, [abertas, agora, apagados]);

    const encerradas = useMemo(() => (historico || []).filter((m) => ENCERRADAS.includes(m.status)), [historico]);

    const bateBusca = useMemo(() => {
        const palavras = normalizar(buscaDeb).split(/\s+/).filter(Boolean);
        return (m) => { const t = palavras.length ? textoBusca(m) : ''; return palavras.every((p) => t.includes(p)); };
    }, [buscaDeb]);

    // Quantas de prazo longo ficaram fora de "Em aberto" (das que batem com o que foi digitado)
    const longasFora = useMemo(
        () => (visao === 'abertas' ? abertas.filter((m) => emPrazoLongo(m, agora) && bateBusca(m)).length : 0),
        [visao, abertas, agora, bateBusca],
    );

    const linhas = useMemo(() => {
        let base;
        if (visao === 'devolvidas') {
            base = encerradas;
        } else if (visao === 'todas') {
            // Abertas em tempo real + encerradas do histórico
            const vistos = new Set(abertas.map((m) => m.id));
            base = [...abertas, ...(historico || []).filter((m) => !vistos.has(m.id) && m.status !== 'cautelado')];
        } else {
            base = abertas.filter((m) => {
                if (visao === 'sem_assinatura') return !m.signed;
                if (visao === 'sem_cadastro') return apagados.has(m.user);
                if (visao === 'atrasadas') return situacaoPrazo(m, agora).codigo === 'atrasada';
                if (visao === 'justificadas') return situacaoPrazo(m, agora).codigo === 'justificada';
                return emPrazoLongo(m, agora) === (visao === 'prazo_longo');
            });
        }
        // Quem está na cobrança aparece da mais antiga para a mais nova; prazo longo, da data que chega
        // primeiro para a última; o resto, da mais nova para a mais antiga
        const antigasPrimeiro = ['atrasadas', 'justificadas', 'prazo_longo'].includes(visao);
        const quando = (m) => ts(visao === 'devolvidas' ? (m.returned_date || m.date) : visao === 'prazo_longo' ? m.prazo_longo.ate : m.date);
        return base.filter(bateBusca).sort((a, b) => (antigasPrimeiro ? quando(a) - quando(b) : quando(b) - quando(a)));
    }, [visao, abertas, encerradas, historico, bateBusca, agora, apagados]);

    const carregando = soAbertas ? carregandoAbertas : (carregandoHist || historico === null || (visao === 'todas' && carregandoAbertas));
    const erro = soAbertas ? Boolean(erroAbertas) : erroHist;

    // O painel de detalhes sempre mostra a versão mais nova do registro
    const detalhe = useMemo(() => {
        if (!aberto) return null;
        return abertas.find((m) => m.id === aberto.id) || (historico || []).find((m) => m.id === aberto.id) || aberto.mov;
    }, [aberto, abertas, historico]);

    const verDetalhes = (mov) => setAberto({ id: mov.id, mov, comentar: false });
    const comentar = (mov) => setAberto({ id: mov.id, mov, comentar: true });

    const aposExcluir = (mov) => {
        setHistorico((h) => (h ? h.filter((m) => m.id !== mov.id) : h));
        if (aberto?.id === mov.id) setAberto(null);
    };
    const aposObs = (mov, novo) => setHistorico((h) => (h ? h.map((m) => (m.id === mov.id ? { ...m, observacoes: novo } : m)) : h));
    const aposComentar = (mov, registro) => setHistorico((h) => (h ? h.map((m) => (m.id === mov.id ? aplicarComentario(m, registro) : m)) : h));

    /* ------------------------------ ações por linha ------------------------------ */
    const abrirMenu = (e, mov) => { e.stopPropagation(); setMenu({ anchor: e.currentTarget, mov }); };
    const fecharMenu = () => setMenu(null);
    const acao = (fn) => () => { const mov = menu?.mov; fecharMenu(); if (mov) fn(mov); };

    const acoesLinha = (m) => {
        const subtipo = m.signed ? 'devolucao' : 'assinatura';
        return (
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end' }} onClick={(e) => e.stopPropagation()}>
                {m.status === 'cautelado' && m.user && !apagados.has(m.user) && !(m.signed && emPrazoLongo(m, agora)) && (
                    <Tooltip title={subtipo === 'assinatura' ? 'Cobrar a assinatura pelo chat' : 'Cobrar a devolução pelo chat'}>
                        <IconButton size="small" onClick={() => navigate(linkCobranca(m, subtipo))} aria-label={subtipo === 'assinatura' ? 'Cobrar a assinatura pelo chat' : 'Cobrar a devolução pelo chat'}>
                            <ForumOutlined fontSize="small" />
                        </IconButton>
                    </Tooltip>
                )}
                <Tooltip title="Mais ações">
                    <IconButton size="small" onClick={(e) => abrirMenu(e, m)} aria-label="Mais ações"><MoreVert fontSize="small" /></IconButton>
                </Tooltip>
            </Box>
        );
    };

    /* ------------------------------ colunas ------------------------------ */
    const colMaterial = {
        key: 'material', label: 'Material', minWidth: 200, ordenar: (m) => m.material_description || '',
        render: (m) => (
            <Box sx={{ minWidth: 0 }}>
                <Typography variant="body2" sx={{ fontWeight: 600, ...clamp(2) }}>{m.material_description || '—'}</Typography>
                <Typography variant="caption" color="text.secondary">{m.quantity} un.{m.categoria ? ` · ${m.categoria}` : ''}</Typography>
            </Box>
        ),
    };
    const colMilitar = {
        key: 'militar', label: 'Militar', minWidth: 170, ordenar: (m) => m.user_name || '',
        render: (m) => (
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" sx={clamp(2)}>{m.user_name || '—'}</Typography>
                    {m.user_rg && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontVariantNumeric: 'tabular-nums' }}>RG {m.user_rg}</Typography>}
                    {m.status === 'cautelado' && apagados.has(m.user) && (
                        <Typography variant="caption" sx={{ display: 'block', color: 'error.main', fontWeight: 700 }}>cadastro apagado</Typography>
                    )}
                </Box>
                {textosWhatsApp && <BotaoWhatsApp telefone={m.telefone_responsavel} texto={textosWhatsApp.get(m.user)} />}
            </Box>
        ),
    };
    const colData = {
        key: 'data', label: 'Cautelada em', minWidth: 150, ordenar: (m) => ts(m.date),
        render: (m) => (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, alignItems: 'flex-start' }}>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {fmtData(m.date)} <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.75rem' }}>{fmtHora(m.date)}</Box>
                </Typography>
                {m.status === 'cautelado' && <PrazoChip mov={m} agora={agora} />}
                {m.sender_name && <Typography variant="caption" color="text.secondary" sx={clamp(1)}>por {m.sender_name}</Typography>}
            </Box>
        ),
    };
    const colAssinatura = {
        key: 'assinatura', label: 'Assinatura', minWidth: 120,
        render: (m) => (
            <Box>
                <AssinaturaRotulo signed={m.signed} />
                {!m.signed && m.status === 'cautelado' && !apagados.has(m.user) && semAcesso.has(m.user) && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>nunca abriu o app</Typography>
                )}
            </Box>
        ),
    };
    const colComentarios = {
        key: 'comentarios', label: 'Comentários', minWidth: 240, width: 340,
        render: (m) => <ComentarioCelula mov={m} agora={agora} onComentar={comentar} />,
    };
    const colAcoes = { key: 'acoes', label: '', align: 'right', width: 88, render: acoesLinha };
    const colEncerrada = {
        key: 'encerrada', label: 'Encerrada em', minWidth: 130, ordenar: (m) => ts(m.returned_date),
        render: (m) => (
            <Box>
                <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.returned_date)}</Typography>
                {paraData(m.date) && paraData(m.returned_date) && (
                    <Typography variant="caption" color="text.secondary">ficou {diasDesde(m.date, paraData(m.returned_date))} dia(s)</Typography>
                )}
            </Box>
        ),
    };
    const colSituacao = {
        key: 'situacao', label: 'Situação', minWidth: 150,
        render: (m) => (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, alignItems: 'flex-start' }}>
                <StatusRotulo mov={m} />
                {m.devolvido_por_nome && <Typography variant="caption" color="text.secondary">recebida por {m.devolvido_por_nome}</Typography>}
            </Box>
        ),
    };

    const colunas = visao === 'devolvidas'
        ? [colMaterial, colMilitar, colData, colEncerrada, colSituacao, colComentarios, colAcoes]
        : visao === 'todas'
            ? [colMaterial, colMilitar, colData, colSituacao, colAssinatura, colComentarios, colAcoes]
            : [colMaterial, colMilitar, colData, colAssinatura, colComentarios, colAcoes];

    /* ------------------------------ cartão do celular ------------------------------ */
    const cartaoMobile = (m) => (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="subtitle2" sx={{ fontWeight: 700, lineHeight: 1.3, ...clamp(2) }}>{m.material_description}</Typography>
                    <Typography variant="body2" color="text.secondary" noWrap>{m.quantity} un. · {m.user_name || '—'}</Typography>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', mr: -1, mt: -0.5 }} onClick={(e) => e.stopPropagation()}>
                    {textosWhatsApp && <BotaoWhatsApp telefone={m.telefone_responsavel} texto={textosWhatsApp.get(m.user)} />}
                    {acoesLinha(m)}
                </Box>
            </Box>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>{fmtData(m.date)}</Typography>
                {m.status === 'cautelado' ? <PrazoChip mov={m} agora={agora} /> : <StatusRotulo mov={m} sx={{ fontSize: '0.75rem' }} />}
                {m.status === 'cautelado' && !m.signed && <AssinaturaRotulo signed={false} />}
                {m.status === 'cautelado' && apagados.has(m.user) && (
                    <Typography variant="caption" sx={{ color: 'error.main', fontWeight: 700 }}>cadastro apagado</Typography>
                )}
                {m.status === 'cautelado' && !m.signed && !apagados.has(m.user) && semAcesso.has(m.user) && (
                    <Typography variant="caption" color="text.secondary">nunca abriu o app</Typography>
                )}
            </Box>
            {m.status !== 'cautelado' && m.returned_date && (
                <Typography variant="caption" color="text.secondary">Encerrada em {fmtData(m.returned_date)}{m.devolvido_por_nome ? ` · recebida por ${m.devolvido_por_nome}` : ''}</Typography>
            )}
            <ComentarioCelula mov={m} agora={agora} onComentar={comentar} />
        </Box>
    );

    const m = menu?.mov;
    const menuLonga = Boolean(m) && emPrazoLongo(m, agora); // não se cobra a devolução; a assinatura, sim
    const cobrancaWpp = m && m.status === 'cautelado' && !(m.signed && menuLonga) ? linkWhatsApp(m.telefone_responsavel, m.signed ? textosWhatsApp?.get(m.user) : textoCobranca(m.user_name, m, 'assinatura')) : null;

    const filtros = [
        { valor: 'abertas', label: 'Em aberto', contagem: carregandoAbertas ? undefined : contagens.abertas },
        { valor: 'sem_assinatura', label: 'Sem assinatura', contagem: carregandoAbertas ? undefined : contagens.sem_assinatura, cor: 'error' },
        { valor: 'atrasadas', label: 'Atrasadas', contagem: carregandoAbertas ? undefined : contagens.atrasadas, cor: 'error' },
        { valor: 'justificadas', label: 'Justificadas', contagem: carregandoAbertas ? undefined : contagens.justificadas },
        { valor: 'prazo_longo', label: 'Prazo longo', contagem: carregandoAbertas ? undefined : contagens.prazo_longo },
        ...(contagens.sem_cadastro > 0 || visao === 'sem_cadastro' ? [{ valor: 'sem_cadastro', label: 'Cadastro apagado', contagem: contagens.sem_cadastro, cor: 'error' }] : []),
        { valor: 'devolvidas', label: 'Devolvidas', contagem: historico ? encerradas.length : undefined },
        { valor: 'todas', label: 'Todas' },
    ];

    const explicacao = {
        sem_assinatura: 'O militar ainda não assinou no app. A cautela aparece para ele na tela inicial; cobre pelo chat se precisar. Quem nunca abriu o app precisa ser avisado por fora (WhatsApp).',
        sem_cadastro: 'O cadastro do militar foi apagado e a cautela ficou sem dono: ninguém consegue assinar nem é cobrado. Em "Mais ações", passe para o cadastro certo ou registre a devolução.',
        atrasadas: `Passaram de ${PRAZO_CAUTELA_DIAS} dias sem justificativa válida. Cobre a devolução ou comente o motivo: o comentário vale como justificativa por ${VALIDADE_JUSTIFICATIVA_DIAS} dias.`,
        justificadas: `Passaram de ${PRAZO_CAUTELA_DIAS} dias, mas têm justificativa recente. Ela vale ${VALIDADE_JUSTIFICATIVA_DIAS} dias; sem novo comentário, a cautela volta para “Atrasadas”.`,
        prazo_longo: 'Material que fica fora por mais tempo (curso, evento). Ninguém cobra até a data prevista; se não voltar até lá, a cautela entra sozinha em “Atrasadas”.',
    }[visao];

    const vazio = erro
        ? { titulo: 'Não foi possível carregar as cautelas', descricao: 'Confira a internet. Se continuar, saia e entre de novo no app.', acao: <Button variant="outlined" onClick={() => (soAbertas ? window.location.reload() : carregarHistorico())} sx={{ textTransform: 'none', fontWeight: 700 }}>Tentar de novo</Button> }
        : longasFora > 0 // nunca dizer que não existe o que está em prazo longo
            ? { titulo: `${longasFora} ${longasFora === 1 ? 'cautela' : 'cautelas'} em prazo longo`, descricao: 'Ninguém cobra a devolução até a data prevista.', acao: <Button variant="outlined" onClick={() => mudarVisao('prazo_longo')} sx={{ textTransform: 'none', fontWeight: 700 }}>Ver</Button> }
        : busca.trim()
            ? { titulo: 'Nada bate com esse filtro', descricao: 'Tente outra palavra ou limpe o campo.', acao: <Button onClick={() => setBusca('')} sx={{ textTransform: 'none', fontWeight: 700 }}>Limpar o filtro</Button> }
            : visao === 'atrasadas'
                ? { titulo: 'Nenhuma cautela atrasada', descricao: `Nenhuma cautela passou de ${PRAZO_CAUTELA_DIAS} dias sem justificativa.` }
                : visao === 'sem_assinatura'
                    ? { titulo: 'Todas as cautelas estão assinadas', descricao: 'Quando uma cautela nova for feita, ela aparece aqui até o militar assinar.' }
                    : visao === 'justificadas'
                        ? { titulo: 'Nenhuma cautela justificada', descricao: 'Aqui ficam as cautelas fora do prazo que têm um comentário recente explicando o motivo.' }
                        : visao === 'prazo_longo'
                            ? { titulo: 'Nenhuma cautela de prazo longo', descricao: 'Para marcar uma, toque nos três pontinhos da cautela e escolha “Prazo longo”.' }
                            : { titulo: 'Nenhuma cautela aqui', descricao: soAbertas ? 'Não há cautela em aberto no momento.' : 'Ainda não há cautelas nesta lista.' };

    return (
        <Box>
            <FiltroPilulas opcoes={filtros} valor={visao} onChange={mudarVisao} rotulo="Quais cautelas mostrar" sx={{ mb: 1.5 }} />

            <Box sx={{ display: 'flex', gap: 1.25, alignItems: 'center', flexWrap: 'wrap', mb: explicacao ? 1 : 1.5 }}>
                <Box sx={{ flex: '1 1 280px', minWidth: 0, maxWidth: 520 }}>
                    <CampoBusca value={busca} onChange={setBusca} placeholder="Filtrar por material, militar, RG ou comentário" />
                </Box>
                <Typography variant="body2" color="text.secondary" aria-live="polite" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                    {carregando ? 'Carregando...' : `${linhas.length} ${linhas.length === 1 ? 'cautela' : 'cautelas'}`}
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ml: 'auto' }}>
                    {!soAbertas && (
                        <Tooltip title="Recarregar a lista">
                            <span><IconButton onClick={carregarHistorico} disabled={carregandoHist} aria-label="Recarregar a lista"><Refresh /></IconButton></span>
                        </Tooltip>
                    )}
                    <Button variant="outlined" startIcon={<FileDownloadOutlined />} onClick={(e) => setMenuExportar(e.currentTarget)} sx={{ textTransform: 'none', fontWeight: 700 }}>
                        Exportar
                    </Button>
                </Box>
            </Box>

            {explicacao && <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, maxWidth: '75ch' }}>{explicacao}</Typography>}
            {longasFora > 0 && linhas.length > 0 && (
                <Typography variant="body2" color="text.secondary" component="div" sx={{ mb: 1 }}>
                    {longasFora === 1 ? '1 cautela de prazo longo ' : `${longasFora} cautelas de prazo longo `}
                    {buscaDeb.trim()
                        ? (longasFora === 1 ? 'também bate com o filtro.' : 'também batem com o filtro.')
                        : (longasFora === 1 ? 'não está nesta lista.' : 'não estão nesta lista.')}
                    <Button size="small" onClick={() => mudarVisao('prazo_longo')} sx={{ textTransform: 'none', fontWeight: 700, minWidth: 0, ml: 0.5 }}>Ver</Button>
                </Typography>
            )}

            <ResultList rows={linhas} columns={colunas} loading={carregando} onRowClick={verDetalhes} mobile={cartaoMobile} vazio={vazio} />

            {/* Menu de ações da linha */}
            <Menu anchorEl={menu?.anchor} open={Boolean(menu)} onClose={fecharMenu} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
                <MenuItem onClick={acao(verDetalhes)}><ListItemIcon><VisibilityOutlined fontSize="small" /></ListItemIcon><ListItemText>Ver detalhes</ListItemText></MenuItem>
                <MenuItem onClick={acao(comentar)}><ListItemIcon><ChatBubbleOutline fontSize="small" /></ListItemIcon><ListItemText>Comentar</ListItemText></MenuItem>
                {podePassar && m?.status === 'cautelado' && (
                    <MenuItem onClick={acao(setPrazoLongo)}><ListItemIcon><EventOutlined fontSize="small" /></ListItemIcon><ListItemText>{menuLonga ? 'Mudar o prazo longo' : 'Prazo longo'}</ListItemText></MenuItem>
                )}
                {m?.user && <MenuItem onClick={acao((x) => navigate(`/search/militar?id=${x.user}`))}><ListItemIcon><PersonOutline fontSize="small" /></ListItemIcon><ListItemText>Tudo deste militar</ListItemText></MenuItem>}
                {m?.material && <MenuItem onClick={acao((x) => navigate(`/search/material?id=${x.material}`))}><ListItemIcon><Inventory2Outlined fontSize="small" /></ListItemIcon><ListItemText>Tudo deste material</ListItemText></MenuItem>}
                {m?.status === 'cautelado' && m.user && (!menuLonga || !m.signed || apagados.has(m.user)) && <Divider />}
                {m?.status === 'cautelado' && m.user && !apagados.has(m.user) && !m.signed && (
                    <MenuItem onClick={acao((x) => navigate(linkCobranca(x, 'assinatura')))}><ListItemIcon><DrawOutlined fontSize="small" /></ListItemIcon><ListItemText>Cobrar a assinatura (chat)</ListItemText></MenuItem>
                )}
                {m?.status === 'cautelado' && m.user && !apagados.has(m.user) && !menuLonga && (
                    <MenuItem onClick={acao((x) => navigate(linkCobranca(x, 'devolucao')))}><ListItemIcon><ForumOutlined fontSize="small" /></ListItemIcon><ListItemText>Cobrar a devolução (chat)</ListItemText></MenuItem>
                )}
                {cobrancaWpp && (
                    <MenuItem component="a" href={cobrancaWpp} target="_blank" rel="noopener noreferrer" onClick={fecharMenu}>
                        <ListItemIcon><WhatsApp fontSize="small" sx={{ color: '#25D366' }} /></ListItemIcon><ListItemText>{m.signed ? 'Cobrar a devolução (WhatsApp)' : 'Cobrar a assinatura (WhatsApp)'}</ListItemText>
                    </MenuItem>
                )}
                {podePassar && m?.user && apagados.has(m.user) && (
                    <MenuItem onClick={acao(setPassando)}><ListItemIcon><PersonOutline fontSize="small" /></ListItemIcon><ListItemText>Passar para outro cadastro</ListItemText></MenuItem>
                )}
                {isAdminGeral && <Divider />}
                {isAdminGeral && m?.status === 'cautelado' && (
                    <MenuItem onClick={acao(setTransferindo)}><ListItemIcon><TransferWithinAStation fontSize="small" /></ListItemIcon><ListItemText>Transferir tipo</ListItemText></MenuItem>
                )}
                {isAdminGeral && (
                    <MenuItem onClick={acao(setExcluindo)} sx={{ color: 'error.main' }}><ListItemIcon><DeleteForever fontSize="small" color="error" /></ListItemIcon><ListItemText>Excluir movimentação</ListItemText></MenuItem>
                )}
            </Menu>

            {/* Exportar */}
            <Menu anchorEl={menuExportar} open={Boolean(menuExportar)} onClose={() => setMenuExportar(null)}>
                <MenuItem disabled={linhas.length === 0} onClick={() => { setMenuExportar(null); exportarMovimentacoes(linhas, ARQUIVO[visao]); }}>
                    <ListItemIcon><GridOnOutlined fontSize="small" /></ListItemIcon>
                    <ListItemText primary="Planilha Excel" secondary={`${linhas.length} registro(s) da lista atual`} />
                </MenuItem>
                <MenuItem onClick={() => { setMenuExportar(null); setPdfAberto(true); }}>
                    <ListItemIcon><PictureAsPdfOutlined fontSize="small" /></ListItemIcon>
                    <ListItemText primary="Relatório em PDF" secondary="Por período e tipos de movimentação" />
                </MenuItem>
            </Menu>

            <MovDetalhesDrawer
                open={Boolean(detalhe)}
                mov={detalhe}
                agora={agora}
                focoComentario={Boolean(aberto?.comentar)}
                onClose={() => setAberto(null)}
                podeEditarObs={podeEditarObs}
                onObsSalva={aposObs}
                onComentado={aposComentar}
                acoes={detalhe && detalhe.status === 'cautelado' && detalhe.user ? (
                    <>
                        <BotaoPrazoLongo mov={detalhe} onSalvo={(msg) => { setAviso(msg); setAberto(null); }} />
                        {!detalhe.signed && <Button size="small" startIcon={<DrawOutlined />} onClick={() => navigate(linkCobranca(detalhe, 'assinatura'))} sx={{ textTransform: 'none', fontWeight: 700 }}>Cobrar a assinatura</Button>}
                        {!emPrazoLongo(detalhe, agora) && <Button size="small" variant="outlined" startIcon={<ForumOutlined />} onClick={() => navigate(linkCobranca(detalhe, 'devolucao'))} sx={{ textTransform: 'none', fontWeight: 700 }}>Cobrar a devolução</Button>}
                    </>
                ) : null}
            />

            <ExcluirMovDialog mov={excluindo} onClose={() => setExcluindo(null)} onExcluida={aposExcluir} />

            <TransferTypeDialog
                open={Boolean(transferindo)}
                onClose={() => setTransferindo(null)}
                movimentacao={transferindo}
                onTransferComplete={() => { setTransferindo(null); setAberto(null); if (historico !== null) carregarHistorico(); }}
                currentUserId={currentUser.userId}
                currentUserName={currentUser.fullName || currentUser.username}
            />

            <ExportMovimentacoesPdfDialog open={pdfAberto} onClose={() => setPdfAberto(false)} searchTerm={busca} />

            {prazoLongo && <PrazoLongoDialog mov={prazoLongo} onClose={() => setPrazoLongo(null)} onSalvo={setAviso} />}

            <PassarCadastroDialog
                open={Boolean(passando)}
                onClose={() => setPassando(null)}
                origem={passando ? { id: passando.user, nome: passando.user_name, rg: passando.user_rg } : null}
                usuarios={usuarios}
                autor={{ userId: currentUser.userId, userName: currentUser.fullName || currentUser.username }}
                onFeito={({ mensagem }) => { setAviso(mensagem); setAberto(null); if (historico !== null) carregarHistorico(); }}
            />
            <Snackbar open={Boolean(aviso)} autoHideDuration={7000} onClose={() => setAviso(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
                <Alert severity="success" variant="filled" onClose={() => setAviso(null)}>{aviso}</Alert>
            </Snackbar>
        </Box>
    );
}
