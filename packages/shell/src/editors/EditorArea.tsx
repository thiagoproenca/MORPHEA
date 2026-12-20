import { formatKeybinding, type EditorInstance } from "@morphea/plugin-api";
import {
  DockviewReact,
  type DockviewApi,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  type IWatermarkPanelProps,
} from "dockview-react";
import { FileX, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactElement } from "react";
import { Metadata } from "../metadata/Metadata";
import { createLabel, MARKDOWN_VIEW_TYPES } from "../workbench/doc-types";
import { MarkdownView } from "./MarkdownView";
import { Icon, useServices, useTree, useUi, type OpenOptions, type WorkbenchServices } from "../workbench/services";
import { DocumentHeader } from "../header/DocumentHeader";
import { documentOptions, documentStyle } from "../header/DocumentOptions";
import { canImport, creatableTypes, pickAndImport } from "../assets/import";
import { CoverPicker } from "../header/CoverPicker";
import { IconPicker } from "../header/IconPicker";
import { ContextMenu } from "../workbench/ContextMenu";
import { ItemIcon } from "../header/ItemIcon";

export interface DocumentPanelParams {
  docId: string;
  /** Aba provisória, em itálico (Comportamentos: aba de pré-visualização). */
  preview?: boolean;
  /** Aberta pela Lixeira: pode mostrar um documento excluído, só para leitura. */
  fromTrash?: boolean;
}

const THEME: DockviewTheme = { name: "morphea", className: "dockview-theme-morphea" };

let panelCounter = 0;

/** Abre um documento numa aba (ou ativa a aba que já existe). */
export function openDocumentIn(services: WorkbenchServices, docId: string, options: OpenOptions = {}): void {
  const api = services.dock.api;
  const node = services.session.tree.get(docId);
  if (!api || !node || node.kind !== "document") return;
  const isDoc = (p: { params?: unknown }) => (p.params as DocumentPanelParams | undefined)?.docId === docId;
  // Prefere a aba do documento no grupo ativo; senão, qualquer aba dele.
  const existing = api.activeGroup?.panels.find(isDoc) ?? api.panels.find(isDoc);
  if (existing && !options.split) {
    existing.api.setActive();
    if (!options.preview && (existing.params as DocumentPanelParams | undefined)?.preview) {
      existing.api.updateParameters({ docId, preview: false });
    }
    if (!options.preview) services.editors.get(existing.id)?.instance.focus?.();
    return;
  }
  // A aba provisória anterior dá lugar à nova.
  if (options.preview) {
    const old = api.panels.find((p) => (p.params as DocumentPanelParams | undefined)?.preview);
    old?.api.close();
  }
  const reference = api.activePanel;
  // Cada aba tem id próprio: o mesmo documento pode estar aberto em dois grupos.
  api.addPanel({
    id: `doc:${docId}:${Date.now().toString(36)}${(panelCounter++).toString(36)}`,
    component: "document",
    tabComponent: "document",
    title: node.name,
    params: {
      docId,
      preview: options.preview === true,
      ...(options.fromTrash ? { fromTrash: true } : {}),
    } satisfies DocumentPanelParams,
    ...(options.split && reference ? { position: { referencePanel: reference.id, direction: "right" as const } } : {}),
  });
  // Em tela estreita, o painel lateral é uma gaveta: fecha ao abrir um documento.
  if (window.innerWidth < 900) services.ui.update({ sidebarVisible: false });
}

export function EditorArea(props: { onReady(api: DockviewApi): void }): ReactElement {
  const services = useServices();
  const tree = useTree();

  // Documento apagado de vez, ou que foi para a lixeira: a aba fecha. Só as
  // abas abertas pela própria Lixeira continuam, para ler o conteúdo.
  useEffect(() => {
    const api = services.dock.api;
    if (!api) return;
    for (const panel of [...api.panels]) {
      const params = panel.params as DocumentPanelParams | undefined;
      const docId = params?.docId;
      if (!docId) continue;
      if (!tree.nodes.has(docId) || (tree.trashed.has(docId) && !params.fromTrash)) panel.api.close();
    }
  }, [tree, services.dock.api]);

  const onReady = useCallback((event: DockviewReadyEvent) => props.onReady(event.api), [props.onReady]);

  return (
    <DockviewReact
      className="h-full"
      theme={THEME}
      components={{ document: DocumentPanel }}
      tabComponents={{ document: DocumentTab }}
      watermarkComponent={Watermark}
      onReady={onReady}
      singleTabMode="default"
    />
  );
}

