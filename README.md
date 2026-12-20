# MORPHÈA

Workbench de conhecimento local-first: escrever (Notas), pensar no espaço (Canvas) e conectar (Grafo) numa janela no estilo VS Code e Obsidian, com cada Space isolado como um cofre.

A especificação completa (v0.3) está no documento "MORPHÈA — Especificação v0.3". Este repositório segue as decisões registradas lá como ADR-001 a ADR-019.

## Estado

**M0 — Fundação: concluído.** Em andamento: M1 — Página (editor de blocos, metadados, wikilinks, busca no Space). Feito no M1: lixeira (ADR-027); Página em blocos com BlockNote (ADR-031, ADR-032); wikilinks e backlinks nas Páginas e nas Notas (ADR-028, ADR-033, ADR-034); Metadados com propriedades tipadas (ADR-030, ADR-035); disposição da janela configurável (ADR-036).

| Passo | Conteúdo | Estado |
| --- | --- | --- |
| 1 | Monorepo, regras de fronteira, CI | Feito |
| 2 | Modelo de domínio do `core`: IDs, ordenação, árvore, Notas associadas, eventos | Feito |
| 3 | Armazenamento: `SpaceStore`, formato Yjs, memória, salvamento automático | Feito |
| 3b | Adaptador do navegador (`store-web`): pasta do disco e armazenamento do navegador | Feito |
| 4 | Configurações em camadas, tokens, temas, escolha de tema no primeiro uso | Feito (a tela de boas-vindas entra no passo 6) |
| 5 | API de plugins (registros) e plugin de exemplo | Feito |
| 6 | Shell: dockview, Task Bar, painel lateral, Information Bar, paleta | Feito |
| 7 | Tipo de documento provisório "texto simples" | Feito |
| 8 | App desktop com Tauri e adaptador `store-fs` | Feito |
| 9 | Testes do portão com Playwright | Feito |

## Versão web

A cada merge no `master`, a versão web é publicada em **https://thiagoproenca.github.io/MORPHEA/** (workflow `pages.yml`).

## App desktop (Windows)

A cada merge no `master` e a cada PR que mexe no app, o workflow `desktop.yml` gera o instalador do Windows. Para baixar:

1. Abra a aba **Actions** do repositório e clique na execução mais recente de **App desktop (Windows)**.
2. No fim da página, em **Artifacts**, baixe **MORPHEA-instalador-windows** (um .zip com o instalador `.exe`).
3. Rode o instalador. O app ainda não tem assinatura digital, então o Windows SmartScreen avisa "O Windows protegeu o computador": clique em **Mais informações › Executar assim mesmo**.

No desktop, cada Space é uma pasta do disco, escolhida no seletor do Windows. As configurações e a lista de recentes ficam em `%APPDATA%\io.github.thiagoproenca.morphea`. O app abre uma janela só; abrir de novo traz a mesma janela para a frente, para duas janelas não gravarem na mesma pasta.

Para desenvolver o desktop: Rust e, no Windows, as ferramentas de build do Visual Studio; depois `pnpm dev:desktop`.

## Como rodar

Requisitos: Node 22 ou mais novo e pnpm 10.

```sh
pnpm install
pnpm dev        # versão web em http://localhost:5173
pnpm check      # typecheck + regras de fronteira + testes + build
```

Na versão web, "Abrir pasta como Space" funciona no Chrome e no Edge. Em qualquer navegador dá para criar um Space guardado no próprio navegador ou abrir a demonstração em memória.

Comandos separados: `pnpm typecheck`, `pnpm lint:boundaries`, `pnpm test`, `pnpm build`.

Portão do M0 ("trocar de Space restaura as abas e nada se perde ao recarregar"), na versão web compilada: `pnpm build && pnpm e2e`. A CI roda no Chromium e no Firefox; localmente, `E2E_FIREFOX=0` deixa só o Chromium.

Os testes do `store-web` rodam num Chromium de verdade. Na primeira vez, instale-o com
`pnpm --filter @morphea/store-web exec playwright install chromium`, ou aponte para um Chrome já instalado com
`CHROME_PATH=/caminho/do/chrome pnpm check`.

## Estrutura

```text
packages/
  core/         modelo de domínio, sem dependências de interface ou armazenamento
  plugin-api/   API pública de plugins (também usada por Nota, Canvas e Grafo)
  shell/        janela: layout, abas, painéis, paleta, temas
  app/          o app sem plataforma: inicialização, escolha de Space, Workbench
  store-yjs/    formato do Space em Yjs e salvamento automático (único pacote com yjs)
  store-web/    bytes do Space no navegador
  store-fs/     bytes do Space no disco (desktop)
plugins/
  text/         tipo de documento "Texto" (texto simples sobre Y.Text)
  today/        plugin de exemplo: "Inserir data de hoje"
apps/
  web/          versão web: entrega a plataforma do navegador ao app
  desktop/      app desktop (Tauri 2): entrega a plataforma do disco ao app
```

