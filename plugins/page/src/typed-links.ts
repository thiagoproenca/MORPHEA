import { createExtension } from "@blocknote/core";
import { Plugin, PluginKey } from "prosemirror-state";
import type { DocumentSummary } from "@morphea/plugin-api";
import { WIKILINK_TYPE } from "./keys";
import { fold } from "./link-menu";
import { parseWebUrl } from "./providers";

/**
 * `[[Nome#Título|texto]]` ou `![[Nome]]` digitado até fechar os colchetes. O
 * menu do `[[` continua sendo o caminho mais rápido; isto cobre quem digita o
 * nome inteiro, como no Obsidian, onde o texto já é o link. `\ufffc` é como o
 * editor vê um link já pronto: não atravessa um.
 */
export const TYPED_LINK = /(!?)\[\[([^[\]\n\ufffc]+)\]\]$/;

/**
 * `[texto](https://…)` ou `![](https://…)` digitado até fechar o parêntese:
 * o jeito do Markdown (e do Obsidian) de ligar ou embutir um site.
 */
export const TYPED_WEB_LINK = /(!?)\[([^[\]\n\ufffc]*)\]\(([^()\s\ufffc]+)\)$/;

export interface TypedLink {
  readonly embed: boolean;
  readonly target: string;
  readonly name: string;
  readonly heading: string;
  readonly alias: string;
  /** Endereço da web (`https://…`): um site, não um documento (ADR-042). */
  readonly web?: string;
}

/**
 * Um endereço da web escrito por inteiro, com `http://` ou `https://`. Sem o
 * esquema não conta: `[[foto.png]]` e `[[Aula 1.2]]` são nomes de documento.
 */
export function webAddress(text: string): string | null {
  const t = text.trim();
  if (!/^https?:\/\//i.test(t)) return null;
  return parseWebUrl(t)?.href ?? null;
}

/** `[texto](https://…)` e `![](https://…)`; `null` se não for um endereço da web. */
export function readTypedWebLink(match: RegExpMatchArray): TypedLink | null {
  const web = webAddress(match[3] ?? "");
  if (!web) return null;
  return { embed: match[1] === "!", target: "", name: "", heading: "", alias: (match[2] ?? "").trim(), web };
}

/**
 * Lê o que veio entre os colchetes e acha o documento pelo nome (sem acento
 * nem maiúsculas; com caminho, pelo último trecho). Sem documento, o link fica
 * pendente como o "Link para …" do menu: clicar nele cria a página.
 * `null` quando não há nada a ligar (`[[ ]]`, `[[|texto]]`).
 */
export function readTypedLink(
  match: RegExpMatchArray,
  documents: readonly DocumentSummary[],
  self: string,
  headingsOf: (id: string) => readonly string[] = () => [],
): TypedLink | null {
  const embed = match[1] === "!";
  const inner = match[2] ?? "";
  const bar = inner.indexOf("|");
  const ref = (bar >= 0 ? inner.slice(0, bar) : inner).trim();
  const alias = bar >= 0 ? inner.slice(bar + 1).trim() : "";
  // `[[https://…]]`: um site, não uma página com esse nome (o `#` do endereço não é título).
  const web = webAddress(ref);
  if (web) return { embed, target: "", name: "", heading: "", alias, web };
  const hash = ref.indexOf("#");
  const rawName = (hash >= 0 ? ref.slice(0, hash) : ref).trim();
  const typed = hash >= 0 ? ref.slice(hash + 1).trim() : "";
  if (!rawName && !typed) return null;
  // O título como está escrito no documento (digitado sem acento ou em minúsculas).
  const canonical = (id: string) =>
    typed.startsWith("^") ? typed : (headingsOf(id).find((h) => fold(h) === fold(typed)) ?? typed);
  // `[[#Título]]`: um título desta página (embutir a si mesma não existe).
  if (!rawName) return embed ? null : { embed, target: "", name: "", heading: canonical(self), alias };
  const name = rawName.split("/").pop()?.trim() || rawName;
  const wanted = fold(name);
  // Pelo nome; senão, por um apelido (ADR-047), e o link mostra o apelido digitado.
  const byName = documents.find((d) => fold(d.name) === wanted);
  const byAlias = byName ? undefined : documents.find((d) => d.aliases?.some((a) => fold(a) === wanted));
  const found = byName ?? byAlias;
  if (found && embed && found.id === self) return null;
  const shown = alias || (byAlias && !embed ? name : "");
  return {
    embed,
    target: found?.id ?? "",
    name: found?.name ?? name,
    heading: found ? canonical(found.id) : typed,
    alias: shown,
  };
}

/**
 * Ao digitar o `]` que fecha `[[...]]`, o texto vira o link (ou o embed).
 * É um plugin do ProseMirror à parte, e não uma regra de digitação do
 * BlockNote: as regras de uma extensão nova tomariam o lugar das do editor
 * (`# ` deixaria de virar título). Como elas, só reage ao que se digita:
 * desfazer volta ao texto e ele fica.
 */
export function typedLinks(options: {
  documents(): readonly DocumentSummary[];
  self(): string;
  headingsOf(id: string): readonly string[];
  /** O editor vem sem o esquema da Página: quem recebe sabe qual é. Um site vem com `web`. */
  embed(editor: unknown, link: TypedLink): void;
}) {
  return createExtension(({ editor }) => ({
    key: "morphea-typed-links",
    prosemirrorPlugins: [
      new Plugin({
        key: new PluginKey("morphea-typed-links"),
        props: {
          handleTextInput(view, from, to, text) {
            const closing = text.endsWith("]") ? "]" : text.endsWith(")") ? ")" : "";
            if (!closing || view.composing) return false;
            const $from = view.state.doc.resolve(from);
            if ($from.parent.type.spec.code) return false;
            const before =
              $from.parent.textBetween(Math.max(0, $from.parentOffset - 2000), $from.parentOffset, undefined, "\ufffc") + text;
            const match = before.match(closing === "]" ? TYPED_LINK : TYPED_WEB_LINK);
            if (!match) return false;
            const link =
              closing === "]"
                ? readTypedLink(match, options.documents(), options.self(), (id) => options.headingsOf(id))
                : readTypedWebLink(match);
            if (!link) return false;
            const start = from - (match[0].length - text.length);
            if (start < $from.start()) return false;
            if (link.embed) {
              // O embed é um bloco: o texto sai daqui e o bloco entra logo depois.
              view.dispatch(view.state.tr.delete(start, to));
              queueMicrotask(() => options.embed(editor, link));
              return true;
            }
            if (link.web) {
              // Link para um site: o texto (ou o endereço) com o link, como colar um endereço.
              const mark = view.state.schema.marks.link;
              if (!mark) return false;
              const label = view.state.schema.text(link.alias || link.web, [mark.create({ href: link.web })]);
              view.dispatch(view.state.tr.replaceWith(start, to, label).removeStoredMark(mark).scrollIntoView());
              return true;
            }
            const type = view.state.schema.nodes[WIKILINK_TYPE];
            if (!type) return false;
            const node = type.create({ target: link.target, name: link.name, alias: link.alias, heading: link.heading });
            view.dispatch(view.state.tr.replaceWith(start, to, node).scrollIntoView());
            return true;
          },
        },
      }),
    ],
  }))();
}
