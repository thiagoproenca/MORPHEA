/**
 * Regras de fronteira da arquitetura do MORPHÈA (ADR-002, ADR-010, ADR-015).
 * Rode com: pnpm lint:boundaries
 *
 * Camadas:
 *   core        -> não depende de nenhum outro pacote do MORPHÈA
 *   plugin-api  -> só depende do core
 *   mod-*       -> só depende da plugin-api (módulos são plugins internos)
 *   store-*     -> só depende do core
 *   shell       -> nunca importa módulos nem adaptadores de armazenamento
 *   apps/*      -> montam tudo; podem importar qualquer pacote
 */
module.exports = {
  forbidden: [
    {
      name: "sem-ciclos",
      comment: "Dependências circulares escondem acoplamento entre camadas.",
      severity: "error",
      from: {},
      to: { circular: true },
    },
    {
      name: "core-isolado",
      comment: "O core é a base: não pode depender de nenhum outro pacote do MORPHÈA.",
      severity: "error",
      from: { path: "^packages/core/" },
      to: { path: "^packages/", pathNot: "^packages/core/" },
    },
    {
      name: "plugin-api-so-core",
      comment: "A API de plugins só pode expor o core, nunca o shell ou o armazenamento.",
      severity: "error",
      from: { path: "^packages/plugin-api/" },
      to: { path: "^packages/", pathNot: "^packages/(core|plugin-api)/" },
    },
    {
      name: "modulos-so-pela-api",
      comment: "Nota, Canvas e Grafo usam só a API de plugins, como um plugin da comunidade.",
      severity: "error",
      from: { path: "^packages/(mod-[^/]+)/" },
      to: { path: "^packages/", pathNot: "^packages/($1|plugin-api)/" },
    },
    {
      name: "armazenamento-so-core",
      comment: "Adaptadores de armazenamento conhecem o core e mais nada.",
      severity: "error",
      from: { path: "^packages/(store-[^/]+)/" },
      to: { path: "^packages/", pathNot: "^packages/(core|$1)/" },
    },
    {
      name: "shell-sem-modulos-nem-armazenamento",
      comment: "O shell descobre módulos e armazenamento pelos registros, nunca por import direto.",
      severity: "error",
      from: { path: "^packages/shell/" },
      to: { path: "^packages/(mod-|store-)" },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "node_modules" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default"],
    },
  },
};
