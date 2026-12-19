import { useEffect, useState } from 'react';
import { Drawer, Box, Typography, IconButton, Divider, TextField, Button, Tooltip, useMediaQuery, useTheme } from '@mui/material';
import { Close, ContentCopy, EditOutlined } from '@mui/icons-material';
import { doc, updateDoc } from 'firebase/firestore';
import db from '../../firebase/db';
import { TipoRotulo, StatusRotulo, AssinaturaRotulo, BotaoWhatsApp, infoTipo } from './PesquisaUi';
import { PrazoChip } from '../cautelas/PrazoCautela';
import Comentarios from '../cautelas/Comentarios';
import { diasDesde, fmtData, fmtDataHora, isCautelaAberta, paraData } from '../../utils/cautelaPrazo';
import { useMensagensCobranca } from '../../hooks/useCautelasAbertas';
import useReparosDoMaterial from '../../hooks/useReparosDoMaterial';
import { ehReparo, localDoReparo, seiDoReparo } from '../../utils/reparos';
import ReparosDoMaterial, { ListaAnexos, SeiCopiavel } from '../reparos/ReparoPecas';

function Linha({ label, children, valor }) {
    const conteudo = children ?? valor;
    if (conteudo === null || conteudo === undefined || conteudo === '') return null;
    return (
        <Box sx={{ display: 'flex', gap: 1.5, py: 0.5, alignItems: 'flex-start' }}>
            <Typography variant="body2" color="text.secondary" sx={{ width: 118, flexShrink: 0 }}>{label}</Typography>
            <Box sx={{ flex: 1, minWidth: 0, fontSize: '0.875rem', wordBreak: 'break-word' }}>{conteudo}</Box>
        </Box>
    );
}

function Bloco({ titulo, children }) {
    return (
        <Box component="section" sx={{ py: 2 }}>
            <Typography variant="subtitle2" component="h3" sx={{ fontWeight: 700, mb: 0.75 }}>{titulo}</Typography>
            {children}
        </Box>
    );
}

/** Componente à parte: só lê as cautelas em aberto com o painel aberto. */
function WhatsAppCobranca({ mov }) {
    const textos = useMensagensCobranca();
    return textos && <BotaoWhatsApp telefone={mov.telefone_responsavel} texto={textos.get(mov.user)} />;
}

/**
 * Detalhes completos de um registro de movimentação (ou alocação em viatura), com os
 * comentários logo no topo: é onde se lê e se escreve sobre a cautela.
 * `focoComentario` abre já com o cursor no campo de comentário.
 */
