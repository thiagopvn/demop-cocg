import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Autocomplete, TextField, Box, Typography, InputAdornment } from '@mui/material';
import { Search, Inventory2Outlined, PersonOutline, LocalShippingOutlined } from '@mui/icons-material';
import { useMaterials } from '../../contexts/MaterialContext';
import { useUsuariosPesquisa, useViaturasPesquisa, nomeViatura } from '../../hooks/useListasPesquisa';
import { normalizar } from '../dashboard/painelUtils';

const POR_GRUPO = 6;
const GRUPOS = {
    material: { label: 'Materiais', icon: Inventory2Outlined },
    militar: { label: 'Militares', icon: PersonOutline },
    viatura: { label: 'Viaturas', icon: LocalShippingOutlined },
};

const bate = (texto, palavras) => palavras.every((p) => texto.includes(p));

/**
 * O campo de busca da pesquisa: acha material, militar ou viatura e abre a ficha.
 * A tecla "/" leva o cursor para ele de qualquer lugar da tela.
 */
export default function BuscaUnificada({ autoFocus = false }) {
    const navigate = useNavigate();
    const { materials } = useMaterials();
    const { itens: usuarios } = useUsuariosPesquisa();
    const { itens: viaturas } = useViaturasPesquisa();
    const [texto, setTexto] = useState('');
    const campo = useRef(null);

    useEffect(() => {
        const aoTeclar = (e) => {
            if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
            const alvo = e.target;
            if (alvo instanceof HTMLElement && (alvo.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName))) return;
            e.preventDefault();
            campo.current?.focus();
        };
        window.addEventListener('keydown', aoTeclar);
        return () => window.removeEventListener('keydown', aoTeclar);
    }, []);

    const opcoes = useMemo(() => {
        const palavras = normalizar(texto).split(/\s+/).filter(Boolean);
        if (palavras.length === 0) return [];
        const out = [];
        let n = 0;
        for (const m of materials) {
            if (n >= POR_GRUPO) break;
            if (bate(normalizar(`${m.description || ''} ${m.categoria || ''}`), palavras)) {
                out.push({ grupo: 'material', id: m.id, titulo: m.description, sub: [m.categoria, `${Number(m.estoque_atual) || 0} no DEMOP`].filter(Boolean).join(' · ') });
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
            getOptionKey={(o) => `${o.grupo}:${o.id}`}
            filterOptions={(x) => x}
            inputValue={texto}
            onInputChange={(_, v, motivo) => { if (motivo !== 'reset') setTexto(v); }}
            onChange={(_, o) => { if (o) { setTexto(''); navigate(`/search/${o.grupo}?id=${o.id}`); } }}
            value={null}
            blurOnSelect
            autoHighlight
            noOptionsText={texto.trim() ? 'Nada encontrado. Confira a grafia ou tente só uma parte do nome.' : 'Digite um nome, um RG ou o prefixo da viatura. Ex.: motosserra, Silva, ABT 12'}
            isOptionEqualToValue={(a, b) => a.grupo === b.grupo && a.id === b.id}
            renderOption={(props, o) => {
                const { key, ...rest } = props;
                const Icon = GRUPOS[o.grupo].icon;
                return (
                    <Box component="li" key={key} {...rest} sx={{ display: 'flex', gap: 1.25, alignItems: 'center' }}>
                        <Icon sx={{ fontSize: 20, color: 'text.secondary', flexShrink: 0 }} />
                        <Box sx={{ minWidth: 0 }}>
                            <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{o.titulo}</Typography>
                            {o.sub && <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>{o.sub}</Typography>}
                        </Box>
                    </Box>
                );
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    inputRef={campo}
                    autoFocus={autoFocus}
                    placeholder="Buscar material, militar (nome ou RG) ou viatura"
                    sx={{ '& .MuiOutlinedInput-root': { bgcolor: 'background.paper', fontSize: '1rem' } }}
                    slotProps={{
                        htmlInput: { ...params.inputProps, 'aria-label': 'Buscar material, militar ou viatura' },
                        input: {
                            ...params.InputProps,
                            startAdornment: <InputAdornment position="start" sx={{ pl: 0.5 }}><Search color="action" /></InputAdornment>,
                        },
                    }}
                />
            )}
        />
    );
}
