import { situacaoPrazo, paraData, diasDesde, fmtData, fmtDataHora, comentariosDe } from '../utils/cautelaPrazo';

// xlsx (~290 kB) é carregado sob demanda no momento da exportação,
// para não pesar o carregamento inicial das telas que importam este módulo
const loadXLSX = () => import('xlsx');

/**
 * Converte uma lista de objetos para arquivo XLSX
 * @param {Array} data - Lista de objetos para converter
 * @param {string} fileName - Nome do arquivo (sem extensão)
 * @param {string} sheetName - Nome da aba da planilha
 * @param {Object} customHeaders - Objeto com mapeamento de cabeçalhos personalizados
 * @example
 * const data = [{nome: 'João', idade: 25}, {nome: 'Maria', idade: 30}];
 * const headers = {nome: 'Nome Completo', idade: 'Idade do Usuário'};
 * exportToExcel(data, 'usuarios', 'Dados', headers);
 */
export const exportToExcel = async (data, fileName, sheetName = 'Dados', customHeaders = null) => {
    try {
        if (!Array.isArray(data) || data.length === 0) {
            throw new Error('Dados inválidos para exportação');
        }

        const XLSX = await loadXLSX();

        // Preparar os dados para exportação
        const dataToExport = data.map(item => {
            const newItem = {};
            
            // Se houver headers customizados, use-os
            if (customHeaders) {
                Object.keys(item).forEach(key => {
                    const headerName = customHeaders[key] || key;
                    
                    // Tratamento especial para timestamps do Firestore
                    if (item[key] && item[key].seconds) {
                        newItem[headerName] = new Date(item[key].seconds * 1000).toLocaleString();
                    } else {
                        newItem[headerName] = item[key];
                    }
                });
            } else {
                Object.keys(item).forEach(key => {
                    // Tratamento especial para timestamps do Firestore
                    if (item[key] && item[key].seconds) {
                        newItem[key] = new Date(item[key].seconds * 1000).toLocaleString();
                    } else {
                        newItem[key] = item[key];
                    }
                });
            }
            
            return newItem;
        });

        // Criar planilha
        const ws = XLSX.utils.json_to_sheet(dataToExport);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, sheetName);

        // Gerar nome do arquivo com data atual
        const fullFileName = `${fileName}_${new Date().toISOString().split('T')[0]}.xlsx`;
        
        // Salvar arquivo
        XLSX.writeFile(wb, fullFileName);

        return true;
    } catch (error) {
        console.error('Erro ao exportar para Excel:', error);
        return false;
    }
};

/**
 * Exporta movimentações para arquivo Excel
 * @param {Array} movimentacoes - Lista de movimentações
 * @param {string} nomeArquivo - Nome base do arquivo
 */
export const exportarMovimentacoes = async (movimentacoes, nomeArquivo) => {
    try {
        if (!Array.isArray(movimentacoes) || movimentacoes.length === 0) {
            throw new Error('Não há dados para exportar');
        }

        const XLSX = await loadXLSX();

        const TIPOS = { cautela: 'Cautela', entrada: 'Entrada', 'saída': 'Saída', reparo: 'Reparo', troca: 'Troca c/ viatura', alocado: 'Alocado em viatura' };
        const STATUS = {
            cautelado: 'Em aberto', devolvido: 'Devolvido', transferido: 'Transferido', emEstoque: 'No estoque',
            descartado: 'Saída concluída', emReparo: 'Em reparo', devolvidaDeReparo: 'Voltou do reparo', 'em Reparo': 'Reparo (registro antigo)', alocado: 'Alocado', pendente: 'Pendente',
        };
        const PRAZO = { no_prazo: 'No prazo', prazo_longo: 'Prazo longo', atrasada: 'Atrasada', justificada: 'Justificada' };
        const dataHora = (v) => { const d = paraData(v); return d ? d.toLocaleString('pt-BR') : ''; };

        const dadosFormatados = movimentacoes.map(mov => {
            const prazo = situacaoPrazo(mov);
            const comentarios = comentariosDe(mov);
            const ultimo = comentarios[0];
            const fim = paraData(mov.returned_date) || new Date();
            return {
                'ID Material': mov.material || mov.material_id || '',
                'Material': mov.material_description || '',
                'ID Usuário': mov.user || '',
                'Nome do Militar': mov.user_name || '',
                'ID Remetente': mov.sender || '',
                'Nome do Remetente': mov.sender_name || '',
                'Quantidade': mov.quantity ?? '',
                'Tipo': TIPOS[mov.type] || mov.type || '',
                'Status': STATUS[mov.status] || mov.status || '',
                'Assinado': mov.signed === undefined ? '' : (mov.signed ? 'Sim' : 'Não'),
                'Data': dataHora(mov.date),
                'Viatura': mov.viatura_description || '',
                'Categoria': mov.categoria || '',
                'Devolvido em': dataHora(mov.returned_date),
                'Recebido por': mov.devolvido_por_nome || '',
                'Dias em aberto': (mov.type === 'cautela' || mov.type === 'reparo') && paraData(mov.date) ? diasDesde(mov.date, fim) : '',
                'Prazo': PRAZO[prazo.codigo] || '',
                'Prazo longo': mov.prazo_longo ? `${mov.prazo_longo.motivo} (até ${fmtData(mov.prazo_longo.ate)})` : '',
                'Último comentário': ultimo?.texto || '',
                'Comentado por': ultimo?.autor_nome || '',
                'Comentado em': ultimo?.em ? fmtDataHora(ultimo.em) : '',
                'Nº de comentários': comentarios.length || '',
                'Local de reparo': mov.repairLocation || '',
                'SEI': mov.seiNumber || '',
                'Motivo': mov.motivoReparo || '',
                'Observações': mov.observacoes || '',
            };
        });

        // Criar planilha
        const ws = XLSX.utils.json_to_sheet(dadosFormatados);
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Movimentações');

        // Nome do arquivo com data atual
        const dataAtual = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
        const nomeCompletoArquivo = `${nomeArquivo}_${dataAtual}.xlsx`;
        
        // Salvar arquivo
        XLSX.writeFile(wb, nomeCompletoArquivo);

        return true;
    } catch (error) {
        console.error('Erro ao exportar para Excel:', error);
        return false;
    }
};