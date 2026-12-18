# MORPHÈA

Workbench de conhecimento local-first: escrever (Notas), pensar no espaço (Canvas) e conectar (Grafo) numa janela no estilo VS Code e Obsidian, com cada Space isolado como um cofre.

A especificação completa (v0.3) está no documento "MORPHÈA — Especificação v0.3". Este repositório segue as decisões registradas lá como ADR-001 a ADR-017.

## Estado

**Marco atual: M0 — Fundação.**

| Passo | Conteúdo | Estado |
| --- | --- | --- |
| 1 | Monorepo, regras de fronteira, CI | Feito |
| 2 | Modelo de domínio do `core`: IDs, ordenação, árvore, Notas associadas, eventos | Feito |
| 3 | Armazenamento: `SpaceStore`, adaptador Yjs, memória, navegador, desktop | Próximo |
| 4 | Configurações em camadas, tokens, temas, escolha de tema no primeiro uso | — |
| 5 | API de plugins (registros) e plugin de exemplo | — |
| 6 | Shell: dockview, Task Bar, painel lateral, Information Bar, paleta | — |
| 7 | Tipo de documento provisório "texto simples" | — |
| 8 | App desktop com Tauri | — |
| 9 | Testes do portão com Playwright | — |

## Como rodar

Requisitos: Node 22 ou mais novo e pnpm 10.

```sh
pnpm install
pnpm check      # typecheck + regras de fronteira + testes
```

Comandos separados: `pnpm typecheck`, `pnpm lint:boundaries`, `pnpm test`.

## Estrutura

```text
packages/
  core/         modelo de domínio, sem dependências de interface ou armazenamento
  plugin-api/   API pública de plugins (também usada por Nota, Canvas e Grafo)
  shell/        janela: layout, abas, painéis, paleta, temas
  store-web/    armazenamento no navegador
  store-fs/     armazenamento no desktop
apps/           (a partir do passo 6) web e desktop
```

## Regras de arquitetura

As regras abaixo são verificadas por `pnpm lint:boundaries` (dependency-cruiser):

- `core` não depende de nenhum outro pacote do MORPHÈA.
- `plugin-api` só depende do `core`.
- Módulos (`mod-*`) só usam a `plugin-api`, como qualquer plugin da comunidade.
- Adaptadores de armazenamento (`store-*`) só conhecem o `core`.
- O `shell` nunca importa módulos nem armazenamento: recebe tudo pelos registros.
- Sem dependências circulares.

## Árvore do Space

A árvore (`packages/core/src/tree`) guarda projetos, pastas e documentos. Projeto e pasta são quase iguais; o projeto aparece no grafo. Qualquer estrutura, inclusive o próprio Space, pode ter uma Nota associada opcional.

Toda leitura passa por `resolveTree`, que corrige estados que a sincronização entre computadores pode produzir, sempre do mesmo jeito em qualquer máquina:

- item cujo pai foi apagado vai para a raiz;
- ciclo (A dentro de B e B dentro de A): o item movido por último vai para a raiz;
- duas Notas associadas na mesma estrutura: vale a criada primeiro.

`SpaceTree.repair()` grava essas correções para o estado guardado convergir.

## Licença

MIT. Veja `LICENSE`.