function DocumentPanel(props: IDockviewPanelProps<DocumentPanelParams>): ReactElement {
  const services = useServices();
  const { session, host, editors, workspace } = services;
  const { docId } = props.params;
  const tree = useTree();
  const node = tree.nodes.get(docId);
  // Na lixeira, o documento só pode ser lido; restaurado, volta a ser editável.
  const trashed = tree.trashed.has(docId);
  // Bloqueado pelo menu Opções: só leitura até desbloquear (ADR-038).
  const locked = node?.locked === true;
  const readOnly = trashed || locked;
  const [iconPicker, setIconPicker] = useState<DOMRect | null>(null);
  const [coverPicker, setCoverPicker] = useState<DOMRect | null>(null);
  const [options, setOptions] = useState<{ x: number; y: number } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // `props.api.getParameters()` volta vazio dentro do painel no dockview 8:
  // os parâmetros atuais ficam aqui, atualizados a cada mudança.
  const params = useRef<DocumentPanelParams>(props.params);
  params.current = props.params;
  useEffect(() => {
    const d = props.api.onDidParametersChange((p) => {
      params.current = { ...params.current, ...(p as Partial<DocumentPanelParams>) };
    });
    return () => d.dispose();
  }, [props.api]);
  const [state, setState] = useState<"loading" | "ready" | "no-editor" | "error">("loading");
  const markdown = useUi((s) => s.markdownPanels.includes(props.api.id));
  const docType = node?.docType ?? "";
  const subscribe = useCallback((cb: () => void) => host.documentTypes.events.on("changed", cb), [host]);
  const type = useSyncExternalStore(subscribe, () => host.documentTypes.get(docType));

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !node) return;
    if (!type) {
      setState("no-editor");
      return;
    }
    let cancelled = false;
    let instance: EditorInstance | null = null;
    let release: (() => Promise<void>) | null = null;
    let unpin: (() => void) | null = null;
    setState("loading");
    session
      .openDocument(docId)
      .then((handle) => {
        if (cancelled) {
          void handle.release();
          return;
        }
        release = handle.release;
        instance = type.mount(container, {
          doc: handle.doc,
          node,
          readOnly,
          workspace,
          // Anexos (ADR-040): passar do limite ou falhar ao gravar avisa a pessoa.
          ...(services.assets.available
            ? {
                assets: {
                  upload: (file: File) =>
                    services.assets.upload(file).catch((error: unknown) => {
                      services.ui.toast(error instanceof Error ? error.message : "Não foi possível enviar o arquivo", "error");
                      throw error;
                    }),
                  url: (ref: string) => services.assets.url(ref),
                  download: (ref: string, name: string) =>
                    services.assets.download(ref, name).catch((error: unknown) => {
                      services.ui.toast(error instanceof Error ? error.message : "Não foi possível salvar a cópia", "error");
                    }),
                },
              }
            : {}),
        });
        editors.set(props.api.id, { node, docType, instance });
        // Editar fixa a aba provisória. Só conta mudança feita com o foco no
        // editor: o ajuste que um editor faz ao abrir um documento vazio, ou
        // uma mudança vinda de outra aba, não fixa nada.
        const pin = () => {
          const focused = container.contains(container.ownerDocument.activeElement);
          if (focused && params.current.preview) props.api.updateParameters({ docId, preview: false });
        };
        handle.doc.on("update", pin);
        // O índice de links acompanha o que se edita aqui.
        const unwatch = services.links.watch(docId, handle.doc);
        unpin = () => {
          handle.doc.off("update", pin);
          unwatch();
        };
        setState("ready");
        // Prévia (clique simples) deixa o foco onde estava, como no VS Code:
        // o Explorador continua respondendo às setas e ao Delete.
        if (props.api.isActive && !params.current.preview) instance.focus?.();
      })
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
      editors.delete(props.api.id);
      unpin?.();
      try {
        instance?.dispose();
      } finally {
        container.replaceChildren();
        void release?.();
      }
    };
    // O editor só é remontado se o documento ou o tipo mudarem; renomear não remonta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, type, session, readOnly]);

  if (!node) {
    return <Message icon={<FileX size={28} />} title="Documento excluído" />;
  }
  const canShowMarkdown = state === "ready" && MARKDOWN_VIEW_TYPES.has(docType) && type?.exporter?.extension === "md";
  const showMarkdown = canShowMarkdown && markdown;
  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-editor" style={documentStyle(node)}>
      {trashed && <TrashBanner docId={docId} />}
      <div className="absolute right-3 top-2 z-10 flex items-center gap-0.5">
        {locked && !trashed && (
          <button
            type="button"
            title="Edição bloqueada — clique para desbloquear"
            onClick={() => session.tree.setDisplay(docId, { locked: false })}
            className="flex h-7 items-center gap-1 rounded-control px-1.5 text-small text-faint hover:bg-hover hover:text-muted"
          >
            <Icon name="lock" size={14} />
            Bloqueado
          </button>
        )}
        {canShowMarkdown && (
          <button
            type="button"
            aria-pressed={showMarkdown}
            title={markdownTitle(services, showMarkdown)}
            aria-label="Visão Markdown"
            onClick={() => toggleMarkdownView(services, props.api.id)}
            className={`flex h-7 w-7 items-center justify-center rounded-control ${
              showMarkdown ? "bg-accent-subtle text-fg" : "text-faint hover:bg-hover hover:text-muted"
            }`}
          >
            <Icon name="code" size={16} />
          </button>
        )}
        {!trashed && (
          <button
            type="button"
            aria-label="Opções do documento"
            aria-haspopup="menu"
            title="Opções do documento"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setOptions({ x: r.right - 208, y: r.bottom + 4 });
            }}
            className="flex h-7 w-7 items-center justify-center rounded-control text-faint hover:bg-hover hover:text-muted"
          >
            <Icon name="ellipsis" size={16} />
          </button>
        )}
      </div>
      {options && (
        <ContextMenu
          x={options.x}
          y={options.y}
          onClose={() => setOptions(null)}
          items={documentOptions(services, node, {
            readOnly,
            openIconPicker: () => setIconPicker(new DOMRect(options.x, options.y, 0, 0)),
            openCoverPicker: () => setCoverPicker(new DOMRect(options.x, options.y, 208, 0)),
            ...(canShowMarkdown ? { markdown: { on: showMarkdown, toggle: () => toggleMarkdownView(services, props.api.id) } } : {}),
          })}
        />
      )}
      {coverPicker && (
        <CoverPicker
          anchor={coverPicker}
          canUpload={services.assets.available}
          onPick={(cover) => session.tree.setCover(docId, cover)}
          onUpload={(file) => {
            // Vira anexo do documento (ADR-040); passar do limite avisa e não muda nada.
            services.assets.upload(file).then(
              (ref) => session.tree.setCover(docId, ref),
              (error: unknown) => services.ui.toast(error instanceof Error ? error.message : "Não foi possível enviar a imagem", "error"),
            );
          }}
          onClose={() => setCoverPicker(null)}
        />
      )}
      {iconPicker && (
        <IconPicker
          anchor={iconPicker}
          hasIcon={node.icon !== undefined}
          onPick={(icon) => session.tree.setIcon(docId, icon)}
          onRemove={() => session.tree.setIcon(docId, null)}
          onClose={() => setIconPicker(null)}
        />
      )}
      {showMarkdown && <MarkdownView docId={docId} />}
      {/*
        Uma rolagem só para cabeçalho, propriedades e conteúdo: o título rola
        junto com o texto, como no Notion (ADR-038). O editor cresce com o
        conteúdo. Na visão Markdown ele continua montado, escondido: voltar não
        perde o cursor nem o histórico.
      */}
      <div className={showMarkdown ? "hidden" : "mo-doc-scroll min-h-0 flex-1 overflow-y-auto"}>
        <div className="flex min-h-full flex-col">
          {state !== "error" && (
            <DocumentHeader
              docId={docId}
              fallbackIcon={type?.icon ?? "file"}
              readOnly={readOnly}
              onLeave={() => editors.get(props.api.id)?.instance.focus?.()}
              onOpenIconPicker={setIconPicker}
              onOpenCoverPicker={setCoverPicker}
            />
          )}
          {type && state !== "error" && <Metadata docId={docId} readOnly={readOnly} />}
          <div ref={containerRef} className="mo-doc-content flex flex-1 flex-col" />
        </div>
      </div>
      {state === "no-editor" && (
        <Message
          icon={<Icon name="puzzle" size={28} />}
          title={`Nenhum editor para o tipo “${docType}”`}
          detail="Ative o plugin que cria este tipo de documento. O conteúdo continua guardado."
        />
      )}
      {state === "error" && <Message icon={<FileX size={28} />} title="Não foi possível abrir este documento" detail="O arquivo do documento pode estar corrompido. Ele não foi alterado." />}
    </div>
  );
}

