import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MiniMarkdown } from "./mini-markdown";

const rendu = (t: string) => renderToStaticMarkup(createElement(MiniMarkdown, { texte: t }));

describe("MiniMarkdown (réponses de l'assistant)", () => {
  it("titres, gras, listes, code, tableau", () => {
    const h = rendu("## Titre\n\nUn **gras** et `code`.\n\n- un\n- deux\n\n1. a\n2. b\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n```\nx = 1\n```");
    expect(h).toContain("<strong>gras</strong>");
    expect(h).toContain("<ul");
    expect(h).toContain("<ol");
    expect(h).toContain("<table");
    expect(h).toContain("<pre");
  });
  it("aucun HTML injecté : une balise reste du texte", () => {
    const h = rendu('<img src=x onerror="alert(1)"> <script>alert(1)</script>');
    expect(h).not.toContain("<img");
    expect(h).not.toContain("<script");
    expect(h).toContain("&lt;script&gt;");
  });
  it("ligne commençant par « | » sans tableau : pas de boucle infinie", () => {
    expect(rendu("| texte seul\nsuite")).toContain("texte seul");
  });
});
