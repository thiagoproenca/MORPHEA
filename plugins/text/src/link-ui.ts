import type { DocumentSummary, EditorContext, IndexedBlock } from "@morphea/plugin-api";
import { linkAt, openLinkQuery, tagAt } from "./links";

const MAX_CHOICES = 8;

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLocaleLowerCase("pt-BR").trim();
}

/** Documentos para o menu `[[`: quem começa com o texto vem antes; sem o próprio. */
/** Uma opção do menu `[[`: o que aparece e o que entra no texto. */
export interface LinkChoice {
  readonly label: string;
  readonly detail: string;
  /** O link inteiro, como `[[Nome]]` ou `[[Nome#Título]]`. */
  readonly insert: string;
}

export function textLinkChoices(
  documents: readonly DocumentSummary[],
  query: string,
  self: string,
  headingsOf: (id: string) => readonly string[] = () => [],
  blocksOf: (id: string) => readonly IndexedBlock[] = () => [],
): LinkChoice[] {
  // "Nome#Tít": títulos daquele documento; "#Tít": desta Nota (API 0.2.5).
  const hash = query.indexOf("#");
  if (hash >= 0) {
    const docPart = fold(query.slice(0, hash));
    const wanted = fold(query.slice(hash + 1));
    const target =
      docPart === ""
        ? undefined
        : (documents.find((d) => fold(d.name) === docPart) ??
          documents.find((d) => d.aliases?.some((a) => fold(a) === docPart)) ??
          documents.find((d) => fold(d.name).startsWith(docPart)));
    if (docPart !== "" && !target) return [];
    const here = !target || target.id === self;
    // "Nome#^texto": blocos de uma Página, pelo texto (ADR-046). A Nota não tem blocos com ID.
    const after = query.slice(hash + 1).trimStart();
    if (after.startsWith("^")) {
      const words = fold(after.slice(1));
      return blocksOf(target?.id ?? self)
        .filter((b) => fold(b.text).includes(words))
        .slice(0, MAX_CHOICES)
        .map((b) => {
          const text = b.text.length > 48 ? `${b.text.slice(0, 48).trimEnd()}…` : b.text;
          return {
            label: here ? `“${text}”` : `${target.name} › “${text}”`,
            detail: "Bloco",
            insert: `[[${here ? "" : target.name}#^${b.id}]]`,
          };
        });
    }
    return headingsOf(target?.id ?? self)
      .filter((h) => fold(h).includes(wanted))
      .slice(0, MAX_CHOICES)
      .map((h) => ({
        label: here ? h : `${target.name} › ${h}`,
        detail: here ? "Título desta nota" : "Título",
        insert: `[[${here ? "" : target.name}#${h}]]`,
      }));
  }
  const q = fold(query);
  const found: { d: DocumentSummary; at: number; via?: string }[] = [];
  for (const d of documents) {
    if (d.id === self) continue;
    const at = fold(d.name).indexOf(q);
    if (at >= 0) found.push({ d, at });
    // Apelidos (ADR-047): o link vai pelo nome e mostra o apelido, como no Obsidian.
    else if (q !== "") {
      for (const via of d.aliases ?? []) {
        const a = fold(via).indexOf(q);
        if (a >= 0) found.push({ d, at: a, via });
      }
    }
  }
  return found
    .sort(
      (a, b) =>
        (a.at === 0 ? 0 : 1) - (b.at === 0 ? 0 : 1) ||
        (a.via ? 1 : 0) - (b.via ? 1 : 0) ||
        (a.via ?? a.d.name).localeCompare(b.via ?? b.d.name, "pt-BR"),
    )
    .slice(0, MAX_CHOICES)
    .map((x) =>
      x.via
        ? { label: x.via, detail: `Apelido de “${x.d.name}”`, insert: `[[${x.d.name}|${x.via}]]` }
        : { label: x.d.name, detail: x.d.path || "Raiz do Space", insert: `[[${x.d.name}]]` },
    );
}

const MIRRORED = [
  "boxSizing",
  "width",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderLeftWidth",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "tabSize",
] as const;