export default function MovDetalhesDrawer({ open, mov, onClose, acoes, podeEditarObs = false, onObsSalva, onComentado, focoComentario = false, agora }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const [editando, setEditando] = useState(false);
    const [obs, setObs] = useState('');
    const [salvando, setSalvando] = useState(false);
    const [erroObs, setErroObs] = useState('');
    const [copiado, setCopiado] = useState(false);

    useEffect(() => { setEditando(false); setObs(mov?.observacoes || ''); setCopiado(false); setErroObs(''); }, [mov?.id, mov?.observacoes]);

    // Reparo: os outros reparos do mesmo material vêm junto, cada um com os seus documentos
    const { reparos: reparosDoMaterial } = useReparosDoMaterial(open && ehReparo(mov) ? mov.material : null);

    if (!mov) return null;
    const ehAlocacao = mov.origem === 'alocado';
    const devolvida = paraData(mov.returned_date);
    const fim = devolvida || new Date();
    const duracao = paraData(mov.date) ? diasDesde(mov.date, fim) : null;
    const obsRegistro = mov.observacoes || mov.obs || mov.motivo || '';

    const salvarObs = async () => {
        setSalvando(true);
        setErroObs('');
        try {
            const novo = obs.trim() || null;
            await updateDoc(doc(db, 'movimentacoes', mov.id), { observacoes: novo });
            onObsSalva?.(mov, novo);
            setEditando(false);
        } catch (e) {
            console.error('Salvar observação:', e);
            setErroObs(e?.code === 'permission-denied' ? 'Sem permissão. Saia e entre de novo no app.' : 'Não foi possível salvar a observação.');
        } finally {
            setSalvando(false);
        }
    };

    const copiarId = () => {
        navigator.clipboard?.writeText(mov.id).then(() => setCopiado(true)).catch(() => {});
    };

    return (
        <Drawer
            anchor={isMobile ? 'bottom' : 'right'}
            open={open}
            onClose={onClose}
            PaperProps={{ sx: { display: 'flex', flexDirection: 'column', width: isMobile ? '100%' : 480, maxHeight: isMobile ? 'min(92dvh, calc(100dvh - env(safe-area-inset-top, 0px) - 12px))' : '100%', borderTopLeftRadius: isMobile ? 16 : 0, borderTopRightRadius: isMobile ? 16 : 0, pb: isMobile && !acoes ? 'env(safe-area-inset-bottom, 0px)' : 0 } }}
        >
            <Box sx={{ px: 2.5, pt: 2, pb: 1.5, display: 'flex', gap: 1, alignItems: 'flex-start', borderBottom: '1px solid', borderColor: 'divider' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h6" component="h2" sx={{ fontWeight: 700, lineHeight: 1.25, wordBreak: 'break-word' }}>{mov.material_description || '—'}</Typography>
                    <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
                        {[mov.quantity != null ? `${mov.quantity} un.` : null, mov.user_name, mov.date ? fmtDataHora(mov.date) : null].filter(Boolean).join(' · ')}
                    </Typography>
                    <Box sx={{ display: 'flex', columnGap: 1.5, rowGap: 0.5, flexWrap: 'wrap', alignItems: 'center', mt: 1 }}>
                        <TipoRotulo type={ehAlocacao ? 'alocado' : mov.type} />
                        {!ehAlocacao && <StatusRotulo mov={mov} />}
                        {isCautelaAberta(mov) && <PrazoChip mov={mov} agora={agora} />}
                    </Box>
                </Box>
                <IconButton onClick={onClose} aria-label="Fechar detalhes" edge="end"><Close /></IconButton>
            </Box>

            <Box sx={{ px: 2.5, overflowY: 'auto', flex: 1 }}>
                {!ehAlocacao && (
                    <>
                        <Bloco titulo="Comentários">
                            <Comentarios mov={mov} agora={agora} foco={focoComentario} onComentado={onComentado} />
                            {(obsRegistro || podeEditarObs) && (
                                <Box sx={{ pt: 1, mt: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
                                    {editando ? (
                                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                            <TextField value={obs} onChange={(e) => setObs(e.target.value)} multiline minRows={2} maxRows={8} fullWidth autoFocus disabled={salvando} label="Observação do registro" size="small" error={Boolean(erroObs)} helperText={erroObs || undefined} />
                                            <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                                                <Button size="small" onClick={() => { setEditando(false); setObs(mov.observacoes || ''); setErroObs(''); }} disabled={salvando} sx={{ textTransform: 'none' }}>Cancelar</Button>
                                                <Button size="small" variant="outlined" onClick={salvarObs} disabled={salvando} sx={{ textTransform: 'none', fontWeight: 700 }}>{salvando ? 'Salvando...' : 'Salvar'}</Button>
                                            </Box>
                                        </Box>
                                    ) : (
                                        <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                                            <Box sx={{ flex: 1, minWidth: 0 }}>
                                                <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: obsRegistro ? 'text.primary' : 'text.secondary' }}>
                                                    {obsRegistro || 'Sem observação no registro.'}
                                                </Typography>
                                                {obsRegistro && (
                                                    <Typography variant="caption" color="text.secondary">
                                                        Observação escrita no registro{mov.sender_name ? ` · ${mov.sender_name}` : ''}
                                                    </Typography>
                                                )}
                                            </Box>
                                            {podeEditarObs && (
                                                <Tooltip title={obsRegistro ? 'Editar a observação do registro' : 'Escrever a observação do registro'}>
                                                    <IconButton size="small" onClick={() => setEditando(true)} aria-label="Editar a observação do registro"><EditOutlined fontSize="small" /></IconButton>
                                                </Tooltip>
                                            )}
                                        </Box>
                                    )}
                                </Box>
                            )}
                        </Bloco>
                        <Divider />
                    </>
                )}

                <Bloco titulo="Registro">
                    <Linha label="Quantidade" valor={mov.quantity != null ? `${mov.quantity} un.` : null} />
                    <Linha label="Categoria" valor={mov.categoria} />
                    {mov.type === 'saída' && <Linha label="Destino" valor={mov.subtype === 'viatura' ? 'Viatura' : mov.subtype === 'consumo' ? 'Consumo' : null} />}
                    {(mov.type === 'cautela' || mov.type === 'saída' || mov.type === 'troca') && mov.signed !== undefined && (
                        <Linha label="Assinatura"><AssinaturaRotulo signed={mov.signed} /></Linha>
                    )}
                    <Linha label="Passagens" valor={Number(mov.passagens) > 0 ? `${mov.passagens} de 3 (transferências entre militares)` : null} />
                    <Linha label="Viatura" valor={mov.viatura_description || mov.viatura_prefixo} />
                </Bloco>
                <Divider />

                <Bloco titulo="Pessoas">
                    <Linha label={ehAlocacao ? 'Alocado por' : 'Militar'}>
                        {mov.user_name ? (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <span>{mov.user_name}{mov.user_rg ? ` · RG ${mov.user_rg}` : ''}</span>
                                <WhatsAppCobranca mov={mov} />
                            </Box>
                        ) : null}
                    </Linha>
                    <Linha label="Telefone" valor={mov.telefone_responsavel} />
                    <Linha label="Registrado por" valor={mov.sender_name} />
                    <Linha label="Recebido por" valor={mov.devolvido_por_nome} />
                    <Linha label="Transferida para" valor={mov.transferido_para_nome} />
                </Bloco>
                <Divider />

                <Bloco titulo="Datas">
                    <Linha label="Registrada em" valor={mov.date ? fmtDataHora(mov.date) : null} />
                    <Linha label="Assinada em" valor={mov.signed_date ? fmtDataHora(mov.signed_date) : null} />
                    <Linha label="Prazo longo" valor={mov.prazo_longo ? `${mov.prazo_longo.motivo}, até ${fmtData(mov.prazo_longo.ate)}` : null} />
                    <Linha label={mov.status === 'devolvidaDeReparo' ? 'Retornou em' : mov.status === 'transferido' ? 'Transferida em' : 'Devolvida em'} valor={devolvida ? fmtDataHora(devolvida) : null} />
                    {duracao !== null && (mov.type === 'cautela' || mov.type === 'reparo') && (
                        <Linha label={devolvida ? 'Ficou fora' : 'Em aberto há'} valor={`${duracao} ${duracao === 1 ? 'dia' : 'dias'}`} />
                    )}
                </Bloco>

                {ehReparo(mov) ? (
                    <>
                        <Divider />
                        <Bloco titulo="Reparo">
                            <Linha label="Local" valor={localDoReparo(mov)} />
                            <Linha label="Nº SEI">{seiDoReparo(mov) ? <SeiCopiavel sei={seiDoReparo(mov)} /> : null}</Linha>
                            <Linha label="Motivo" valor={mov.motivoReparo} />
                            <Box sx={{ mt: 1 }}>
                                <ListaAnexos anexos={(reparosDoMaterial.find((r) => r.id === mov.id) || mov).anexos || []} vazio="Sem PDF ou foto neste reparo." />
                            </Box>
                        </Bloco>
                        {reparosDoMaterial.some((r) => r.id !== mov.id) && (
                            <>
                                <Divider />
                                <Bloco titulo={`Outros reparos deste material (${reparosDoMaterial.filter((r) => r.id !== mov.id).length})`}>
                                    <ReparosDoMaterial reparos={reparosDoMaterial.filter((r) => r.id !== mov.id)} agora={agora} />
                                </Bloco>
                            </>
                        )}
                    </>
                ) : (mov.repairLocation || mov.seiNumber || mov.motivoReparo) && (
                    <>
                        <Divider />
                        <Bloco titulo="Reparo">
                            <Linha label="Local" valor={mov.repairLocation} />
                            <Linha label="Nº SEI" valor={mov.seiNumber} />
                            <Linha label="Motivo" valor={mov.motivoReparo} />
                        </Bloco>
                    </>
                )}

                {(mov.original_type || mov.transferred_by_name) && (
                    <>
                        <Divider />
                        <Bloco titulo="Mudança de tipo">
                            <Linha label="Tipo original" valor={mov.original_type ? infoTipo(mov.original_type).label : null} />
                            <Linha label="Alterado por" valor={mov.transferred_by_name} />
                            <Linha label="Em" valor={mov.transferred_at ? fmtDataHora(mov.transferred_at) : null} />
                            <Linha label="Observação" valor={mov.observacoes_transferencia} />
                        </Bloco>
                    </>
                )}

                <Divider />
                <Box sx={{ py: 1.5, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                    <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>Código do registro: {mov.id}</Typography>
                    <Tooltip title={copiado ? 'Copiado!' : 'Copiar o código'}>
                        <IconButton size="small" onClick={copiarId} aria-label="Copiar o código do registro"><ContentCopy sx={{ fontSize: 15 }} /></IconButton>
                    </Tooltip>
                </Box>
            </Box>

            {acoes && (
                <Box sx={{ px: 2.5, py: 1.5, borderTop: '1px solid', borderColor: 'divider', display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end', pb: isMobile ? 'calc(12px + env(safe-area-inset-bottom))' : 1.5 }}>
                    {acoes}
                </Box>
            )}
        </Drawer>
    );
}
