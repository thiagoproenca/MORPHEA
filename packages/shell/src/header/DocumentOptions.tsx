import { TreeError, type DocumentDisplay, type NodeId, type TreeNode } from "@morphea/core";
import type { CSSProperties } from "react";
import type { MenuItem } from "../workbench/ContextMenu";
import type { WorkbenchServices } from "../workbench/services";

/** Fontes do documento, como no Notion: padrão, com serifa e mono. */
const FONT_STACKS = {
  serif: '"Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif',
  mono: "var(--mo-font-mono)",
} as const;

/**
 * O visual do documento em variáveis CSS (ADR-038), que o cabeçalho, as
 * propriedades e os editores dos plugins usam: largura, fonte e tamanho.
 */
export function documentStyle(node: TreeNode | undefined): CSSProperties {
  return {
    "--mo-doc-width": node?.fullWidth ? "100%" : "46rem",
    "--mo-doc-font": node?.font ? FONT_STACKS[node.font] : "var(--mo-font-text)",
    "--mo-doc-font-size": node?.smallText ? "calc(var(--mo-font-size-text) * 0.875)" : "var(--mo-font-size-text)",
  } as CSSProperties;
}

/** Itens do menu Opções (…) de um documento (ADR-038). */
export function documentOptions(
  services: WorkbenchServices,
  node: TreeNode,
  options: {
    readOnly: boolean;
    openIconPicker(): void;
    openCoverPicker(): void;
    markdown?: { on: boolean; toggle(): void };
  },
): MenuItem[] {
  const tree = services.session.tree;
  const id: NodeId = node.id;
  const run = (fn: () => void) => {
    try {
      fn();
    } catch (error) {
      services.ui.toast(error instanceof TreeError ? error.message : "Não foi possível mudar a opção", "error");
    }
  };
  const display = (patch: DocumentDisplay) => run(() => tree.setDisplay(id, patch));
  const shown = (key: string) => tree.propertyVisibility(key) !== "hidden";
  const toggleSystem = (key: string) =>
    run(() => tree.setPropertyVisibility(key, shown(key) ? "hidden" : "pinned"));
  // Bloqueado, só o próprio bloqueio e o que não muda o documento continuam.
  const frozen = options.readOnly;
  return [
    {
      label: node.icon ? "Trocar ícone…" : "Adicionar ícone…",
      icon: "face-slightly-smiling",
      disabled: frozen,
      run: options.openIconPicker,
    },
    ...(node.icon ? [{ label: "Remover ícone", icon: "x", disabled: frozen, run: () => run(() => tree.setIcon(id, null)) }] : []),
    {
      label: node.cover ? "Trocar capa…" : "Adicionar capa…",
      icon: "image",
      disabled: frozen,
      run: options.openCoverPicker,
    },
    ...(node.cover
      ? [{ label: "Remover capa", icon: "image-off", disabled: frozen, run: () => run(() => tree.setCover(id, null)) }]
      : []),
    { separator: true },
    { label: "Largura total", icon: "move-horizontal", checked: node.fullWidth === true, run: () => display({ fullWidth: !node.fullWidth }) },
    { label: "Texto pequeno", icon: "a-arrow-down", checked: node.smallText === true, run: () => display({ smallText: !node.smallText }) },
    { separator: true },
    { label: "Fonte padrão", icon: "type", checked: !node.font, run: () => display({ font: null }) },
    { label: "Fonte com serifa", icon: "type", checked: node.font === "serif", run: () => display({ font: "serif" }) },
    { label: "Fonte mono", icon: "code", checked: node.font === "mono", run: () => display({ font: "mono" }) },
    { separator: true },
    { label: "Mostrar Criado em", icon: "clock", checked: shown("$created"), run: () => toggleSystem("$created") },
    { label: "Mostrar Editado em", icon: "rotate-ccw-clock", checked: shown("$edited"), run: () => toggleSystem("$edited") },
    ...(options.markdown
      ? [{ label: "Visão Markdown", icon: "code", checked: options.markdown.on, run: options.markdown.toggle } as MenuItem]
      : []),
    { separator: true },
    { label: "Bloquear edição", icon: "lock", checked: node.locked === true, run: () => display({ locked: !node.locked }) },
  ];
}
