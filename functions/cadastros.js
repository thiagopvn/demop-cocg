// Regras de escolha entre cadastros repetidos (mesmo usuário ou mesmo RG). Sem acesso ao banco: testável à parte.

/**
 * Vários cadastros com a mesma chave de login: entra no que tem a senha informada e, entre esses,
 * no que está ativo. Assim ninguém cai na conta de outro por ter o mesmo usuário ou RG.
 * Sem nenhuma senha batendo, devolve o primeiro (o login segue e responde "Senha incorreta").
 *
 * @param {{ id: string, ativo: boolean, senha: string|null }[]} candidatos
 * @param {string} senha
 * @returns {string|null} id do cadastro escolhido
 */
function escolherPorSenha(candidatos, senha) {
  if (!Array.isArray(candidatos) || candidatos.length === 0) return null;
  if (candidatos.length === 1) return candidatos[0].id;
  const comSenha = candidatos.filter((c) => c.senha !== null && c.senha !== undefined && String(c.senha) === String(senha));
  const escolhido = comSenha.find((c) => c.ativo !== false) || comSenha[0] || candidatos[0];
  return escolhido.id;
}

module.exports = { escolherPorSenha };