## Regras de arquitetura

As regras abaixo são verificadas por `pnpm lint:boundaries` (dependency-cruiser):

- `core` não depende de nenhum outro pacote do MORPHÈA.
- `plugin-api` só depende do `core`.
- Módulos (`mod-*`) só usam a `plugin-api`, como qualquer plugin da comunidade.
- O código do `core` não importa nenhum pacote npm.
- Adaptadores de armazenamento (`store-*`) só conhecem o `core`.
- Só o `store-yjs` importa `yjs`; `core`, `plugin-api`, `shell`, `store-web` e `store-fs` não o conhecem.
- O `shell` nunca importa módulos nem armazenamento: recebe tudo pelos registros.
- Plugins (`plugins/*`) só usam a `plugin-api`.
- O pacote `app` não conhece armazenamento de bytes nem Tauri: a web e o desktop entregam isso pela interface `Platform`.
- Sem dependências circulares.

## Árvore do Space

A árvore (`packages/core/src/tree`) guarda projetos, pastas e documentos. Projeto e pasta são quase iguais; o projeto aparece no grafo. Qualquer estrutura, inclusive o próprio Space, pode ter uma Nota associada opcional.

Toda leitura passa por `resolveTree`, que corrige estados que a sincronização entre computadores pode produzir, sempre do mesmo jeito em qualquer máquina:

- item cujo pai foi apagado vai para a raiz;
- ciclo (A dentro de B e B dentro de A): o item movido por último vai para a raiz;
- duas Notas associadas na mesma estrutura: vale a criada primeiro.

`SpaceTree.repair()` grava essas correções para o estado guardado convergir.

## Armazenamento

São duas camadas separadas (ADR-018):

- **`SpaceStore`** (no `core`): lê e grava bytes por caminho dentro da pasta do Space, com gravação atômica. Adaptadores: `MemorySpaceStore` (testes e demonstração), `BrowserSpaceStore` (navegador) e desktop (passo 8). Todos passam pelo mesmo contrato de testes, `@morphea/core/testing`.
- **`@morphea/store-yjs`**: o formato. Funciona sobre qualquer `SpaceStore`.

```text
<pasta do Space>/
  space.yjs        árvore e identidade do Space (spaceId, formatVersion)
  docs/<id>.yjs    conteúdo de cada documento, criado na primeira edição
```

```ts
const space = await openSpace(store, { create: true });
space.tree.createDocument({ name: "Ideias", docType: "note" });
const nota = await space.openDocument(id);   // Y.Doc compartilhado entre abas
space.onSaveState(({ state }) => …);         // "pending" | "saving" | "saved" | "error"
await nota.release();
await space.close();                         // grava o que faltar
```

- Cada nó da árvore é um `Y.Map` próprio e só os campos alterados são gravados. Renomear num computador e mover no outro: as duas mudanças sobrevivem.
- Salvamento automático 500 ms depois da última edição, com no máximo 5 s de espera para quem edita sem parar (ADR-019). "Salvo" só aparece depois que a gravação termina; uma falha vira "error" e é tentada de novo com espera crescente (1 s, 2 s, 4 s… até 30 s).
- Arquivo ilegível ou incompleto não abre e nunca é sobrescrito. Formato mais novo que o suportado também não abre.
- Arquivo de 0 byte vale como "ainda sem conteúdo": é o que sobra quando a página fecha entre criar o arquivo e escrever nele.
- **Diário de recuperação (ADR-025, só na web):** ao fechar ou recarregar, o navegador não espera uma gravação. O que ainda não chegou à pasta vai para o `localStorage`, que é síncrono, e volta na próxima abertura. A pergunta "Sair do site?" só aparece se o diário falhar.

### No navegador

| Navegador | Onde o Space fica | Como |
| --- | --- | --- |
| Chrome, Edge | Na pasta do disco, como um cofre do Obsidian | `pickSpaceFolder()`; depois de recarregar, `SpaceFolderRegistry` lembra a pasta e `requestWriteAccess()` pede a permissão de novo (precisa de um clique) |
| Firefox, Safari | No armazenamento privado do navegador | `openBrowserStorageFolder(spaceId)`; uma pasta do disco entra como cópia com `copyFilesInto()` |

```ts
const pasta = await pickSpaceFolder();               // ou openBrowserStorageFolder(id)
const space = await openSpace(new BrowserSpaceStore(pasta), { create: true });
await new SpaceFolderRegistry().remember(space.id, pasta);
await requestPersistentStorage();                    // evita que o navegador apague o armazenamento
```

