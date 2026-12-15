import { useState, useEffect, useContext, useRef } from 'react';
import {
    Dialog,
    DialogTitle,
    DialogContent,
    DialogActions,
    Button,
    Tooltip,
    TextField,
    Select,
    MenuItem,
    FormControl,
    InputLabel,
    FormHelperText,
    CircularProgress,
    IconButton,
    Alert,
    Box,
    Typography,
    Chip,
    LinearProgress,
    alpha,
    Collapse,
    Autocomplete,
    createFilterOptions
} from '@mui/material';
import useMediaQuery from '@mui/material/useMediaQuery';
import { criarCategoria, nomeCategoria, normalizarNomeCategoria } from '../services/categoriaService';
import { controlaCarga, getQtdVazios, sugereControleCarga } from '../utils/carga';
import CargaBadge from '../components/CargaBadge';

const filtrarCategorias = createFilterOptions();
import { useTheme } from '@mui/material/styles';
import CloseIcon from '@mui/icons-material/Close';
import CameraAltIcon from '@mui/icons-material/CameraAlt';
import CollectionsIcon from '@mui/icons-material/Collections';
import ContentPasteIcon from '@mui/icons-material/ContentPaste';
import DeleteIcon from '@mui/icons-material/Delete';
import ImageIcon from '@mui/icons-material/Image';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import BuildIcon from '@mui/icons-material/Build';
import { addDoc, updateDoc, doc, serverTimestamp, collection, query, where, getDocs } from 'firebase/firestore';
import { ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'firebase/storage';
import db, { storage } from '../firebase/db';
import { CategoriaContext } from '../contexts/CategoriaContext';
import { logAudit } from '../firebase/auditLog';
import { findSimilarMaterials } from '../utils/materialSimilarity';
import { incrementTaskProgress } from '../firebase/taskProgress';
import { levarConferenciaParaViaturas } from '../services/conferenciaService';
import { findBestTemplate } from '../utils/maintenanceTemplateMatcher';
import { MAINTENANCE_TYPE_LABELS } from '../data/maintenanceTemplates';
import { applySelectedMaintenances } from '../utils/seedMaintenances';
import MaintenanceSuggestionDialog from './MaintenanceSuggestionDialog';
import {
    getQtdInoperante,
    getTotalUnidades,
    montarPatchInoperancia,
    derivarStatus,
    getMaintenanceStatusLabel,
    getMaintenanceStatusColor,
} from '../utils/materialStatus';
import { aoAlterarInoperancia } from '../services/inoperanciaService';

const MAX_IMAGE_SIZE = 20 * 1024 * 1024; // 20MB (antes da compressão)
const MAX_DIMENSION = 1200; // px
const COMPRESSION_QUALITY = 0.8;
const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/**
 * Comprime e redimensiona imagem via Canvas.
 * Retorna um File pronto para upload (JPEG, tipicamente 100-400KB).
 */
const compressImage = (file) => {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);

        img.onload = () => {
            URL.revokeObjectURL(url);

            let { width, height } = img;

            // Redimensionar se maior que MAX_DIMENSION
            if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
                if (width > height) {
                    height = Math.round((height * MAX_DIMENSION) / width);
                    width = MAX_DIMENSION;
                } else {
                    width = Math.round((width * MAX_DIMENSION) / height);
                    height = MAX_DIMENSION;
                }
            }

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;

            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);

            canvas.toBlob(
                (blob) => {
                    if (!blob) {
                        reject(new Error('Falha ao comprimir imagem'));
                        return;
                    }
                    const compressed = new File([blob], file.name.replace(/\.[^.]+$/, '.jpg'), {
                        type: 'image/jpeg',
                        lastModified: Date.now(),
                    });
                    resolve(compressed);
                },
                'image/jpeg',
                COMPRESSION_QUALITY
            );
        };

        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Erro ao carregar imagem'));
        };

        img.src = url;
    });
};

