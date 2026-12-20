import { parseIcon, type TreeNode } from "@morphea/core";
import type { ReactElement } from "react";
import { Icon } from "../workbench/services";

/**
 * Ícone de um item da árvore (ADR-038): o que a pessoa escolheu, ou o
 * `fallback` (o ícone do tipo de documento, da pasta ou do projeto).
 */
export function ItemIcon(props: {
  icon: TreeNode["icon"];
  fallback: string;
  size?: number;
  className?: string;
}): ReactElement {
  const size = props.size ?? 16;
  const parsed = parseIcon(props.icon);
  if (parsed?.kind === "emoji") {
    return (
      <span
        aria-hidden
        className={`inline-flex shrink-0 items-center justify-center leading-none ${props.className ?? ""}`}
        style={{ width: size, height: size, fontSize: Math.round(size * 0.9) }}
      >
        {parsed.value}
      </span>
    );
  }
  return <Icon name={parsed?.value ?? props.fallback} size={size} className={`shrink-0 ${props.className ?? ""}`} />;
}