/** Onde está o cursor dentro da caixa de texto, em pixels (técnica do espelho). */
export function caretPoint(area: HTMLTextAreaElement, index: number): { top: number; left: number; height: number } {
  const doc = area.ownerDocument;
  const mirror = doc.createElement("div");
  const style = getComputedStyle(area);
  for (const key of MIRRORED) mirror.style[key] = style[key];
  Object.assign(mirror.style, {
    position: "absolute",
    visibility: "hidden",
    whiteSpace: "pre-wrap",
    overflowWrap: "break-word",
    top: "0",
    left: "-9999px",
  });
  mirror.textContent = area.value.slice(0, index);
  const marker = doc.createElement("span");
  marker.textContent = "\u200b";
  mirror.appendChild(marker);
  doc.body.appendChild(mirror);
  const point = { top: marker.offsetTop - area.scrollTop, left: marker.offsetLeft, height: marker.offsetHeight };
  mirror.remove();
  return point;
}

const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
const MOD_CLICK = isMac ? "⌘+clique" : "Ctrl+clique";

/**
 * Wikilinks na Nota de texto puro: a etiqueta com o alvo do link sob o
 * cursor (e o lembrete do atalho), Ctrl+clique e Ctrl+Enter para seguir, e o
 * menu de sugestões ao digitar `[[`. Retorna a função que desfaz tudo.
 */