/** Faixa no topo de um documento aberto pela Lixeira. */
function markdownTitle(services: WorkbenchServices, on: boolean): string {
  const key = services.keybindings().keybindingFor("editor.toggleMarkdown");
  const label = on ? "Voltar à página" : "Ver Markdown";
  return key ? `${label} (${formatKeybinding(key, services.isMac)})` : label;
}

/** Liga e desliga a visão Markdown de uma aba (ADR-037). */
export function toggleMarkdownView(services: WorkbenchServices, panelId: string): void {
  services.ui.update((s) => ({
    markdownPanels: s.markdownPanels.includes(panelId)
      ? s.markdownPanels.filter((id) => id !== panelId)
      : [...s.markdownPanels, panelId],
  }));
}

function TrashBanner({ docId }: { docId: string }): ReactElement {
  const { session, ui } = useServices();
  const restore = () => {
    const root = session.tree.trashRootOf(docId);
    if (!root) return;
    try {
      session.tree.restore(root.id);
      ui.toast(root.id === docId ? "Documento restaurado" : `“${root.name}” foi restaurado, com este documento`);
    } catch (error) {
      ui.toast(error instanceof Error ? error.message : "Não foi possível restaurar", "error");
    }
  };
  return (
    <div role="status" className="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-2 text-muted">
      <Icon name="trash" size={16} className="shrink-0" />
      <span className="flex-1">Este documento está na lixeira. Só é possível ler; restaure para editar.</span>
      <button
        type="button"
        onClick={restore}
        className="shrink-0 rounded-control px-2 py-1 font-medium text-accent hover:bg-hover"
      >
        Restaurar
      </button>
    </div>
  );
}

