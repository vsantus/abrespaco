# Abrespaço

Utilitário de desktop para Windows com visual de arcade 8-bit. Ele ajuda a encontrar arquivos e pastas pesadas, revisar artefatos de desenvolvimento e abrir o fluxo oficial de desinstalação do Windows. Funciona localmente, sem conta, servidor ou IA.

O ícone do app e do instalador é uma pasta dourada com lupa verde-menta sobre fundo roxo.

## Instalar no Windows 10 ou 11 (x64)

1. Abra [Releases](https://github.com/vsantus/abrespaco/releases/latest) e baixe o instalador `Abrespaco-Setup-0.3.7-x64.exe` em **Assets**.
2. Execute o instalador e abra **Abrespaço** pelo menu Iniciar.
3. Escolha uma pasta de teste.

Para builds de teste, o ZIP também fica em **Actions → Build Windows → Artifacts → abrespaco-windows-x64**. O download de artefatos exige login no GitHub.

Se recebeu o **ZIP portátil** separado, extraia a pasta inteira e abra **Abrespaco.exe** dentro dela. O ZIP portátil não instala nem cria atalho; não execute o EXE de dentro do arquivo compactado. Estas builds de desenvolvimento não têm assinatura própria do projeto. Se o Windows ou a política da empresa bloquear a execução, não desative a proteção. Você pode rodar pelo código abaixo para testar.

**Atualizações:** no Windows x64, o app consulta as releases públicas do GitHub ao abrir e a cada 30 minutos enquanto estiver aberto. Só mostra **Update** se houver uma versão estável maior com instalador publicado. O clique pede confirmação, baixa o instalador, verifica o SHA-256 publicado e abre o assistente no Windows. Nada é instalado em silêncio.

## Rodar pelo código

Pré-requisitos: Git e Node.js 24 ou superior. Em um terminal, na pasta do repositório:

```powershell
npm ci
npm test
npm start
```

Para compilar o instalador no Windows: `npm run package:win`. O EXE fica em `release/`. `npm run build` só compila a interface e o processo principal. A primeira instalação das dependências precisa de internet.

## O que a primeira versão faz

- **Explorar:** escolha uma pasta, navegue por subpastas ordenadas por tamanho, procure arquivos e pastas por nome e revele resultados no Explorer. A lista tem rolagem própria, abaixo da busca.
- **Limpar:** confira o tamanho estimado da pasta e mova, uma por vez, pastas `.next` ao lado de um `package.json` ou `node_modules` quando também existir um lockfile. Requer confirmação e tenta mover somente para a Lixeira. Se a operação falhar, não há exclusão permanente como alternativa. O espaço não é recuperado enquanto os arquivos permanecem na Lixeira.
- **Desinstalar:** veja apps desktop registrados, e use **Abrir Aplicativos instalados** para concluir a desinstalação nas Configurações do Windows. Não altera o Registro, não executa strings de desinstalação e não tenta remover sobras. O painel do Windows pode mostrar mais apps que a lista do Abrespaço.
- **Diagnóstico:** mede CPU, RAM e atividade de disco por cerca de 60 segundos enquanto o Windows está lento. Separa disco ocupado de pouco espaço livre, mostra os processos mais presentes por CPU e RAM e permite comparar a medição anterior na mesma tela. A lista de inicialização é informativa. As medições são locais e ficam em memória; nada é desativado ou fechado. Contadores indisponíveis aparecem como métricas sem dados.
- **Mascote:** o chibi varre no canto inferior direito durante a varredura de pastas, o diagnóstico e a limpeza confirmada. Ele alterna entre duas poses da vassoura sem balançar o sprite e desaparece ao terminar. Com a preferência de movimento reduzido, aparece em uma pose fixa.
- Não segue links simbólicos ou junções e sinaliza resultados incompletos. As pastas e arquivos diretamente na pasta escolhida aparecem antes do cálculo. A medição verifica até cerca de 100 mil itens; a lista inicial continua disponível mesmo ao atingir o limite ou cancelar. Tamanhos não calculados e parciais são sinalizados, e resultados longos têm páginas. Os valores são tamanhos lógicos, não uma medição dos blocos físicos do disco.

**Roteiro do primeiro teste:** analise um projeto conhecido; confira o peso de uma subpasta; busque um arquivo; abra-o no Explorer; na aba Limpar, cancele uma operação antes de confirmar uma pasta descartável; verifique se ela aparece na Lixeira; abra a página de apps do Windows. Nada é apagado no automático.

## Estrutura

- `src/engine.ts`: análise somente leitura e critérios de limpeza.
- `src/main.ts` e `src/preload.cjs`: integração local do Electron. A interface não tem acesso direto ao Node.
- `src/diagnostic.ts` e `src/windows-diagnostic.ts`: análise de amostras e leitura local dos contadores de desempenho do Windows.
- `src/ui.tsx`: interface React/TypeScript com fonte local, sem CDN.
- `test/`: valida soma de tamanhos, limites, junções e validação dos candidatos.
