# xverdes

## Testar no seu PC
1. Instale o Node.js (nodejs.org).
2. Abra o terminal nesta pasta e rode: `npm install` e depois `npm start`
3. Abra http://localhost:3000. Para testar sozinho, abra uma segunda janela anônima com outra conta.

## Colocar na internet (para jogar com qualquer pessoa)
1. Crie um repositório no GitHub e envie estes arquivos.
2. Em render.com: New > Web Service > escolha o repositório.
3. Build Command: `npm install` | Start Command: `npm start`
4. Mande o link para os amigos.

**Atenção:** em plano grátis o servidor costuma dormir quando ninguém usa e o disco é apagado ao reiniciar,
o que zera contas, amigos, skins e ranking. Para guardar de verdade, use um disco persistente
(e defina DATA_FILE apontando para ele) ou troque o data.json por um banco de dados.

## Como jogar
- WASD / setas (no celular, o controle na tela). Espaço: arrancada. E: vórtice.
- Absorva arbustos, árvores, carros e casas para crescer. Engula tornados pelo menos 15% menores.
- O tamanho máximo é 18. No modo **Sem Limite** não há teto.
- Itens: amarelo = turbo, azul = escudo, roxo = ímã.
