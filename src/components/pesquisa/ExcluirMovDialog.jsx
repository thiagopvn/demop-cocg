import { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Box, Typography, Alert } from '@mui/material';
import { DeleteForever } from '@mui/icons-material';
import { deleteMovimentacao } from '../../services/movimentacaoService';
import { fmtData } from '../../utils/cautelaPrazo';
import { infoStatus, infoTipo } from './PesquisaUi';

const ENCERRADOS = ['devolvido', 'devolvidaDeReparo', 'transferido'];

/** Confirmação de exclusão de movimentação (só admingeral). Reverte o estoque quando ainda em aberto. */
export default function ExcluirMovDialog({ mov, onClose, onExcluida }) {
    const [excluindo, setExcluindo] = useState(false);
    const [erro, setErro] = useState('');

    const confirmar = async () => {
        if (!mov) return;
        setExcluindo(true);
        setErro('');
        try {
            await deleteMovimentacao(mov);
            onExcluida?.(mov);
            onClose();
        } catch (e) {
            console.error('Excluir movimentação:', e);
            setErro(e?.message || 'Não foi possível excluir.');
        } finally {
            setExcluindo(false);
        }
    };

    const linhas = mov ? [
        ['Material', mov.material_description],
        ['Tipo', infoTipo(mov.type).label],
        ['Militar', mov.user_name],
        ['Local de reparo', mov.repairLocation],
        ['SEI', mov.seiNumber],
        ['Data', fmtData(mov.date)],
        ['Situação', infoStatus(mov).label],
    ].filter(([, v]) => v) : [];

    return (
        <Dialog open={Boolean(mov)} onClose={excluindo ? undefined : onClose} PaperProps={{ sx: { borderRadius: 3 } }} maxWidth="xs" fullWidth>
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 800 }}>
                <DeleteForever color="error" /> Excluir movimentação
            </DialogTitle>
            <DialogContent>
                <Typography variant="body2" sx={{ mb: 1.5 }}>Tem certeza? Esta ação não pode ser desfeita.</Typography>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 1.5, rowGap: 0.5 }}>
                    {linhas.map(([k, v]) => (
                        <Box key={k} sx={{ display: 'contents' }}>
                            <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>{k}</Typography>
                            <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>{v}</Typography>
                        </Box>
                    ))}
                </Box>
                <Alert severity="warning" sx={{ mt: 2, borderRadius: 2 }}>
                    {ENCERRADOS.includes(mov?.status) ? 'Esta movimentação já foi encerrada. O estoque não será alterado.' : 'O estoque do material será revertido automaticamente.'}
                </Alert>
                {erro && <Alert severity="error" sx={{ mt: 1.5, borderRadius: 2 }}>{erro}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2 }}>
                <Button onClick={onClose} disabled={excluindo} sx={{ textTransform: 'none', fontWeight: 700 }}>Cancelar</Button>
                <Button onClick={confirmar} disabled={excluindo} variant="contained" color="error" startIcon={<DeleteForever />} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                    {excluindo ? 'Excluindo...' : 'Excluir'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
