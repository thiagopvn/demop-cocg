import { useEffect, useState } from 'react';
import {
    Drawer, Box, Typography, IconButton, Divider, Chip, TextField, Button, Tooltip, alpha, useMediaQuery, useTheme,
} from '@mui/material';
import {
    Close, PersonOutline, EventOutlined, LocalShippingOutlined, BuildOutlined, NotesOutlined, HistoryOutlined,
    ContentCopy, EditOutlined, SwapHorizOutlined, BadgeOutlined, Inventory2Outlined,
} from '@mui/icons-material';
import { doc, updateDoc } from 'firebase/firestore';
import db from '../../firebase/db';
import { TipoChip, StatusChip, AssinaturaChip, BotaoWhatsApp, infoTipo } from './PesquisaUi';
import { PrazoChip, JustificativaCelula } from '../cautelas/PrazoCautela';
import { diasDesde, fmtDataHora, historicoJustificativas, isCautelaAberta, paraData } from '../../utils/cautelaPrazo';

function Linha({ label, children, valor }) {
    const conteudo = children ?? valor;
    if (conteudo === null || conteudo === undefined || conteudo === '') return null;
    return (
        <Box sx={{ display: 'flex', gap: 1.5, py: 0.6, alignItems: 'flex-start' }}>
            <Typography variant="caption" color="text.secondary" sx={{ width: 118, flexShrink: 0, fontWeight: 700, pt: 0.2 }}>{label}</Typography>
            <Box sx={{ flex: 1, minWidth: 0, fontSize: '0.875rem', wordBreak: 'break-word' }}>{conteudo}</Box>
        </Box>
    );
}

function Bloco({ icon, titulo, children }) {
    const Icon = icon;
    return (
        <Box sx={{ py: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.5 }}>
                <Icon sx={{ fontSize: 18, color: 'text.secondary' }} />
                <Typography variant="overline" sx={{ fontWeight: 800, lineHeight: 1.5, color: 'text.secondary', letterSpacing: '0.08em' }}>{titulo}</Typography>
            </Box>
            {children}
        </Box>
    );
}

/**
 * Detalhes completos de um registro de movimentação (ou alocação em viatura).
 * Substitui o popover de "passar o mouse": funciona no celular e mostra tudo.
 */
