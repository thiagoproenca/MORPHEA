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
import { createLabel } from "../workbench/doc-types";
import { Icon, useServices, useTree, type OpenOptions, type WorkbenchServices } from "../workbench/services";

export interface DocumentPanelParams {
  docId: string;
  /** Aba provisória, em itálico (Comportamentos: aba de pré-visualização). */
  preview?: boolean;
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
    params: { docId, preview: options.preview === true } satisfies DocumentPanelParams,
    ...(options.split && reference ? { position: { referencePanel: reference.id, direction: "right" as const } } : {}),
  });
  // Em tela estreita, o painel lateral é uma gaveta: fecha ao abrir um documento.
  if (window.innerWidth < 900) services.ui.update({ sidebarVisible: false });
}

export function EditorArea(props: { onReady(api: DockviewApi): void }): ReactElement {
  const services = useServices();
  const tree = useTree();

  // Documento excluído ou na lixeira: a aba dele fecha.
  useEffect(() => {
    const api = services.dock.api;
    if (!api) return;
    for (const panel of [...api.panels]) {
      const docId = (panel.params as DocumentPanelParams | undefined)?.docId;
      if (docId && (!tree.nodes.has(docId) || tree.trashed.has(docId))) panel.api.close();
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
        instance = type.mount(container, { doc: handle.doc, node, readOnly: false, workspace });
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
  }, [docId, type, session]);

  if (!node) {
    return <Message icon={<FileX size={28} />} title="Documento excluído" />;
  }
  return (
    <div className="relative h-full overflow-hidden bg-editor">
      <div ref={containerRef} className="h-full" />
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
      <Icon name={icon} size={14} className="shrink-0 text-muted" />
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
  const types = host.documentTypes.all();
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
