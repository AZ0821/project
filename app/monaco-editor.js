/* ═══════════════════════════════════════════════════════
   Monaco 集成层
   - 注册 RPA DSL 语言（高亮 / 补全 / 悬停）
   - 提供与 AST 双向联动的桥接 API
   ═══════════════════════════════════════════════════════ */

(function (global) {
  "use strict";

  const LANG_ID = "rpa-dsl";
  const THEME_ID = "rpa-dark";

  let editor = null;
  let monacoRef = null;
  let changeListener = null;
  let externalSet = false; // 程序化 set 时抑制 onDidChange
  let onContentCb = null;
  let bpDecorations = [];
  let bpLines = [];
  let debugDecorations = [];

  // ── 语法高亮 ─────────────────────────────────────────
  function registerLanguage(monaco) {
    monaco.languages.register({ id: LANG_ID });

    monaco.languages.setLanguageConfiguration(LANG_ID, {
      comments: { lineComment: "#" },
      brackets: [
        ["{", "}"],
        ["(", ")"],
      ],
      autoClosingPairs: [
        { open: "{", close: "}" },
        { open: "(", close: ")" },
        { open: '"', close: '"' },
      ],
      surroundingPairs: [
        { open: "{", close: "}" },
        { open: "(", close: ")" },
        { open: '"', close: '"' },
      ],
      indentationRules: {
        increaseIndentPattern: /\{\s*$/,
        decreaseIndentPattern: /^\s*\}/,
      },
    });

    monaco.languages.setMonarchTokensProvider(LANG_ID, {
      defaultToken: "",
      tokenPostfix: ".rpa",
      ignoreCase: false,

      keywords: ["step", "if", "loop", "try", "catch", "finally", "break", "as", "true", "false"],
      typeKeywords: ["for", "while", "forEach", "doWhile"],
      controlKeywords: ["if", "loop", "try", "catch", "finally", "break"],

      tokenizer: {
        root: [
          [/#.*$/, "comment"],
          [/"([^"\\]|\\.)*$/, "string.invalid"],
          [/"/, { token: "string.quote", bracket: "@open", next: "@string" }],
          [/\{/, { token: "delimiter.bracket", bracket: "@open", next: "@block" }],
          [/\}/, { token: "delimiter.bracket", bracket: "@close" }],
          [
            /[a-zA-Z_]\w*/,
            {
              cases: {
                "@keywords": "keyword",
                "@typeKeywords": "type",
                "true|false": "number",
                "@default": "identifier",
              },
            },
          ],
          [/\d+(\.\d+)?/, "number"],
          [/[=><!~?:&|+\-*/^%]+/, "operator"],
          [/[(),\[\]]/, "delimiter"],
        ],
        string: [
          [/[^\\"]+/, "string"],
          [/\\./, "string.escape.invalid"],
          [/"/, { token: "string.quote", bracket: "@close", next: "@pop" }],
        ],
        block: [
          [/#.*$/, "comment"],
          [/"([^"\\]|\\.)*$/, "string.invalid"],
          [/"/, { token: "string.quote", bracket: "@open", next: "@string" }],
          [/\{/, { token: "delimiter.bracket", bracket: "@open", next: "@block" }],
          [/\}/, { token: "delimiter.bracket", bracket: "@close", next: "@pop" }],
          [
            /[a-zA-Z_]\w*/,
            {
              cases: {
                "@keywords": "keyword",
                "@typeKeywords": "type",
                "true|false": "number",
                "@default": "identifier",
              },
            },
          ],
          [/\d+(\.\d+)?/, "number"],
          [/[=><!~?:&|+\-*/^%]+/, "operator"],
          [/[(),\[\]]/, "delimiter"],
        ],
      },
    });

    monaco.editor.defineTheme(THEME_ID, {
      base: "vs-dark",
      inherit: true,
      rules: [
        { token: "comment", foreground: "8b949e", fontStyle: "italic" },
        { token: "string", foreground: "a5d6ff" },
        { token: "string.quote", foreground: "79c0ff" },
        { token: "keyword", foreground: "ff7b72" },
        { token: "type", foreground: "ffa657" },
        { token: "number", foreground: "79c0ff" },
        { token: "identifier", foreground: "e6edf3" },
        { token: "operator", foreground: "ff7b72" },
        { token: "delimiter", foreground: "8b949e" },
        { token: "delimiter.bracket", foreground: "8b949e" },
      ],
      colors: {
        "editor.background": "#0d1117",
        "editor.foreground": "#e6edf3",
        "editorLineNumber.foreground": "#6e7681",
        "editorLineNumber.activeForeground": "#8b949e",
        "editor.lineHighlightBackground": "#161b22",
        "editor.selectionBackground": "#264f78",
        "editorCursor.foreground": "#e6edf3",
        "editorWidget.background": "#1c2128",
        "editorWidget.border": "#30363d",
        "editorSuggestWidget.background": "#1c2128",
        "editorSuggestWidget.border": "#30363d",
        "editorSuggestWidget.selectedBackground": "#264f78",
        "editorIndentGuide.background": "#21262d",
        "editorIndentGuide.activeBackground": "#30363d",
      },
    });
  }

  // ── 补全 ─────────────────────────────────────────────
  function registerCompletion(monaco, getCommands) {
    monaco.languages.registerCompletionItemProvider(LANG_ID, {
      triggerCharacters: [" ", '"', "(", "="],
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position);
        const range = new monaco.Range(
          position.lineNumber,
          word.startColumn,
          position.lineNumber,
          word.endColumn
        );
        const linePrefix = model
          .getValueInRange({
            startLineNumber: position.lineNumber,
            startColumn: 1,
            endLineNumber: position.lineNumber,
            endColumn: position.column,
          })
          .trim();

        const suggestions = [];

        // step "cmd.id" 补全命令 ID
        const stepMatch = linePrefix.match(/^step\s+"[^"]*$/);
        if (stepMatch) {
          const cmds = typeof getCommands === "function" ? getCommands() : [];
          for (const c of cmds) {
            suggestions.push({
              label: c.id,
              kind: monaco.languages.CompletionItemKind.Function,
              detail: c.name,
              documentation: c.description,
              insertText: c.id,
              range,
            });
          }
          return { suggestions };
        }

        // 块级关键字
        for (const kw of ["step", "if", "loop", "try", "catch", "break", "true", "false"]) {
          suggestions.push({
            label: kw,
            kind: monaco.languages.CompletionItemKind.Keyword,
            insertText: kw,
            range,
          });
        }

        // 片段
        suggestions.push(
          {
            label: "step",
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: "插入命令步骤",
            insertText: 'step "${1:cmd.id}"(${2:key}=${3:value})',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            documentation: "step \"命令ID\"(参数=值)",
            range,
          },
          {
            label: "if",
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: "条件分支",
            insertText: "if ${1:condition} {\n  \t${2}\n}",
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
          {
            label: "loop",
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: "循环",
            insertText: "loop ${1|for,while,forEach|} ${2:collection} as ${3:item} {\n  \t${4}\n}",
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
          {
            label: "try",
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: "异常捕获",
            insertText: "try {\n  \t${1}\n} catch ${2:err} {\n  \t${3}\n}",
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          }
        );

        return { suggestions };
      },
    });

    // 悬停提示
    monaco.languages.registerHoverProvider(LANG_ID, {
      provideHover(model, position) {
        const line = model.getLineContent(position.lineNumber);
        const m = line.match(/step\s+"([^"]+)"/);
        if (!m) return null;
        const cmds = typeof getCommands === "function" ? getCommands() : [];
        const cmd = cmds.find((c) => c.id === m[1]);
        if (!cmd) return null;
        const params = (cmd.inputs || [])
          .map((p) => `  ${p.key}: ${p.type}${p.required ? " *" : ""}  —  ${p.label}`)
          .join("\n");
        return {
          contents: [
            { value: `**${cmd.name}** \`${cmd.id}\`` },
            { value: cmd.description },
            { value: "```yaml\n" + (params || "(无参数)") + "\n```" },
          ],
        };
      },
    });
  }

  // ── 初始化编辑器 ─────────────────────────────────────
  function init(opts) {
    return new Promise((resolve, reject) => {
      const container = opts.container;
      if (!container) return reject(new Error("monaco container missing"));

      const vsPath = opts.vsPath || "./monaco/vs";

      // 已有全局 loader
      const boot = () => {
        if (!global.require) {
          reject(new Error("Monaco AMD loader not found"));
          return;
        }
        global.require.config({
          paths: { vs: vsPath.replace(/\/$/, "") },
        });

        // Worker：用绝对 URL；file:// 下 importScripts 受限则回退空 worker
        const vsAbs = new URL(vsPath + "/", window.location.href).href.replace(/\/$/, "");
        const stubWorker = `self.onmessage=()=>{};`;
        if (typeof global.MonacoEnvironment === "undefined") {
          global.MonacoEnvironment = {
            getWorkerUrl: function () {
              // 部分环境（file://）无法在 Worker 里 importScripts，用 stub 保底
              // 编辑器核心功能不依赖语言 worker
              if (window.location.protocol === "file:") {
                return `data:text/javascript;charset=utf-8,${encodeURIComponent(stubWorker)}`;
              }
              return `data:text/javascript;charset=utf-8,${encodeURIComponent(
                `self.MonacoEnvironment={baseUrl:'${vsAbs}/'};` +
                  `importScripts('${vsAbs}/base/worker/workerMain.js');`
              )}`;
            },
          };
        }

        global.require(
          ["vs/editor/editor.main"],
          () => {
            const monaco = global.monaco;
            monacoRef = monaco;
            registerLanguage(monaco);
            registerCompletion(monaco, opts.getCommands);

            editor = monaco.editor.create(container, {
              value: opts.value || "",
              language: LANG_ID,
              theme: THEME_ID,
              fontSize: 13,
              fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'Courier New', monospace",
              minimap: { enabled: true, scale: 1, showSlider: "always" },
              scrollBeyondLastLine: false,
              automaticLayout: true,
              tabSize: 2,
              insertSpaces: true,
              wordWrap: "off",
              lineNumbers: "on",
              glyphMargin: true,
              folding: true,
              bracketPairColorization: { enabled: true },
              suggestOnTriggerCharacters: true,
              quickSuggestions: true,
              renderWhitespace: "none",
              smoothScrolling: true,
              cursorBlinking: "smooth",
              padding: { top: 12, bottom: 12 },
            });

            changeListener = editor.onDidChangeModelContent(() => {
              if (externalSet) return;
              if (typeof onContentCb === "function") {
                onContentCb(editor.getValue());
              }
            });

            resolve(editor);
          },
          (err) => reject(err)
        );
      };

      // 动态注入 loader（若未加载）
      if (global.require && global.require.config) {
        boot();
        return;
      }
      const existing = document.querySelector('script[data-monaco-loader]');
      if (existing) {
        existing.addEventListener("load", boot);
        existing.addEventListener("error", () => reject(new Error("loader load failed")));
        return;
      }
      const s = document.createElement("script");
      s.src = vsPath.replace(/\/$/, "") + "/loader.js";
      s.setAttribute("data-monaco-loader", "1");
      s.onload = boot;
      s.onerror = () => reject(new Error("无法加载 Monaco loader"));
      document.head.appendChild(s);
    });
  }

  // ── 桥接 API ─────────────────────────────────────────
  const api = {
    LANG_ID,
    init,
    isReady: () => !!editor,

    getValue() {
      return editor ? editor.getValue() : "";
    },

    /** 程序化写入；preserveCursor 尽量保留光标/滚动 */
    setValue(text, preserveCursor) {
      if (!editor) return;
      externalSet = true;
      const pos = preserveCursor ? editor.getPosition() : null;
      const scroll = preserveCursor ? editor.getScrollTop() : null;
      if (editor.getValue() !== text) {
        editor.setValue(text);
      }
      if (pos) {
        try {
          editor.setPosition(pos);
        } catch (_) {}
      }
      if (scroll != null) editor.setScrollTop(scroll);
      externalSet = false;
    },

    /** 模拟用户改写整篇内容（触发 onDidChange） */
    setUserValue(text) {
      if (!editor) return;
      editor.setValue(text);
    },

    onDidChange(cb) {
      onContentCb = cb;
    },

    /** 解析错误 → 波浪线标记 */
    setMarkers(errors) {
      if (!editor || !monacoRef) return;
      const model = editor.getModel();
      if (!model) return;
      const markers = (errors || []).map((e) => ({
        severity: monacoRef.MarkerSeverity.Error,
        message: e.msg || "解析错误",
        startLineNumber: e.line || 1,
        startColumn: e.column || 1,
        endLineNumber: e.line || 1,
        endColumn: e.column || 1000,
      }));
      monacoRef.editor.setModelMarkers(model, "rpa-dsl", markers);
    },

    clearMarkers() {
      api.setMarkers([]);
    },

    focus() {
      if (editor) editor.focus();
    },

    layout() {
      if (editor) editor.layout();
    },

    dispose() {
      if (changeListener) changeListener.dispose();
      if (editor) editor.dispose();
      editor = null;
    },

    /** 断点装饰（glyph margin 红点） */
    setBreakpoints(lines) {
      bpLines = (lines || []).slice();
      if (!editor || !monacoRef) return;
      const model = editor.getModel();
      if (!model) return;
      const deco = (lines || []).map((ln) => ({
        range: new monacoRef.Range(ln, 1, ln, 1),
        options: {
          isWholeLine: true,
          glyphMarginClassName: "rpa-bp-glyph",
          glyphMarginHoverMessage: { value: "断点" },
          stickiness: monacoRef.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
        },
      }));
      bpDecorations = editor.deltaDecorations(bpDecorations, deco);
    },

    /** 已下发的断点行号（测试/诊断用） */
    getBreakpoints() {
      return (bpLines || []).slice();
    },

    /** 当前调试行高亮 */
    setDebugLine(line) {
      if (!editor || !monacoRef) return;
      const model = editor.getModel();
      if (!model) return;
      if (!line) {
        debugDecorations = editor.deltaDecorations(debugDecorations, []);
        return;
      }
      debugDecorations = editor.deltaDecorations(debugDecorations, [
        {
          range: new monacoRef.Range(line, 1, line, 1),
          options: {
            isWholeLine: true,
            className: "rpa-debug-line",
            glyphMarginClassName: "rpa-debug-glyph",
            stickiness: monacoRef.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges,
          },
        },
      ]);
    },

    revealLine(line) {
      if (!editor || !line) return;
      editor.revealLineInCenter(line);
      editor.setPosition({ lineNumber: line, column: 1 });
    },

    /** glyph margin 点击切换断点 */
    onGlyphClick(cb) {
      if (!editor) return;
      editor.onMouseDown((e) => {
        if (
          e.target.type === monacoRef.editor.MouseTargetType.GUTTER_GLYPH_MARGIN &&
          e.target.position
        ) {
          cb(e.target.position.lineNumber);
        }
      });
    },

    /** 在光标处插入命令代码片段 */
    insertSnippet(snippet) {
      if (!editor) return;
      externalSet = true;
      editor.focus();
      const p = editor.getPosition();
      const model = editor.getModel();
      if (p && model) {
        const line = model.getLineContent(p.lineNumber);
        const indent = line.match(/^\s*/)[0];
        const body = snippet
          .split("\n")
          .map((l, i) => (i === 0 ? l : indent + l))
          .join("\n");
        editor.executeEdits("insert-cmd", [
          {
            range: new monacoRef.Range(
              p.lineNumber,
              p.column,
              p.lineNumber,
              p.column
            ),
            text: body,
            forceMoveMarkers: true,
          },
        ]);
      }
      externalSet = false;
      if (typeof onContentCb === "function") onContentCb(editor.getValue());
    },
    /** 选区行范围（1.12.123 运行选中用） */
    getSelection() {
      if (!editor) return null;
      const sel = editor.getSelection();
      if (!sel) return null;
      return {
        startLine: sel.startLineNumber,
        endLine: sel.endLineNumber,
        startCol: sel.startColumn,
        endCol: sel.endColumn,
        isEmpty: sel.isEmpty(),
      };
    },
    /** 光标所在行号 */
    getCursorLine() {
      if (!editor) return null;
      const p = editor.getPosition();
      return p ? p.lineNumber : null;
    },
  };

  global.RpaMonaco = api;
})(window);