export default function MovDetalhesDrawer({ open, mov, onClose, acoes, podeEditarObs = false, onObsSalva, onJustificar, agora }) {
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const [editando, setEditando] = useState(false);
    const [obs, setObs] = useState('');
    const [salvando, setSalvando] = useState(false);
    const [copiado, setCopiado] = useState(false);

    useEffect(() => { setEditando(false); setObs(mov?.observacoes || ''); setCopiado(false); }, [mov?.id, mov?.observacoes]);

    if (!mov) return null;
    const ehAlocacao = mov.origem === 'alocado';
    const tipo = infoTipo(ehAlocacao ? 'alocado' : mov.type);
    const TipoIcon = tipo.icon;
    const justificativas = historicoJustificativas(mov);
    const devolvida = paraData(mov.returned_date);
    const fim = devolvida || new Date();
    const duracao = paraData(mov.date) ? diasDesde(mov.date, fim) : null;

    const salvarObs = async () => {
        setSalvando(true);
        try {
            const novo = obs.trim() || null;
            await updateDoc(doc(db, 'movimentacoes', mov.id), { observacoes: novo });
            onObsSalva?.(mov, novo);
            setEditando(false);
        } catch (e) {
            console.error('Salvar observação:', e);
            alert(`Erro ao salvar observação: ${e.message}`);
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
            PaperProps={{ sx: { display: 'flex', flexDirection: 'column', width: isMobile ? '100%' : 460, maxHeight: isMobile ? '92dvh' : '100%', borderTopLeftRadius: isMobile ? 16 : 0, borderTopRightRadius: isMobile ? 16 : 0 } }}
        >
            <Box sx={{ px: 2.5, pt: 2, pb: 1.5, display: 'flex', gap: 1.5, alignItems: 'flex-start', borderBottom: `1px solid ${alpha(theme.palette.divider, 1)}` }}>
                <Box sx={{ width: 42, height: 42, borderRadius: 2, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0, bgcolor: alpha(theme.palette[tipo.cor]?.main || theme.palette.primary.main, 0.14), color: theme.palette[tipo.cor]?.main || 'primary.main' }}>
                    <TipoIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="h6" sx={{ fontWeight: 800, lineHeight: 1.25, wordBreak: 'break-word' }}>{mov.material_description || '—'}</Typography>
                    <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 0.75 }}>
                        <TipoChip type={ehAlocacao ? 'alocado' : mov.type} />
                        {!ehAlocacao && <StatusChip mov={mov} />}
                        {isCautelaAberta(mov) && <PrazoChip mov={mov} agora={agora} />}
                    </Box>
                </Box>
                <IconButton onClick={onClose} aria-label="Fechar detalhes"><Close /></IconButton>
            </Box>

            <Box sx={{ px: 2.5, overflowY: 'auto', flex: 1 }}>
                <Bloco icon={Inventory2Outlined} titulo="Registro">
                    <Linha label="Quantidade" valor={mov.quantity != null ? `${mov.quantity} un.` : null} />
                    <Linha label="Categoria" valor={mov.categoria} />
                    {mov.type === 'saída' && <Linha label="Destino" valor={mov.subtype === 'viatura' ? 'Viatura' : mov.subtype === 'consumo' ? 'Consumo' : null} />}
                    {(mov.type === 'cautela' || mov.type === 'saída' || mov.type === 'troca') && mov.signed !== undefined && (
                        <Linha label="Assinatura"><AssinaturaChip signed={mov.signed} /></Linha>
                    )}
                    <Linha label="Passagens" valor={Number(mov.passagens) > 0 ? `${mov.passagens} de 3 (transferências entre militares)` : null} />
                </Bloco>
                <Divider />

                <Bloco icon={PersonOutline} titulo="Pessoas">
                    <Linha label={ehAlocacao ? 'Alocado por' : 'Militar'}>
                        {mov.user_name ? (
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                                <span>{mov.user_name}{mov.user_rg ? ` · RG ${mov.user_rg}` : ''}</span>
                                <BotaoWhatsApp telefone={mov.telefone_responsavel} />
                            </Box>
                        ) : null}
                    </Linha>
                    <Linha label="Telefone" valor={mov.telefone_responsavel} />
                    <Linha label="Registrado por" valor={mov.sender_name} />
                    <Linha label="Recebido por" valor={mov.devolvido_por_nome} />
                    <Linha label="Transferida p/" valor={mov.transferido_para_nome} />
                </Bloco>
                <Divider />

                <Bloco icon={EventOutlined} titulo="Datas">
                    <Linha label="Registrada em" valor={mov.date ? fmtDataHora(mov.date) : null} />
                    <Linha label="Assinada em" valor={mov.signed_date ? fmtDataHora(mov.signed_date) : null} />
                    <Linha label={mov.status === 'devolvidaDeReparo' ? 'Retornou em' : mov.status === 'transferido' ? 'Transferida em' : 'Devolvida em'} valor={devolvida ? fmtDataHora(devolvida) : null} />
                    {duracao !== null && (mov.type === 'cautela' || mov.type === 'reparo') && (
                        <Linha label={devolvida ? 'Ficou fora' : 'Em aberto há'} valor={`${duracao} ${duracao === 1 ? 'dia' : 'dias'}`} />
                    )}
                </Bloco>

                {(mov.viatura_description || mov.viatura_prefixo) && (
                    <>
                        <Divider />
                        <Bloco icon={LocalShippingOutlined} titulo="Viatura">
                            <Linha label="Viatura" valor={mov.viatura_description || mov.viatura_prefixo} />
                        </Bloco>
                    </>
                )}

                {(mov.repairLocation || mov.seiNumber || mov.motivoReparo) && (
                    <>
                        <Divider />
                        <Bloco icon={BuildOutlined} titulo="Reparo">
                            <Linha label="Local" valor={mov.repairLocation} />
                            <Linha label="Nº SEI" valor={mov.seiNumber} />
                            <Linha label="Motivo" valor={mov.motivoReparo} />
                            <Linha label="Anexos" valor={mov.anexos?.length ? `${mov.anexos.length} arquivo(s)` : null} />
                        </Bloco>
                    </>
                )}

                {(mov.original_type || mov.transferred_by_name) && (
                    <>
                        <Divider />
                        <Bloco icon={SwapHorizOutlined} titulo="Mudança de tipo">
                            <Linha label="Tipo original" valor={mov.original_type ? infoTipo(mov.original_type).label : null} />
                            <Linha label="Alterado por" valor={mov.transferred_by_name} />
                            <Linha label="Em" valor={mov.transferred_at ? fmtDataHora(mov.transferred_at) : null} />
                            <Linha label="Observação" valor={mov.observacoes_transferencia} />
                        </Bloco>
                    </>
                )}

                {isCautelaAberta(mov) && (
                    <>
                        <Divider />
                        <Bloco icon={HistoryOutlined} titulo="Observação do atraso">
                            <JustificativaCelula mov={mov} agora={agora} onJustificar={onJustificar} podeEditar={Boolean(onJustificar)} />
                            {justificativas.length > 1 && (
                                <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                                    <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>Anteriores</Typography>
                                    {justificativas.slice(1).map((j, i) => (
                                        <Box key={i} sx={{ pl: 1.25, borderLeft: `2px solid ${alpha(theme.palette.text.primary, 0.15)}` }}>
                                            <Typography variant="body2" sx={{ fontSize: '0.8rem', whiteSpace: 'pre-wrap' }}>{j.texto}</Typography>
                                            <Typography variant="caption" color="text.secondary">{j.autor_nome} · {fmtDataHora(j.em)}</Typography>
                                        </Box>
                                    ))}
                                </Box>
                            )}
                        </Bloco>
                    </>
                )}

                {!isCautelaAberta(mov) && justificativas.length > 0 && (
                    <>
                        <Divider />
                        <Bloco icon={HistoryOutlined} titulo="Justificativas de atraso">
                            {justificativas.map((j, i) => (
                                <Box key={i} sx={{ pl: 1.25, mb: 1, borderLeft: `2px solid ${alpha(theme.palette.warning.main, 0.6)}` }}>
                                    <Typography variant="body2" sx={{ fontSize: '0.8rem', whiteSpace: 'pre-wrap' }}>{j.texto}</Typography>
                                    <Typography variant="caption" color="text.secondary">{j.autor_nome} · {fmtDataHora(j.em)}</Typography>
                                </Box>
                            ))}
                        </Bloco>
                    </>
                )}

                {!ehAlocacao && (
                    <>
                        <Divider />
                        <Bloco icon={NotesOutlined} titulo="Observações">
                            {editando ? (
                                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                    <TextField value={obs} onChange={(e) => setObs(e.target.value)} multiline minRows={2} maxRows={8} fullWidth autoFocus disabled={salvando} placeholder="Digite a observação..." size="small" />
                                    <Box sx={{ display: 'flex', gap: 1, justifyContent: 'flex-end' }}>
                                        <Button size="small" onClick={() => { setEditando(false); setObs(mov.observacoes || ''); }} disabled={salvando} sx={{ textTransform: 'none' }}>Cancelar</Button>
                                        <Button size="small" variant="contained" onClick={salvarObs} disabled={salvando} sx={{ textTransform: 'none', fontWeight: 700 }}>{salvando ? 'Salvando...' : 'Salvar'}</Button>
                                    </Box>
                                </Box>
                            ) : (
                                <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                                    <Typography variant="body2" sx={{ flex: 1, whiteSpace: 'pre-wrap', color: mov.observacoes || mov.obs || mov.motivo ? 'text.primary' : 'text.disabled', fontStyle: mov.observacoes || mov.obs || mov.motivo ? 'normal' : 'italic' }}>
                                        {mov.observacoes || mov.obs || mov.motivo || 'Sem observação'}
                                    </Typography>
                                    {podeEditarObs && (
                                        <Tooltip title="Editar observação">
                                            <IconButton size="small" onClick={() => setEditando(true)} aria-label="Editar observação"><EditOutlined fontSize="small" /></IconButton>
                                        </Tooltip>
                                    )}
                                </Box>
                            )}
                        </Bloco>
                    </>
                )}

                <Divider />
                <Bloco icon={BadgeOutlined} titulo="Identificação">
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <Chip size="small" label={mov.id} variant="outlined" sx={{ fontFamily: 'monospace', maxWidth: 300 }} />
                        <Tooltip title={copiado ? 'Copiado!' : 'Copiar ID'}>
                            <IconButton size="small" onClick={copiarId} aria-label="Copiar ID"><ContentCopy sx={{ fontSize: 16 }} /></IconButton>
                        </Tooltip>
                    </Box>
                </Bloco>
            </Box>

            {acoes && (
                <Box sx={{ px: 2.5, py: 1.5, borderTop: `1px solid ${alpha(theme.palette.divider, 1)}`, display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end', pb: isMobile ? 'calc(12px + env(safe-area-inset-bottom))' : 1.5 }}>
                    {acoes}
                </Box>
            )}
        </Drawer>
    );
}
