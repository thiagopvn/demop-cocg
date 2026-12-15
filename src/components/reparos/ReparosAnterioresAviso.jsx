import { useState } from 'react';
import { Box, Button, Typography } from '@mui/material';
import useReparosDoMaterial from '../../hooks/useReparosDoMaterial';
import { fmtData } from '../../utils/cautelaPrazo';
import { anexosAcumulados } from '../../utils/reparos';
import ReparoDetalheDialog from '../../dialogs/ReparoDetalheDialog';

/**
 * Na hora de mandar um material para o reparo: avisa que ele já esteve lá e que o nº SEI e os
 * documentos dos reparos anteriores continuam guardados (aparecem junto do reparo novo).
 * Não mostra nada quando é a primeira vez.
 */
export default function ReparosAnterioresAviso({ materialId, sx }) {
    const { reparos } = useReparosDoMaterial(materialId || null);
    const [aberto, setAberto] = useState(null);
    if (!materialId || reparos.length === 0) return null;

    const documentos = anexosAcumulados(reparos, null).total;
    const vezes = reparos.length === 1 ? '1 registro de reparo' : `${reparos.length} registros de reparo`;

    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', ...sx }}>
            <Typography variant="body2" color="text.secondary" sx={{ flex: '1 1 260px', minWidth: 0 }}>
                Este material já tem {vezes} (o último de {fmtData(reparos[0].date)})
                {documentos > 0 ? `, com ${documentos} ${documentos === 1 ? 'documento guardado' : 'documentos guardados'}` : ''}.
                {' '}Nada se perde: o nº SEI e os PDFs de cada reparo aparecem junto deste novo.
            </Typography>
            <Button size="small" onClick={() => setAberto(reparos[0])} sx={{ textTransform: 'none', fontWeight: 700, flexShrink: 0 }}>
                Ver reparos anteriores
            </Button>
            <ReparoDetalheDialog open={Boolean(aberto)} mov={aberto} onClose={() => setAberto(null)} />
        </Box>
    );
}
