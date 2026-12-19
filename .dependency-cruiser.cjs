/**
 * Regras de fronteira da arquitetura do MORPHÈA (ADR-002, ADR-010, ADR-015).
 * Rode com: pnpm lint:boundaries
 *
 * Camadas:
 *   core        -> não depende de nenhum outro pacote do MORPHÈA
 *   plugin-api  -> só depende do core
 *   mod-*       -> só depende da plugin-api (módulos são plugins internos)
 *   plugins/*   -> plugins de exemplo e da casa; só dependem da plugin-api
 *   store-*     -> só depende do core
 *   store-yjs   -> o formato do Space; único pacote do núcleo de dados que importa yjs
 *   shell       -> nunca importa módulos nem adaptadores de armazenamento
 *   app         -> o app sem plataforma; não conhece armazenamento de bytes nem Tauri
 *   apps/*      -> entregam a plataforma (web ou desktop) e chamam o app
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
      name: "core-sem-dependencias-externas",
      comment: "O código do core não importa pacotes npm: o modelo de domínio não depende de biblioteca nenhuma.",
      severity: "error",
      from: { path: "^packages/core/src/" },
      to: { dependencyTypes: ["npm", "npm-dev", "npm-peer", "npm-optional", "npm-no-pkg", "npm-unknown", "unknown"] },
    },
    {
      name: "yjs-so-no-formato",
      comment:
        "O Yjs é o formato do Space (ADR-018). Só store-yjs e a API de plugins o importam; plugins e módulos usam o Y exportado pela API (ADR-020), para haver uma só cópia.",
      severity: "error",
      from: { path: "^(packages/(core|shell|store-web|store-fs|mod-[^/]+)|plugins)/" },
      to: { path: ["^yjs$", "node_modules/yjs/"] },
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
      name: "plugins-so-pela-api",
      comment: "Plugins usam só a API pública, como os da comunidade. O core só entra nos testes.",
      severity: "error",
      from: { path: "^plugins/[^/]+/src/" },
      to: { path: "^packages/", pathNot: "^packages/plugin-api/" },
    },
    {
      name: "app-sem-plataforma",
      comment: "O pacote app serve à web e ao desktop: o que muda entre eles chega pela interface Platform (ADR-023).",
      severity: "error",
      from: { path: "^packages/app/" },
      to: { path: ["^packages/store-(web|fs)/", "^@morphea/store-(web|fs)$", "node_modules/@tauri-apps/", "^@tauri-apps/"] },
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
    // Não segue o que está em node_modules, mas mantém os imports visíveis para as regras.
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(dist|target|gen)/" },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: "tsconfig.base.json" },
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "default"],
    },
  },
};
