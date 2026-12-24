import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { oneDark } from '@codemirror/theme-one-dark';
import { Play, RotateCcw, X } from 'lucide-react';

interface CodeEditorPanelProps {
  code: string;
  onChange: (code: string) => void;
  onRunCode: () => void;
  onResetCode: () => void;
  onClose: () => void;
  compileError: string | null;
  statusNote: string;
}

const transparentEditorTheme = EditorView.theme({
  '&': {
    backgroundColor: 'rgba(2, 6, 23, 0.35)',
    color: '#e2e8f0',
    fontSize: '12px',
    height: '100%',
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
  },
  '.cm-scroller': {
    overflow: 'auto',
    lineHeight: '1.48',
  },
  '.cm-gutters': {
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    color: '#64748b',
    borderRight: '1px solid rgba(255,255,255,0.08)',
  },
  '.cm-activeLine': {
    backgroundColor: 'rgba(56, 189, 248, 0.08)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    color: '#bae6fd',
  },
  '.cm-content': {
    padding: '8px 0',
  },
});

export default function CodeEditorPanel({
  code,
  onChange,
  onRunCode,
  onResetCode,
  onClose,
  compileError,
  statusNote,
}: CodeEditorPanelProps) {
  const editorMountRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const parent = editorMountRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: code,
      extensions: [
        lineNumbers(),
        history(),
        highlightActiveLine(),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        javascript(),
        oneDark,
        transparentEditorTheme,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Initialize editor once; external resets sync via effect below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external Reset Code action into CodeMirror document
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (current !== code) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: code },
      });
    }
  }, [code]);

  return (
    <div className="pointer-events-auto flex h-full w-full flex-col overflow-hidden rounded-xl border border-white/15 bg-slate-950/75 shadow-2xl">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 px-3 py-2">
        <span className="font-mono text-xs font-medium text-sky-200 truncate">
          apriltag_jetbot.js
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onRunCode}
            className="inline-flex items-center gap-1 rounded-md bg-emerald-500/85 px-2.5 py-1 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 whitespace-nowrap"
          >
            <Play className="h-3 w-3" />
            <span>Chạy lại</span>
          </button>
          <button
            type="button"
            onClick={onResetCode}
            className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-1 text-xs text-slate-200 transition-colors hover:bg-white/15 whitespace-nowrap"
            title="Reset code mặc định"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Đóng trình soạn code"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* CodeMirror 6 surface */}
      <div ref={editorMountRef} className="min-h-0 flex-1 overflow-hidden" />

      {/* Footer status / compile error */}
      <div className="border-t border-white/10 px-3 py-1.5 font-mono text-[11px] tabular-nums">
        {compileError ? (
          <div className="text-red-400 truncate" title={compileError}>
            Lỗi code: {compileError}
          </div>
        ) : (
          <div className="text-slate-300 truncate">{statusNote}</div>
        )}
      </div>
    </div>
  );
}
