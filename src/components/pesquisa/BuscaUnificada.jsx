import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Autocomplete, TextField, Box, Typography, InputAdornment, alpha, useTheme } from '@mui/material';
import { Search, Inventory2Outlined, PersonOutline, LocalShippingOutlined } from '@mui/icons-material';
import { useMaterials } from '../../contexts/MaterialContext';
import { useUsuariosPesquisa, useViaturasPesquisa, nomeViatura } from '../../hooks/useListasPesquisa';
import { normalizar } from '../dashboard/painelUtils';

const POR_GRUPO = 6;
const GRUPOS = {
    material: { label: 'Materiais', icon: Inventory2Outlined, cor: 'primary' },
    militar: { label: 'Militares', icon: PersonOutline, cor: 'success' },
    viatura: { label: 'Viaturas', icon: LocalShippingOutlined, cor: 'info' },
};

const bate = (texto, palavras) => palavras.every((p) => texto.includes(p));

/**
 * Um campo só para achar material, militar ou viatura. Ao escolher, abre a tela certa.
 */
export default function BuscaUnificada({ autoFocus = false }) {
    const theme = useTheme();
    const navigate = useNavigate();
    const { materials } = useMaterials();
    const { itens: usuarios } = useUsuariosPesquisa();
    const { itens: viaturas } = useViaturasPesquisa();
    const [texto, setTexto] = useState('');

    const opcoes = useMemo(() => {
        const palavras = normalizar(texto).split(/\s+/).filter(Boolean);
        if (palavras.length === 0) return [];
        const out = [];
        let n = 0;
        for (const m of materials) {
            if (n >= POR_GRUPO) break;
            if (bate(normalizar(`${m.description || ''} ${m.categoria || ''}`), palavras)) {
                out.push({ grupo: 'material', id: m.id, titulo: m.description, sub: [m.categoria, `${Number(m.estoque_atual) || 0} disponível(is)`].filter(Boolean).join(' · ') });
                n++;
            }
        }
        n = 0;
        for (const u of usuarios) {
            if (n >= POR_GRUPO) break;
            if (bate(normalizar(`${u.full_name || ''} ${u.username || ''} ${u.rg || ''} ${u.OBM || ''} ${u.posto || ''}`), palavras)) {
                out.push({ grupo: 'militar', id: u.id, titulo: u.full_name || u.username, sub: [u.posto, u.rg && `RG ${u.rg}`, u.OBM].filter(Boolean).join(' · ') });
                n++;
            }
        }
        n = 0;
        for (const v of viaturas) {
            if (n >= POR_GRUPO) break;
            if (bate(normalizar(`${v.prefixo || ''} ${v.description || ''} ${v.placa || ''}`), palavras)) {
                out.push({ grupo: 'viatura', id: v.id, titulo: nomeViatura(v), sub: v.placa || '' });
                n++;
            }
        }
        return out;
    }, [texto, materials, usuarios, viaturas]);

    return (
        <Autocomplete
            options={opcoes}
            groupBy={(o) => GRUPOS[o.grupo].label}
            getOptionLabel={(o) => o.titulo || ''}
            filterOptions={(x) => x}
            inputValue={texto}
            onInputChange={(_, v, motivo) => { if (motivo !== 'reset') setTexto(v); }}
            onChange={(_, o) => { if (o) navigate(`/search/${o.grupo}?id=${o.id}`); }}
            value={null}
            blurOnSelect
            noOptionsText={texto.trim() ? 'Nada encontrado. Confira a grafia ou tente parte do nome.' : 'Digite para buscar'}
            isOptionEqualToValue={(a, b) => a.grupo === b.grupo && a.id === b.id}
            renderOption={(props, o) => {
                const { key, ...rest } = props;
                const g = GRUPOS[o.grupo];
                const Icon = g.icon;
                const c = theme.palette[g.cor].main;
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1.25, alignItems: 'center', py: '8px !important' }}>
                        <Box sx={{ width: 32, height: 32, borderRadius: 1.5, display: 'flex', alignItems: 'center', justifyContent: 'center', bgcolor: alpha(c, 0.12), color: c, flexShrink: 0 }}>
                            <Icon sx={{ fontSize: 18 }} />
                        </Box>
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 700 }} noWrap>{o.titulo}</Typography>
                            {o.sub && <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{o.sub}</Typography>}
                        </Box>
                    </Box>
                );
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    autoFocus={autoFocus}
                    placeholder="Digite um material, militar (nome ou RG) ou viatura..."
                    sx={{ '& .MuiOutlinedInput-root': { borderRadius: 3, bgcolor: 'background.paper', py: '6px !important', fontSize: '1rem', boxShadow: `0 4px 18px ${alpha(theme.palette.primary.main, 0.08)}` } }}
                    InputProps={{
                        ...params.InputProps,
                        startAdornment: <InputAdornment position="start" sx={{ pl: 0.75 }}><Search color="primary" /></InputAdornment>,
                    }}
                />
            )}
        />
    );
}
