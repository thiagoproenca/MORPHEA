# MORPHÈA

Workbench de conhecimento local-first: escrever (Notas), pensar no espaço (Canvas) e conectar (Grafo) numa janela no estilo VS Code e Obsidian, com cada Space isolado como um cofre.

A especificação completa (v0.3) está no documento "MORPHÈA — Especificação v0.3". Este repositório segue as decisões registradas lá como ADR-001 a ADR-019.

## Estado

**Marco atual: M0 — Fundação.**

| Passo | Conteúdo | Estado |
| --- | --- | --- |
| 1 | Monorepo, regras de fronteira, CI | Feito |
| 2 | Modelo de domínio do `core`: IDs, ordenação, árvore, Notas associadas, eventos | Feito |
| 3 | Armazenamento: `SpaceStore`, formato Yjs, memória, salvamento automático | Feito |
| 3b | Adaptador do navegador (`store-web`): pasta do disco e armazenamento do navegador | Feito |
| 4 | Configurações em camadas, tokens, temas, escolha de tema no primeiro uso | Próximo |
| 5 | API de plugins (registros) e plugin de exemplo | — |
| 6 | Shell: dockview, Task Bar, painel lateral, Information Bar, paleta | — |
| 7 | Tipo de documento provisório "texto simples" | — |
| 8 | App desktop com Tauri e adaptador `store-fs` | — |
| 9 | Testes do portão com Playwright | — |

## Como rodar

Requisitos: Node 22 ou mais novo e pnpm 10.

```sh
pnpm install
pnpm check      # typecheck + regras de fronteira + testes
```

Comandos separados: `pnpm typecheck`, `pnpm lint:boundaries`, `pnpm test`.

Os testes do `store-web` rodam num Chromium de verdade. Na primeira vez, instale-o com
`pnpm --filter @morphea/store-web exec playwright install chromium`, ou aponte para um Chrome já instalado com
`CHROME_PATH=/caminho/do/chrome pnpm check`.

## Estrutura

```text
packages/
  core/         modelo de domínio, sem dependências de interface ou armazenamento
  plugin-api/   API pública de plugins (também usada por Nota, Canvas e Grafo)
  shell/        janela: layout, abas, painéis, paleta, temas
  store-yjs/    formato do Space em Yjs e salvamento automático (único pacote com yjs)
  store-web/    bytes do Space no navegador
  store-fs/     bytes do Space no desktop
apps/           (a partir do passo 6) web e desktop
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

## Licença

MIT. Veja `LICENSE`.
