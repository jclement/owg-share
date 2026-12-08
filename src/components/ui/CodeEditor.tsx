import { useRef, useEffect } from "react";
import { EditorView, placeholder as placeholderExt } from "@codemirror/view";
import { EditorState, Compartment, type Extension } from "@codemirror/state";
import { basicSetup } from "codemirror";
import { oneDark } from "@codemirror/theme-one-dark";
import { markdown } from "@codemirror/lang-markdown";
import { javascript } from "@codemirror/lang-javascript";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { json } from "@codemirror/lang-json";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { rust } from "@codemirror/lang-rust";
import { go } from "@codemirror/lang-go";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { php } from "@codemirror/lang-php";
import { StreamLanguage } from "@codemirror/language";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { useTheme } from "../ThemeProvider";

function getLanguageExtension(lang: string) {
  const map: Record<string, () => Extension> = {
    markdown, javascript, typescript: () => javascript({ typescript: true }),
    jsx: () => javascript({ jsx: true }), tsx: () => javascript({ jsx: true, typescript: true }),
    python, html, css, json, sql, xml, rust, go, java, c: cpp, cpp, csharp: cpp, php,
    elixir: () => StreamLanguage.define(ruby),
  };
  return map[lang]?.() ?? null;
}

interface CodeEditorProps {
  value: string;
  onChange: (value: string) => void;
  language?: string;
  placeholder?: string;
  minHeight?: string;
}

export function CodeEditor({ value, onChange, language = "", placeholder = "", minHeight = "300px" }: CodeEditorProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const themeRef = useRef(new Compartment());
  const { resolved } = useTheme();
  const resolvedRef = useRef(resolved);

  // Create editor on mount
  useEffect(() => {
    if (!containerRef.current) return;

    const extensions = [
      basicSetup,
      themeRef.current.of(resolvedRef.current === "dark" ? oneDark : []),
      EditorView.lineWrapping,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          onChangeRef.current(update.state.doc.toString());
        }
      }),
      EditorView.theme({
        "&": { minHeight, fontSize: "13.5px" },
        ".cm-scroller": { overflow: "auto" },
        ".cm-content": { fontFamily: "var(--font-mono)" },
      }),
    ];

    if (placeholder) {
      extensions.push(placeholderExt(placeholder));
    }

    const langExt = getLanguageExtension(language);
    if (langExt) extensions.push(langExt);

    const state = EditorState.create({ doc: value, extensions });
    const view = new EditorView({ state, parent: containerRef.current });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Only create once on mount - language changes recreate via key prop from parent
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Follow the app's light or dark theme.
  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeRef.current.reconfigure(resolved === "dark" ? oneDark : []) });
  }, [resolved]);

  // Sync external value changes (but not from typing)
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentValue = view.state.doc.toString();
    if (value !== currentValue) {
      view.dispatch({
        changes: { from: 0, to: currentValue.length, insert: value },
      });
    }
  }, [value]);

  return (
    <div
      ref={containerRef}
      className="rounded-[10px] border border-line overflow-hidden bg-bg [&_.cm-editor]:!outline-none [&_.cm-focused]:!outline-none focus-within:border-accent transition-colors"
    />
  );
}