## Configurações e aparência

**Configurações** (`packages/core/src/settings`): toda configuração é registrada com esquema (tipo, padrão, onde pode ser definida). Valem em camadas: padrão < usuário < Space.

- Arquivos: `settings.json` na pasta de configurações do app (usuário) e `.morphea/settings.json` na pasta do Space.
- Valor inválido no arquivo é ignorado e listado em `problems()`; o padrão vale no lugar.
- Valor de configuração de plugin desativado é preservado ao gravar.
- Arquivo com erro de JSON não é sobrescrito: `SettingsFile.error` diz o que corrigir.

**Aparência** (`packages/core/src/appearance`, ADR-014):

- Tokens semânticos viram variáveis CSS `--mo-*`. Nenhum componente usa cor, espaço, raio ou fonte soltos.
- Temas claro e escuro embutidos, com contraste WCAG AA verificado em teste.
- Configurações: tema (sistema, claro, escuro), cor de destaque, densidade, tamanhos e fontes, por usuário ou por Space.
- `needsThemeChoice` controla a tela de boas-vindas: até a escolha, o app segue o sistema.
- Temas da comunidade (`theme.json` + CSS) e snippets (`.morphea/snippets/*.css`) só sobrepõem tokens e CSS. Tudo o que busca algo na rede (`url()` externo, `@import`, `image-set()`) é recusado: CSS sem código ainda consegue vazar o que se digita para um servidor de fora.

## Plugins

A API pública fica em `@morphea/plugin-api` (versão `0.1.0`). Nota, Canvas e Grafo vão usar a mesma API.

```ts
import { definePlugin } from "@morphea/plugin-api";

export default definePlugin({
  manifest: { id: "today", name: "Data de hoje", version: "0.1.0", minApiVersion: "0.1.0" },
  activate(ctx) {
    ctx.registerSetting({ id: "today.format", title: "Formato", schema: { type: "enum", default: "iso", options: ["iso", "br"] } });
    ctx.registerCommand({ id: "today.insert", title: "Inserir data de hoje", keybinding: "Mod+Shift+D", run: (ws) => … });
  },
});
```

- **Pontos de registro:** comandos (com atalho editável), vistas (`left`, `right`, `bottom` ou `editor`), tipos de documento (editor, ferramentas, propriedades, exportador, indexador) e configurações.
- **Interface por montagem:** vistas e editores recebem um elemento HTML e se montam nele. A API não depende de React.
- **Prefixo obrigatório:** tudo o que um plugin registra começa com o id dele. As ferramentas de um tipo de documento viram comandos (`canvas.tool.rectangle`).
- **Ativação:** os plugins do MORPHÈA rodam sempre. Os da comunidade rodam só com o modo restrito desligado e ativos no Space (`plugins.enabled`).
- **Isolamento:** um plugin que falha não deixa nada registrado e não afeta os outros. Um erro num comando vira aviso.
- **Yjs:** o conteúdo de um documento é um `Y.Doc`, e plugins importam `Y` da própria API, para que exista uma só cópia da biblioteca (ADR-020).

## Shell

`@morphea/shell` desenha a janela e recebe tudo de fora: o Space aberto (`SpaceSession`), os plugins (`PluginHost`) e as configurações. Ele não conhece armazenamento nem módulos.

- **Task Bar:** recolher o painel, busca que abre a paleta e Extra Tools (painel direito, configurações).
- **Painel lateral:** vistas registradas. O Explorador, com árvore, ações, menu de contexto, renomear no lugar, excluir com confirmação, arrastar e soltar, teclado no estilo VS Code e seletor de Space no rodapé.
- **Nota associada (ADR-017):** botão no fim da linha de cada pasta, projeto e do Space (no rodapé). `»` abre a nota e fica sempre à vista; `+` cria uma e aparece ao passar o mouse ou com a linha selecionada. `Alt+Enter` faz o mesmo pelo teclado. Clicar no nome só abre ou fecha a pasta.
- **Área de editores (dockview):** abas, divisão, aba provisória em itálico (clique simples) e aba vazia com atalhos.
- **Information Bar:** Space ativo com a cor dele, estado de salvamento e tipo do documento.
- **Paleta:** `Ctrl+P` abre documentos e `Ctrl+Shift+P` executa comandos, com busca aproximada.
- **Boas-vindas:** escolha do tema no primeiro uso, com prévia ao vivo.
- **Layout salvo por Space** em `.morphea/workspace.json`.
- **Na web:** fechar aba é `Alt+W` e novo documento é `Alt+N`, porque o navegador reserva `Ctrl+W` e `Ctrl+N`.

## Licença

MIT. Veja `LICENSE`.