const MaterialDialog = ({ open, onClose, material, loggedUserName, loggedUserId, materials = [] }) => {
    const theme = useTheme();
    const fullScreenDialog = useMediaQuery(theme.breakpoints.down('sm'));
    const { categorias } = useContext(CategoriaContext);
    const [description, setDescription] = useState('');
    const [categoriaId, setCategoriaId] = useState('');
    const [criandoCategoria, setCriandoCategoria] = useState(false);
    const [estoqueTotal, setEstoqueTotal] = useState(1);
    const [estoqueAtual, setEstoqueAtual] = useState(1);
    const [qtdInoperante, setQtdInoperante] = useState(0);
    // Controle de carga (cheio/vazio) — extintores e cilindros; separado da inoperância
    const [controlaCargaMat, setControlaCargaMat] = useState(false);
    const [qtdVazios, setQtdVazios] = useState(0);
    const [loading, setLoading] = useState(false);
    const [similarMaterials, setSimilarMaterials] = useState([]);
    const [errors, setErrors] = useState({});

    // Image states
    const [imageFile, setImageFile] = useState(null);
    const [imagePreview, setImagePreview] = useState(null);
    const [existingImageUrl, setExistingImageUrl] = useState(null);
    const [removeImage, setRemoveImage] = useState(false);
    const [uploadProgress, setUploadProgress] = useState(0);
    const fileInputRef = useRef(null);
    const cameraInputRef = useRef(null);

    // Maintenance suggestion states
    const [suggestionDialogOpen, setSuggestionDialogOpen] = useState(false);
    const [matchedTemplate, setMatchedTemplate] = useState(null);
    const [pendingMaterial, setPendingMaterial] = useState(null);
    const [suggestionLoading, setSuggestionLoading] = useState(false);
    const [liveTemplateMatch, setLiveTemplateMatch] = useState(null);

    const isEditing = material != null;

    // Unidades embarcadas em viatura fazem parte do total, mas nao do "disponivel".
    // O total nunca pode ficar abaixo de disponivel + em viatura: se o usuario digitar
    // menos, salvamos o piso (e avisamos no campo) em vez de gravar um cadastro incoerente.
    const emViatura = isEditing ? Math.max(0, Number(material?.estoque_viatura) || 0) : 0;
    const pisoTotal = Math.max(0, Number(estoqueAtual) || 0) + emViatura;
    const totalDigitado = Number(estoqueTotal) || 0;
    const totalPreview = Math.max(totalDigitado, pisoTotal);
    const totalSeraAjustado = estoqueTotal !== '' && pisoTotal > totalDigitado;
    const qtdOperantePreview = Math.max(0, totalPreview - (Number(qtdInoperante) || 0));
    const statusPreview = derivarStatus(qtdInoperante, totalPreview, material?.maintenance_status);

    useEffect(() => {
        if (open) {
            setErrors({});
            setImageFile(null);
            setImagePreview(null);
            setRemoveImage(false);
            setUploadProgress(0);
            if (isEditing && material) {
                setDescription(material.description || '');
                setCategoriaId(material.categoria_id || '');
                setControlaCargaMat(controlaCarga(material));
                setQtdVazios(getQtdVazios(material));
                setEstoqueTotal(getTotalUnidades(material) || (material.estoque_total ?? 1));
                setEstoqueAtual(material.estoque_atual ?? 0);
                setQtdInoperante(getQtdInoperante(material));
                setExistingImageUrl(material.image_url || null);
            } else {
                setDescription('');
                setCategoriaId('');
                setControlaCargaMat(false);
                setQtdVazios(0);
                setEstoqueTotal(1);
                setEstoqueAtual(1);
                setQtdInoperante(0);
                setExistingImageUrl(null);
            }
        }
    }, [material, open, isEditing]);

    useEffect(() => {
        if (!open || isEditing || !description || description.length < 3) {
            setSimilarMaterials([]);
            return;
        }

        const timer = setTimeout(() => {
            const similar = findSimilarMaterials(
                description,
                materials,
                material?.id,
                0.5
            );
            setSimilarMaterials(similar);
        }, 300);

        return () => clearTimeout(timer);
    }, [description, materials, material, open, isEditing]);

    // Detecção em tempo real de template de manutenção
    useEffect(() => {
        if (!open || isEditing || !description || description.length < 3) {
            setLiveTemplateMatch(null);
            return;
        }
        const timer = setTimeout(() => {
            const template = findBestTemplate(description);
            setLiveTemplateMatch(template || null);
        }, 400);
        return () => clearTimeout(timer);
    }, [description, open, isEditing]);

    const handleImageSelect = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await processarImagem(file);
    };

    const processarImagem = async (file) => {
        if (!file) return;

        // Validação robusta: alguns navegadores mobile não definem file.type para fotos da câmera
        const isImage = (file.type && file.type.startsWith('image/')) ||
            /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i.test(file.name);
        if (!isImage) {
            setErrors(prev => ({ ...prev, image: 'Selecione um arquivo de imagem.' }));
            return;
        }
        if (file.size > MAX_IMAGE_SIZE) {
            setErrors(prev => ({ ...prev, image: 'Imagem muito grande. Máximo: 20MB.' }));
            return;
        }

        setErrors(prev => { const { image: _image, ...rest } = prev; return rest; });

        try {
            let processedFile;
            try {
                processedFile = await compressImage(file);
            } catch {
                // Fallback: se a compressão falhar (ex: HEIC em navegadores que não suportam),
                // usa o arquivo original
                processedFile = file;
            }
            setImageFile(processedFile);
            setRemoveImage(false);

            const reader = new FileReader();
            reader.onload = (ev) => setImagePreview(ev.target.result);
            reader.onerror = () => {
                // Fallback: cria preview via URL.createObjectURL
                setImagePreview(URL.createObjectURL(processedFile));
            };
            reader.readAsDataURL(processedFile);
        } catch {
            setErrors(prev => ({ ...prev, image: 'Erro ao processar imagem. Tente outra.' }));
        }
    };

    // Ctrl+V com uma captura (Win+Shift+S) enquanto o dialogo esta aberto
    useEffect(() => {
        if (!open) return undefined;
        const onPaste = (e) => {
            const item = Array.from(e.clipboardData?.items || []).find(i => i.kind === 'file' && i.type.startsWith('image/'));
            if (!item) return;
            const file = item.getAsFile();
            if (!file) return;
            e.preventDefault();
            processarImagem(new File([file], `colada_${Date.now()}.png`, { type: file.type || 'image/png' }));
        };
        window.addEventListener('paste', onPaste);
        return () => window.removeEventListener('paste', onPaste);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const handlePasteClick = async () => {
        try {
            if (!navigator.clipboard?.read) throw new Error('unsupported');
            const itens = await navigator.clipboard.read();
            for (const item of itens) {
                const tipo = item.types.find(t => t.startsWith('image/'));
                if (tipo) {
                    const blob = await item.getType(tipo);
                    await processarImagem(new File([blob], `colada_${Date.now()}.png`, { type: tipo }));
                    return;
                }
            }
            setErrors(prev => ({ ...prev, image: 'Não há imagem na área de transferência. Capture com Win+Shift+S e tente de novo.' }));
        } catch {
            setErrors(prev => ({ ...prev, image: 'Não foi possível ler a área de transferência. Com a imagem copiada, pressione Ctrl+V.' }));
        }
    };

    const handleCameraClick = () => {
        if (cameraInputRef.current) {
            cameraInputRef.current.value = '';
            cameraInputRef.current.click();
        }
    };

    const handleGalleryClick = () => {
        if (fileInputRef.current) {
            fileInputRef.current.value = '';
            fileInputRef.current.click();
        }
    };

    const handleRemoveImage = () => {
        setImageFile(null);
        setImagePreview(null);
        if (existingImageUrl) {
            setRemoveImage(true);
        }
        if (fileInputRef.current) fileInputRef.current.value = '';
        if (cameraInputRef.current) cameraInputRef.current.value = '';
    };

    const uploadImage = async (materialId) => {
        if (!imageFile) return null;

        const timestamp = Date.now();
        const storagePath = `materials/${materialId}/${timestamp}.jpg`;
        const storageRef = ref(storage, storagePath);

        return new Promise((resolve, reject) => {
            const uploadTask = uploadBytesResumable(storageRef, imageFile, {
                contentType: imageFile.type,
            });

            uploadTask.on(
                'state_changed',
                (snapshot) => {
                    const progress = Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100);
                    setUploadProgress(progress);
                },
                (error) => reject(error),
                async () => {
                    try {
                        const downloadURL = await getDownloadURL(uploadTask.snapshot.ref);
                        resolve({ downloadURL, storagePath });
                    } catch (error) {
                        reject(error);
                    }
                }
            );
        });
    };

    const deleteOldImage = async (path) => {
        if (!path) return;
        try {
            const storageRef = ref(storage, path);
            await deleteObject(storageRef);
        } catch {
            // Ignore if file doesn't exist
        }
    };

    const handleSubmit = async () => {
        const newErrors = {};
        if (!description) {
            newErrors.description = 'Descrição é obrigatória';
        }
        if (!categoriaId) {
            newErrors.categoriaId = 'Categoria é obrigatória';
        }
        if (estoqueTotal === '' || Number(estoqueTotal) < 0) {
            newErrors.estoqueTotal = 'Estoque deve ser >= 0';
        }
        if (Object.keys(newErrors).length > 0) {
            setErrors(newErrors);
            return;
        }
        setErrors({});
        setLoading(true);

        const selectedCategoria = categorias.find(c => c.id === categoriaId);
        const data = {
            description,
            description_lower: description.toLowerCase(),
            categoria: selectedCategoria?.description || selectedCategoria?.name || '',
            categoria_id: categoriaId,
            estoque_total: totalPreview,
            estoque_atual: Number(estoqueAtual),
            ultima_movimentacao: serverTimestamp(),
            conferido_por: loggedUserName || null,
            conferido_por_id: loggedUserId || null,
            ultima_conferencia: serverTimestamp(),
        };

        try {
            let savedDocId = null;

            if (isEditing && material?.id) {
                savedDocId = material.id;

                // qtd_inoperante + maintenance_status derivado (limpa SEI/motivo ao zerar)
                Object.assign(data, montarPatchInoperancia(
                    { estoque_total: totalPreview },
                    qtdInoperante,
                    material?.maintenance_status,
                ));
                // Carga (cheio/vazio): vazios nunca acima do disponível
                data.controla_carga = controlaCargaMat;
                data.qtd_vazios = controlaCargaMat ? Math.max(0, Math.min(Number(qtdVazios) || 0, Number(estoqueAtual) || 0)) : 0;

                // Handle image removal (without upload)
                if (removeImage && !imageFile) {
                    if (material.image_storagePath) {
                        await deleteOldImage(material.image_storagePath);
                    }
                    data.image_url = null;
                    data.image_storagePath = null;
                }

                // Registro do que mudou (para o historico do material)
                const camposComparados = [
                    ['description', material.description, data.description],
                    ['categoria', material.categoria, data.categoria],
                    ['estoque_total', material.estoque_total, data.estoque_total],
                    ['estoque_atual', material.estoque_atual, data.estoque_atual],
                    ['qtd_inoperante', getQtdInoperante(material), data.qtd_inoperante],
                    ['maintenance_status', material.maintenance_status || 'operante', data.maintenance_status],
                ];
                if (removeImage && !imageFile) camposComparados.push(['image', 'com foto', 'sem foto']);
                if (imageFile) camposComparados.push(['image', material.image_url ? 'foto anterior' : 'sem foto', 'nova foto']);
                const alteracoes = camposComparados
                    .filter(([, de, para]) => String(de ?? '') !== String(para ?? ''))
                    .map(([campo, de, para]) => ({ campo, de: de ?? null, para: para ?? null }));

                const materialDoc = doc(db, 'materials', material.id);
                await updateDoc(materialDoc, data);

                // Inoperancia mudou: leva/tira do local de inoperantes e pausa/retoma recorrencias
                const qtdInopAntes = getQtdInoperante(material);
                if (data.qtd_inoperante !== qtdInopAntes) {
                    aoAlterarInoperancia({
                        materialId: material.id,
                        materialData: { ...material, estoque_total: data.estoque_total, qtd_inoperante: data.qtd_inoperante, maintenance_status: data.maintenance_status },
                        qtdAntes: qtdInopAntes,
                        qtdDepois: data.qtd_inoperante,
                        userId: loggedUserId,
                        userName: loggedUserName,
                        sincronizarMovimentacoes: true,
                        origem: 'edicao',
                        motivo: 'Inoperância registrada na edição do material',
                    }).catch(() => {});
                }

                // Sincronizar nome do material nas manutenções
                if (description !== material.description) {
                    try {
                        const manutencoesQuery = query(
                            collection(db, 'manutencoes'),
                            where('materialId', '==', material.id)
                        );
                        const manutencoesSnap = await getDocs(manutencoesQuery);
                        const updatePromises = manutencoesSnap.docs.map(d =>
                            updateDoc(doc(db, 'manutencoes', d.id), {
                                materialDescription: description,
                                materialCategory: data.categoria,
                            })
                        );
                        await Promise.all(updatePromises);
                    } catch (syncError) {
                        console.error('Erro ao sincronizar nome nas manutenções:', syncError);
                    }
                }

                logAudit({
                    action: 'material_update',
                    userId: loggedUserId,
                    userName: loggedUserName,
                    targetCollection: 'materials',
                    targetId: material.id,
                    targetName: description,
                    details: {
                        categoria: data.categoria,
                        estoque_total: data.estoque_total,
                        estoque_atual: data.estoque_atual,
                        alteracoes,
                        conferencia: alteracoes.length === 0 ? 'salvo sem alterações (conferência)' : undefined,
                    },
                });
                incrementTaskProgress(loggedUserId, loggedUserName);
                // Salvar o material conta como conferência: vale também nas viaturas em que ele está
                levarConferenciaParaViaturas(material.id, { userId: loggedUserId, userName: loggedUserName })
                    .catch((e) => console.error('Conferência nas viaturas:', e));
            } else {
                const materialsCollection = collection(db, 'materials');
                const newDoc = await addDoc(materialsCollection, {
                    ...data,
                    created_by: loggedUserId || null,
                    created_by_nome: loggedUserName || null,
                    // paraCriacao: addDoc nao aceita sentinelas deleteField()
                    ...montarPatchInoperancia(
                        { estoque_total: totalPreview },
                        qtdInoperante,
                        material?.maintenance_status,
                        { paraCriacao: true },
                    ),
                    controla_carga: controlaCargaMat,
                    qtd_vazios: controlaCargaMat ? Math.max(0, Math.min(Number(qtdVazios) || 0, Number(estoqueAtual) || 0)) : 0,
                    created_at: serverTimestamp(),
                    image_url: null,
                    image_storagePath: null,
                });
                savedDocId = newDoc.id;

                logAudit({
                    action: 'material_create',
                    userId: loggedUserId,
                    userName: loggedUserName,
                    targetCollection: 'materials',
                    targetId: newDoc.id,
                    targetName: description,
                    details: { categoria: data.categoria, estoque_total: data.estoque_total, estoque_atual: data.estoque_atual },
                });
                incrementTaskProgress(loggedUserId, loggedUserName);
            }

            // Upload image separately (non-blocking for material save)
            if (imageFile && savedDocId) {
                try {
                    // Delete old image if replacing
                    if (isEditing && material?.image_storagePath) {
                        await deleteOldImage(material.image_storagePath);
                    }
                    const result = await uploadImage(savedDocId);
                    if (result) {
                        await updateDoc(doc(db, 'materials', savedDocId), {
                            image_url: result.downloadURL,
                            image_storagePath: result.storagePath,
                        });
                    }
                } catch (imgError) {
                    console.error("Erro ao fazer upload da imagem:", imgError);
                    const errorMsg = imgError?.code === 'storage/unauthorized'
                        ? 'Sem permissão para enviar fotos. Verifique as regras do Firebase Storage.'
                        : imgError?.code === 'storage/canceled'
                            ? 'Upload cancelado.'
                            : `Erro ao enviar foto: ${imgError?.message || imgError}. O material foi salvo sem foto.`;
                    setErrors(prev => ({ ...prev, general: errorMsg }));
                    setLoading(false);
                    return;
                }
            }

            // Após criar (não editar), verificar se existe template de manutenção
            if (!isEditing && savedDocId) {
                const template = findBestTemplate(description);
                if (template) {
                    const selectedCategoria = categorias.find(c => c.id === categoriaId);
                    setPendingMaterial({
                        id: savedDocId,
                        description,
                        categoria: selectedCategoria?.description || selectedCategoria?.name || '',
                    });
                    setMatchedTemplate(template);
                    setSuggestionDialogOpen(true);
                    setLoading(false);
                    return; // Não fecha o dialog principal ainda
                }
            }

            onClose();
        } catch (error) {
            console.error("Erro ao salvar material:", error);
            setErrors(prev => ({ ...prev, general: `Falha ao salvar o material: ${error.message || error}` }));
        } finally {
            setLoading(false);
        }
    };

    const handleSuggestionConfirm = async (selectedIndices) => {
        if (!pendingMaterial || !matchedTemplate) return;
        setSuggestionLoading(true);
        try {
            await applySelectedMaintenances(pendingMaterial, matchedTemplate, selectedIndices);
        } catch (error) {
            console.error('Erro ao aplicar manutenções:', error);
        } finally {
            setSuggestionLoading(false);
            setSuggestionDialogOpen(false);
            setMatchedTemplate(null);
            setPendingMaterial(null);
            onClose();
        }
    };

    const handleSuggestionClose = () => {
        setSuggestionDialogOpen(false);
        setMatchedTemplate(null);
        setPendingMaterial(null);
        onClose();
    };

    const currentImage = imagePreview || (!removeImage ? existingImageUrl : null);

    return (
    <>
        <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" fullScreen={fullScreenDialog}>
            <DialogTitle>
                {isEditing ? 'Editar Material' : 'Adicionar Novo Material'}
                <IconButton
                    aria-label="close"
                    onClick={onClose}
                    sx={{
                        position: 'absolute',
                        right: 8,
                        top: 8,
                        color: (theme) => theme.palette.grey[500],
                    }}
                >
                    <CloseIcon />
                </IconButton>
            </DialogTitle>
            <DialogContent sx={{ p: { xs: 2, sm: 3 } }}>
                {errors.general && (
                    <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErrors(prev => { const { general: _general, ...rest } = prev; return rest; })}>
                        {errors.general}
                    </Alert>
                )}

                {/* Image Upload Section */}
                <Box sx={{ mb: 2, mt: 1 }}>
                    <Typography variant="subtitle2" sx={{ mb: 1, color: 'text.secondary', fontSize: '0.85rem' }}>
                        Foto do Material
                    </Typography>
                    <Box
                        sx={{
                            display: 'flex',
                            alignItems: { xs: 'stretch', sm: 'center' },
                            flexDirection: { xs: 'column', sm: 'row' },
                            gap: 2,
                        }}
                    >
                        {/* Preview / Placeholder */}
                        <Box
                            sx={{
                                width: { xs: '100%', sm: 100 },
                                height: 100,
                                borderRadius: 2,
                                border: '2px dashed',
                                borderColor: errors.image ? 'error.main' : 'divider',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                bgcolor: 'grey.50',
                                flexShrink: 0,
                                cursor: 'pointer',
                                transition: 'all 0.2s ease',
                                '&:hover': {
                                    borderColor: 'primary.main',
                                    bgcolor: 'action.hover',
                                },
                            }}
                            onClick={handleGalleryClick}
                        >
                            {currentImage ? (
                                <Box
                                    component="img"
                                    src={currentImage}
                                    alt="Preview"
                                    sx={{
                                        width: '100%',
                                        height: '100%',
                                        objectFit: 'cover',
                                    }}
                                />
                            ) : (
                                <Box sx={{ textAlign: 'center', p: 1 }}>
                                    <ImageIcon sx={{ fontSize: 32, color: 'text.disabled' }} />
                                    <Typography variant="caption" display="block" color="text.disabled" sx={{ fontSize: '0.65rem', lineHeight: 1.2 }}>
                                        Sem foto
                                    </Typography>
                                </Box>
                            )}
                        </Box>

                        {/* Buttons */}
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={<CameraAltIcon />}
                                onClick={handleCameraClick}
                                sx={{ textTransform: 'none', fontSize: '0.8rem' }}
                            >
                                Tirar Foto
                            </Button>
                            <Button
                                variant="outlined"
                                size="small"
                                startIcon={<CollectionsIcon />}
                                onClick={handleGalleryClick}
                                sx={{ textTransform: 'none', fontSize: '0.8rem' }}
                            >
                                Galeria
                            </Button>
                            <Tooltip title="Capture com Win+Shift+S e clique aqui (ou pressione Ctrl+V)">
                                <Button
                                    variant="outlined"
                                    size="small"
                                    startIcon={<ContentPasteIcon />}
                                    onClick={handlePasteClick}
                                    sx={{ textTransform: 'none', fontSize: '0.8rem' }}
                                >
                                    Colar
                                </Button>
                            </Tooltip>
                            {currentImage && (
                                <Button
                                    variant="outlined"
                                    size="small"
                                    color="error"
                                    startIcon={<DeleteIcon />}
                                    onClick={handleRemoveImage}
                                    sx={{ textTransform: 'none', fontSize: '0.8rem' }}
                                >
                                    Remover
                                </Button>
                            )}
                            <Typography variant="caption" color="text.disabled" sx={{ fontSize: '0.7rem' }}>
                                Comprimida automaticamente. Ctrl+V cola uma captura.
                            </Typography>
                        </Box>
                    </Box>
                    {errors.image && (
                        <Typography variant="caption" color="error" sx={{ mt: 0.5, display: 'block' }}>
                            {errors.image}
                        </Typography>
                    )}
                    {uploadProgress > 0 && uploadProgress < 100 && (
                        <LinearProgress
                            variant="determinate"
                            value={uploadProgress}
                            sx={{ mt: 1, borderRadius: 1 }}
                        />
                    )}
                    {/* Input para galeria/arquivos */}
                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleImageSelect}
                    />
                    {/* Input para câmera (abre direto) */}
                    <input
                        ref={cameraInputRef}
                        type="file"
                        accept="image/*"
                        capture="environment"
                        style={{ display: 'none' }}
                        onChange={handleImageSelect}
                    />
                </Box>

                <TextField
                    autoFocus
                    margin="dense"
                    label="Descrição do Material"
                    type="text"
                    fullWidth
                    variant="outlined"
                    value={description}
                    onChange={(e) => {
                        setDescription(e.target.value);
                        setErrors(prev => { const { description: _description, ...rest } = prev; return rest; });
                    }}
                    error={!!errors.description}
                    helperText={errors.description}
                    sx={{ mb: 2 }}
                />
                {similarMaterials.length > 0 && (
                    <Alert
                        severity="warning"
                        sx={{
                            mb: 2, borderRadius: 2.5,
                            border: '1px solid',
                            borderColor: 'warning.light',
                            '& .MuiAlert-icon': { alignItems: 'flex-start', pt: 0.5 },
                        }}
                    >
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                            Possível material duplicado
                        </Typography>
                        <Typography variant="body2" sx={{ mb: 1.5, color: 'text.secondary', lineHeight: 1.5 }}>
                            Já possuímos materiais cadastrados com nomes muito similares.
                            Tem certeza que deseja criar um novo em vez de adicionar estoque ao existente?
                        </Typography>
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.8 }}>
                            {similarMaterials.map(m => (
                                <Box
                                    key={m.id}
                                    sx={{
                                        display: 'flex', alignItems: 'center', gap: 1,
                                        p: 1, borderRadius: 1.5,
                                        bgcolor: 'rgba(255, 152, 0, 0.06)',
                                        border: '1px solid rgba(255, 152, 0, 0.15)',
                                    }}
                                >
                                    <Typography variant="body2" fontWeight={600} sx={{ flex: 1, minWidth: 0 }} noWrap>
                                        {m.description}
                                    </Typography>
                                    <Chip
                                        label={m.categoria || 'Sem cat.'}
                                        size="small"
                                        variant="outlined"
                                        sx={{ height: 22, fontSize: '0.7rem', flexShrink: 0 }}
                                    />
                                    <Chip
                                        label={`${Math.round(m.similarity * 100)}%`}
                                        size="small"
                                        sx={{
                                            height: 22, fontSize: '0.7rem', fontWeight: 700, flexShrink: 0,
                                            bgcolor: m.similarity >= 0.8 ? 'error.main' : 'warning.main',
                                            color: 'white',
                                        }}
                                    />
                                </Box>
                            ))}
                        </Box>
                    </Alert>
                )}

                {/* Preview de template de manutenção detectado */}
                <Collapse in={!isEditing && !!liveTemplateMatch}>
                    {liveTemplateMatch && (
                        <Alert
                            severity="success"
                            icon={<AutoFixHighIcon fontSize="small" />}
                            sx={{
                                mb: 2,
                                borderRadius: 2.5,
                                border: '1px solid',
                                borderColor: (theme) => alpha(theme.palette.success.main, 0.3),
                                bgcolor: (theme) => alpha(theme.palette.success.main, 0.04),
                                '& .MuiAlert-icon': { alignItems: 'flex-start', pt: 0.5 },
                            }}
                        >
                            <Typography variant="subtitle2" sx={{ fontWeight: 700, mb: 0.5 }}>
                                <BuildIcon sx={{ fontSize: 14, mr: 0.5, verticalAlign: 'middle' }} />
                                Plano de manutenção disponível
                            </Typography>
                            <Typography variant="body2" sx={{ color: 'text.secondary', lineHeight: 1.5, mb: 1 }}>
                                Este material foi identificado como <strong>{liveTemplateMatch.label}</strong>.
                                Ao criar, você poderá agendar automaticamente as manutenções preventivas do manual.
                            </Typography>
                            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                                <Chip
                                    label={`${liveTemplateMatch.maintenances.length} manutenções`}
                                    size="small"
                                    color="success"
                                    sx={{ height: 22, fontSize: '0.7rem', fontWeight: 600 }}
                                />
                                {(() => {
                                    const types = [...new Set(liveTemplateMatch.maintenances.map(m => m.type))];
                                    return types.map(t => (
                                        <Chip
                                            key={t}
                                            label={MAINTENANCE_TYPE_LABELS[t] || t}
                                            size="small"
                                            variant="outlined"
                                            sx={{ height: 20, fontSize: '0.65rem' }}
                                        />
                                    ));
                                })()}
                            </Box>
                        </Alert>
                    )}
                </Collapse>

                {/* Categoria: lista em tempo real + criação inline ("Criar categoria X") */}
                <Autocomplete
                    options={categorias}
                    value={categorias.find(c => c.id === categoriaId) || null}
                    getOptionLabel={(o) => (typeof o === 'string' ? o : (o.novaCategoria ? `Criar categoria "${o.novaCategoria}"` : nomeCategoria(o)))}
                    isOptionEqualToValue={(o, v) => o.id === v.id}
                    filterOptions={(opts, params) => {
                        const filtradas = filtrarCategorias(opts, params);
                        const digitado = normalizarNomeCategoria(params.inputValue);
                        if (digitado && !opts.some(c => nomeCategoria(c).toLowerCase() === digitado.toLowerCase())) {
                            filtradas.push({ id: `__nova__${digitado}`, novaCategoria: digitado });
                        }
                        return filtradas;
                    }}
                    onChange={async (_, opt) => {
                        setErrors(prev => { const { categoriaId: _categoriaId, ...rest } = prev; return rest; });
                        if (!opt) { setCategoriaId(''); return; }
                        if (opt.novaCategoria) {
                            try {
                                setCriandoCategoria(true);
                                const nova = await criarCategoria(opt.novaCategoria, { userId: loggedUserId, userName: loggedUserName });
                                setCategoriaId(nova.id);
                            } catch (e) {
                                console.error(e);
                                setErrors(prev => ({ ...prev, categoriaId: e?.message || 'Não foi possível criar a categoria.' }));
                            } finally {
                                setCriandoCategoria(false);
                            }
                            return;
                        }
                        setCategoriaId(opt.id);
                    }}
                    selectOnFocus
                    clearOnBlur
                    handleHomeEndKeys
                    noOptionsText="Digite para criar uma categoria"
                    loading={criandoCategoria}
                    renderOption={(props, o) => {
                        const { key, ...rest } = props;
                        return (
                            <Box component="li" key={key} {...rest} sx={{ fontWeight: o.novaCategoria ? 700 : 500, color: o.novaCategoria ? 'primary.main' : 'inherit' }}>
                                {o.novaCategoria ? `+ Criar categoria "${o.novaCategoria}"` : nomeCategoria(o)}
                            </Box>
                        );
                    }}
                    renderInput={(params) => (
                        <TextField
                            {...params}
                            margin="dense"
                            label="Categoria"
                            placeholder="Escolha ou digite uma nova"
                            error={!!errors.categoriaId}
                            helperText={errors.categoriaId || 'Digite um nome que não existe para criá-lo na hora.'}
                            slotProps={{ input: { ...params.InputProps, endAdornment: (<>{criandoCategoria ? <CircularProgress size={16} /> : null}{params.InputProps.endAdornment}</>) } }}
                        />
                    )}
                    sx={{ mb: 2 }}
                />
                <TextField
                    margin="dense"
                    label="Estoque Total"
                    type="number"
                    fullWidth
                    variant="outlined"
                    value={estoqueTotal}
                    onChange={(e) => {
                        setEstoqueTotal(e.target.value);
                        setErrors(prev => { const { estoqueTotal: _estoqueTotal, ...rest } = prev; return rest; });
                    }}
                    error={!!errors.estoqueTotal}
                    helperText={
                        errors.estoqueTotal
                        || (totalSeraAjustado
                            ? `Disponível + em viatura = ${pisoTotal}. O total será salvo como ${pisoTotal}.`
                            : emViatura > 0 ? `Inclui ${emViatura} unidade(s) em viatura.` : undefined)
                    }
                    FormHelperTextProps={totalSeraAjustado ? { sx: { color: 'warning.main', fontWeight: 600 } } : undefined}
                    InputProps={{ inputProps: { min: pisoTotal } }}
                    sx={{ mb: 2 }}
                />
                <TextField
                    margin="dense"
                    label="Estoque Disponível"
                    type="number"
                    fullWidth
                    variant="outlined"
                    value={estoqueAtual}
                    onChange={(e) => setEstoqueAtual(e.target.value)}
                    helperText={emViatura > 0 ? `No DEMOP, fora das ${emViatura} em viatura. Total = disponível + em viatura + cautelado/reparo.` : undefined}
                    InputProps={{ inputProps: { min: 0 } }}
                    sx={{ mb: 2 }}
                />
                <Box sx={{ mt: 1, p: 2, borderRadius: 2, border: 1, borderColor: 'divider' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
                        <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                            Situação operacional
                        </Typography>
                        <Chip
                            size="small"
                            label={getMaintenanceStatusLabel(statusPreview)}
                            color={getMaintenanceStatusColor(statusPreview)}
                            sx={{ fontWeight: 600 }}
                        />
                    </Box>
                    <TextField
                        margin="dense"
                        label="Unidades inoperantes"
                        type="number"
                        fullWidth
                        variant="outlined"
                        value={qtdInoperante}
                        onChange={(e) => {
                            const v = e.target.value === '' ? 0 : Number(e.target.value);
                            setQtdInoperante(Math.max(0, Math.min(v, Number(estoqueTotal) || 0)));
                        }}
                        InputProps={{ inputProps: { min: 0, max: Number(estoqueTotal) || 0 } }}
                        helperText={`${qtdOperantePreview} de ${Number(estoqueTotal) || 0} operante(s)`}
                    />
                    {(Number(estoqueTotal) || 0) > 0 && (
                        <Box sx={{ display: 'flex', height: 6, borderRadius: 3, overflow: 'hidden', bgcolor: 'action.hover', mt: 1 }}>
                            <Box sx={{ flex: qtdOperantePreview, bgcolor: 'success.main', transition: 'flex 0.2s' }} />
                            <Box sx={{ flex: Number(qtdInoperante) || 0, bgcolor: 'error.main', transition: 'flex 0.2s' }} />
                        </Box>
                    )}
                </Box>

                {/* Carga (cheio/vazio) — extintores e cilindros */}
                <Box sx={{ mt: 2, p: 2, borderRadius: 2, border: 1, borderColor: controlaCargaMat ? alpha('#d97706', 0.5) : 'divider', bgcolor: controlaCargaMat ? alpha('#d97706', 0.04) : 'transparent' }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Box sx={{ flex: 1, minWidth: 200 }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>Controle de carga (cheio / vazio)</Typography>
                            <Typography variant="caption" color="text.secondary">
                                Para extintores e cilindros. Vazio não é inoperante: o material está íntegro, só aguarda recarga.
                                {!controlaCargaMat && sugereControleCarga(description) ? ' Sugerido pelo nome deste material.' : ''}
                            </Typography>
                        </Box>
                        <Button size="small" variant={controlaCargaMat ? 'contained' : 'outlined'} color="warning" onClick={() => setControlaCargaMat(v => !v)} sx={{ textTransform: 'none', fontWeight: 700, borderRadius: 2 }}>
                            {controlaCargaMat ? 'Ativado' : 'Ativar'}
                        </Button>
                    </Box>
                    {controlaCargaMat && (
                        <>
                            <TextField
                                margin="dense"
                                label="Unidades vazias (aguardando recarga)"
                                type="number"
                                fullWidth
                                variant="outlined"
                                value={qtdVazios}
                                onChange={(e) => {
                                    const v = e.target.value === '' ? 0 : Number(e.target.value);
                                    setQtdVazios(Math.max(0, Math.min(v, Number(estoqueAtual) || 0)));
                                }}
                                InputProps={{ inputProps: { min: 0, max: Number(estoqueAtual) || 0 } }}
                                helperText={`${Math.max(0, (Number(estoqueAtual) || 0) - (Number(qtdVazios) || 0))} cheio(s) de ${Number(estoqueAtual) || 0} disponível(is)`}
                                sx={{ mt: 1.5 }}
                            />
                            <CargaBadge material={{ estoque_atual: Number(estoqueAtual) || 0, qtd_vazios: Number(qtdVazios) || 0, controla_carga: true }} compact sx={{ mt: 1 }} />
                        </>
                    )}
                </Box>
            </DialogContent>
            <DialogActions sx={{ p: { xs: 2, sm: 3 }, flexDirection: { xs: 'column', sm: 'row' }, gap: { xs: 1, sm: 0 } }}>
                <Button onClick={onClose} disabled={loading} fullWidth={fullScreenDialog}>
                    Cancelar
                </Button>
                <Button onClick={handleSubmit} variant="contained" disabled={loading} fullWidth={fullScreenDialog}>
                    {loading ? <CircularProgress size={24} /> : (isEditing ? 'Salvar' : 'Criar')}
                </Button>
            </DialogActions>
        </Dialog>

        {/* Dialog de sugestão de manutenções do manual */}
        <MaintenanceSuggestionDialog
            open={suggestionDialogOpen}
            onClose={handleSuggestionClose}
            onConfirm={handleSuggestionConfirm}
            template={matchedTemplate}
            materialDescription={pendingMaterial?.description || description}
            loading={suggestionLoading}
        />
    </>
    );
};

export default MaterialDialog;