export function attachLinkUi(area: HTMLTextAreaElement, wrapper: HTMLElement, context: EditorContext): () => void {
  const doc = area.ownerDocument;
  const { workspace, node } = context;

  // Etiqueta no canto: aparece com o cursor dentro de um link.
  const hint = doc.createElement("div");
  hint.setAttribute("role", "status");
  hint.className = "mo-text-link-hint";
  Object.assign(hint.style, {
    position: "absolute",
    right: "var(--mo-space-4)",
    bottom: "var(--mo-space-4)",
    maxWidth: "min(28rem, calc(100% - 2 * var(--mo-space-4)))",
    padding: "var(--mo-space-1) var(--mo-space-3)",
    borderRadius: "var(--mo-radius-control)",
    background: "var(--mo-bg-elevated)",
    border: "1px solid var(--mo-border)",
    boxShadow: "var(--mo-shadow-floating)",
    color: "var(--mo-text-muted)",
    fontFamily: "var(--mo-font-ui)",
    fontSize: "var(--mo-font-size-small, 12px)",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    pointerEvents: "none",
    display: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  wrapper.appendChild(hint);

  const showHint = () => {
    const link = area.selectionStart === area.selectionEnd ? linkAt(area.value, area.selectionStart) : undefined;
    const tag =
      !link && area.selectionStart === area.selectionEnd && workspace.searchTag
        ? tagAt(area.value, area.selectionStart)
        : undefined;
    if (tag) {
      hint.textContent = `Ver os documentos com #${tag} — ${MOD_CLICK} ou ${isMac ? "⌘" : "Ctrl"}+Enter`;
      hint.dataset.status = "ok";
      hint.style.display = "block";
      return;
    }
    if (!link) {
      hint.style.display = "none";
      return;
    }
    // `[[#Título]]`: um título desta Nota.
    const here = link.name === "" && !!link.heading;
    const resolved = here ? { status: "ok" as const, name: "" } : workspace.resolveLink({ name: link.name });
    const shown = here ? (link.heading ?? "") : link.heading ? `${resolved.name || link.name} › ${link.heading}` : resolved.name;
    const what = here
      ? `Ir para “${shown}”`
      : resolved.status === "ok"
        ? `Abrir “${shown}”`
        : resolved.status === "trashed"
          ? `“${resolved.name}” está na lixeira`
          : `“${link.name}” ainda não existe · criar`;
    hint.textContent = `${what} — ${MOD_CLICK} ou ${isMac ? "⌘" : "Ctrl"}+Enter`;
    hint.dataset.status = resolved.status;
    hint.style.display = "block";
  };

  const follow = (at: number): boolean => {
    // `#tag` (ADR-048): abre a busca pelos documentos com ela.
    const tag = tagAt(area.value, at);
    if (tag) {
      workspace.searchTag?.(tag);
      return Boolean(workspace.searchTag);
    }
    const link = linkAt(area.value, at);
    if (!link) return false;
    void workspace.followLink({ name: link.name, ...(link.heading ? { heading: link.heading } : {}) }, node);
    return true;
  };

  // Menu `[[`.
  const menu = doc.createElement("ul");
  menu.setAttribute("role", "listbox");
  menu.setAttribute("aria-label", "Documentos para o link");
  menu.className = "mo-text-link-menu";
  Object.assign(menu.style, {
    position: "absolute",
    zIndex: "10",
    minWidth: "16rem",
    maxWidth: "24rem",
    margin: "0",
    padding: "var(--mo-space-1)",
    listStyle: "none",
    background: "var(--mo-bg-elevated)",
    border: "1px solid var(--mo-border)",
    borderRadius: "var(--mo-radius-floating)",
    boxShadow: "var(--mo-shadow-floating)",
    fontFamily: "var(--mo-font-ui)",
    display: "none",
  } satisfies Partial<CSSStyleDeclaration>);
  wrapper.appendChild(menu);
  let choices: LinkChoice[] = [];
  let active = 0;
  let open: { start: number; query: string } | undefined;

  const closeMenu = () => {
    open = undefined;
    menu.style.display = "none";
  };

  const accept = (choice: LinkChoice | undefined) => {
    if (!open || !choice) return;
    const end = area.selectionStart;
    area.setRangeText(choice.insert, open.start, end, "end");
    closeMenu();
    area.dispatchEvent(new Event("input", { bubbles: true }));
    showHint();
  };

  const renderMenu = () => {
    menu.replaceChildren(
      ...choices.map((choice, i) => {
        const item = doc.createElement("li");
        item.setAttribute("role", "option");
        item.setAttribute("aria-selected", String(i === active));
        Object.assign(item.style, {
          padding: "var(--mo-space-1) var(--mo-space-2)",
          borderRadius: "var(--mo-radius-control)",
          cursor: "pointer",
          background: i === active ? "var(--mo-bg-active)" : "transparent",
          color: "var(--mo-text)",
        } satisfies Partial<CSSStyleDeclaration>);
        const name = doc.createElement("div");
        name.textContent = choice.label;
        const path = doc.createElement("div");
        path.textContent = choice.detail;
        Object.assign(path.style, { color: "var(--mo-text-faint)", fontSize: "var(--mo-font-size-small, 12px)" });
        item.append(name, path);
        item.addEventListener("mousedown", (e) => {
          e.preventDefault();
          accept(choice);
        });
        return item;
      }),
    );
  };

  const updateMenu = () => {
    if (area.readOnly || area.selectionStart !== area.selectionEnd) return closeMenu();
    open = openLinkQuery(area.value, area.selectionStart);
    if (!open) return closeMenu();
    choices = textLinkChoices(
      workspace.documents(),
      open.query,
      node.id,
      (id) => workspace.headingsOf?.(id) ?? [],
      (id) => workspace.blocksOf?.(id) ?? [],
    );
    if (choices.length === 0) return closeMenu();
    active = Math.min(active, choices.length - 1);
    renderMenu();
    const caret = caretPoint(area, area.selectionStart);
    menu.style.top = `${area.offsetTop + caret.top + caret.height + 4}px`;
    menu.style.left = `${Math.max(0, Math.min(caret.left, area.clientWidth - 256))}px`;
    menu.style.display = "block";
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (open && menu.style.display !== "none") {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        active = (active + (event.key === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
        renderMenu();
      } else if (event.key === "Enter" || event.key === "Tab") {
        accept(choices[active]);
      } else if (event.key === "Escape") {
        closeMenu();
      } else return;
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && follow(area.selectionStart)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  const onClick = (event: MouseEvent) => {
    if ((event.ctrlKey || event.metaKey) && follow(area.selectionStart)) event.preventDefault();
  };
  const onCaret = () => showHint();
  const onInput = () => {
    active = 0;
    updateMenu();
    showHint();
  };
  const onBlur = () => {
    closeMenu();
    hint.style.display = "none";
  };

  // Na captura: o menu responde às setas e ao Enter antes do resto do editor.
  area.addEventListener("keydown", onKeyDown, true);
  area.addEventListener("click", onClick);
  area.addEventListener("keyup", onCaret);
  area.addEventListener("mouseup", onCaret);
  area.addEventListener("focus", onCaret);
  area.addEventListener("input", onInput);
  area.addEventListener("blur", onBlur);
  const stopDocs = workspace.onDocumentsChange(() => showHint());
  return () => {
    area.removeEventListener("keydown", onKeyDown, true);
    area.removeEventListener("click", onClick);
    area.removeEventListener("keyup", onCaret);
    area.removeEventListener("mouseup", onCaret);
    area.removeEventListener("focus", onCaret);
    area.removeEventListener("input", onInput);
    area.removeEventListener("blur", onBlur);
    stopDocs();
    hint.remove();
    menu.remove();
  };
}