function Message(props: { icon: ReactElement; title: string; detail?: string }): ReactElement {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-muted">
      <span className="text-faint">{props.icon}</span>
      <p className="font-medium text-fg">{props.title}</p>
      {props.detail && <p className="max-w-sm">{props.detail}</p>}
    </div>
  );
}

function DocumentTab(props: IDockviewPanelHeaderProps<DocumentPanelParams>): ReactElement {
  const { host } = useServices();
  const tree = useTree();
  const node = tree.nodes.get(props.params.docId);
  const [preview, setPreview] = useState(props.params.preview === true);
  useEffect(() => {
    const d = props.api.onDidParametersChange((p) => setPreview((p as DocumentPanelParams).preview === true));
    return () => d.dispose();
  }, [props.api]);
  const icon = host.documentTypes.get(node?.docType ?? "")?.icon ?? "file";
  return (
    <div
      className="group flex h-full items-center gap-1.5 pl-3 pr-1.5"
      data-preview={preview ? "true" : undefined}
      onDoubleClick={() => props.api.updateParameters({ docId: props.params.docId, preview: false })}
      onAuxClick={(e) => {
        if (e.button === 1) props.api.close();
      }}
      title={node?.name}
    >
      <ItemIcon icon={node?.icon} fallback={icon} size={14} className="text-muted" />
      <span className={`max-w-48 truncate ${preview ? "italic" : ""}`}>{node?.name ?? "Excluído"}</span>
      <button
        type="button"
        aria-label="Fechar aba"
        onClick={(e) => {
          e.stopPropagation();
          props.api.close();
        }}
        className="flex h-5 w-5 items-center justify-center rounded-control text-faint opacity-0 hover:bg-hover hover:text-fg group-hover:opacity-100 mo-tab-close"
      >
        <X size={13} />
      </button>
    </div>
  );
}

/** Aba vazia: atalhos para criar documentos e abrir rápido, como no VS Code e no Obsidian. */
function Watermark(_props: IWatermarkPanelProps): ReactElement {
  const services = useServices();
  const { host, session, isMac } = services;
  const types = creatableTypes(host);
  const keys = services.keybindings();
  const shortcut = (id: string) => {
    const k = keys.keybindingFor(id);
    return k ? formatKeybinding(k, isMac) : "";
  };
  const create = (docType: string, _title: string) => {
    const node = session.tree.createDocument({ name: "Sem título", docType });
    services.openDocument(node.id);
  };
  return (
    <div className="flex h-full items-center justify-center bg-editor p-6">
      <div className="flex w-72 flex-col gap-1 text-muted">
        <p className="mb-3 text-center text-title font-semibold tracking-wide text-faint">MORPHÈA</p>
        {types.map((t) => (
          <WatermarkAction key={t.id} icon={t.icon} label={createLabel(t)} onClick={() => create(t.id, t.title)} />
        ))}
        {canImport(host) && (
          <WatermarkAction icon="file-up" label="Importar arquivo" onClick={() => pickAndImport(services, null)} />
        )}
        <WatermarkAction icon="search" label="Abrir documento" hint={shortcut("workbench.quickOpen")} onClick={() => void host.executeCommand("workbench.quickOpen")} />
        <WatermarkAction icon="command" label="Paleta de comandos" hint={shortcut("workbench.commandPalette")} onClick={() => void host.executeCommand("workbench.commandPalette")} />
      </div>
    </div>
  );
}

function WatermarkAction(props: { icon: string; label: string; hint?: string; onClick(): void }): ReactElement {
  return (
    <button type="button" onClick={props.onClick} className="flex h-8 items-center gap-2 rounded-control px-2 text-left hover:bg-hover hover:text-fg">
      <Icon name={props.icon} />
      <span className="flex-1">{props.label}</span>
      {props.hint && <kbd className="font-ui text-small text-faint">{props.hint}</kbd>}
    </button>
  );
}
