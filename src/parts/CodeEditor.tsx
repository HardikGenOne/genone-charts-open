import {autocompletion, type CompletionContext, completionKeymap} from '@codemirror/autocomplete';
import {indentWithTab} from '@codemirror/commands';
import {python, pythonLanguage} from '@codemirror/lang-python';
import {HighlightStyle, indentUnit, syntaxHighlighting} from '@codemirror/language';
import {setDiagnostics} from '@codemirror/lint';
import {EditorState, Prec} from '@codemirror/state';
import {EditorView, keymap, tooltips} from '@codemirror/view';
import {tags as t} from '@lezer/highlight';
import {basicSetup} from 'codemirror';
import {type RefObject, useEffect, useImperativeHandle, useRef} from 'react';
import type {Problem} from '@/python/host';
import {Hints} from '@/python/words';

const look = EditorView.theme({
  '&': {height: '100%', fontSize: '13.5px', color: 'var(--text)', background: 'transparent'}, '&.cm-focused': {outline: 'none'},
  '.cm-scroller': {fontFamily: 'ui-monospace, "SF Mono", Menlo, Consolas, monospace', lineHeight: '1.6'}, '.cm-content': {caretColor: 'var(--accent)', padding: '8px 0'},
  '.cm-gutters': {background: 'transparent', color: 'var(--dim)', border: 'none'}, '.cm-lineNumbers .cm-gutterElement': {opacity: '.7'},
  '.cm-activeLine, .cm-activeLineGutter': {background: 'color-mix(in srgb, var(--hover) 45%, transparent)'}, '.cm-cursor': {borderLeftColor: 'var(--accent)', borderLeftWidth: '2px'},
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': {background: 'color-mix(in srgb, var(--tc) 30%, transparent) !important'},
  '.cm-selectionMatch': {background: 'color-mix(in srgb, var(--signal) 22%, transparent)'}, '&.cm-focused .cm-matchingBracket': {background: 'color-mix(in srgb, var(--accent) 30%, transparent)', color: 'inherit'},
  '.cm-tooltip, .cm-panels': {background: 'var(--card)', color: 'var(--text)', border: '1px solid var(--line)'}, '.cm-tooltip': {borderRadius: '10px', overflow: 'hidden', boxShadow: 'var(--lift)', zIndex: '60'},
  '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {padding: '3px 10px'}, '.cm-tooltip-autocomplete ul li[aria-selected]': {background: 'var(--hover) !important', color: 'var(--text) !important'}, '.cm-completionDetail': {color: 'var(--dim)', fontStyle: 'normal'},
  '.cm-textfield, .cm-button': {background: 'var(--raise)', border: '1px solid var(--line)', borderRadius: '8px', color: 'var(--text)', backgroundImage: 'none'}, '.cm-foldPlaceholder': {background: 'var(--raise)', border: 'none', color: 'var(--dim)'},
});
const colours = HighlightStyle.define([
  {tag: [t.keyword, t.operatorKeyword, t.controlKeyword, t.definitionKeyword], color: 'var(--bc)'}, {tag: [t.comment, t.lineComment], color: 'var(--dim)', fontStyle: 'italic'}, {tag: [t.string, t.special(t.string)], color: 'var(--up)'},
  {tag: [t.number, t.bool, t.null], color: 'var(--signal)'}, {tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: 'var(--tc)'}, {tag: t.propertyName, color: 'var(--accent)'}, {tag: t.invalid, color: 'var(--down)'},
]);
/** Suggests the site's own commands, and after "day." or "c." only what belongs there */
function suggest(x: CompletionContext) {
  const dotted = x.matchBefore(/[\w.]*\.\w*/);
  if (dotted) { const at = dotted.text.lastIndexOf('.'), options = Hints[dotted.text.slice(0, at)]; return options ? {from: dotted.from + at + 1, options, validFor: /^\w*$/} : null; }
  const word = x.matchBefore(/\w+/);
  return word || x.explicit ? {from: word?.from ?? x.pos, options: Hints[''], validFor: /^\w*$/} : null;
}

export interface EditorHandle { goTo(line: number): void; mark(p: Problem | null): void }
/** Give it a new key for another text */
export function CodeEditor({text, onChange, onRun, onSave, ref}: {text: string; onChange: (text: string) => void; onRun: () => void; onSave: () => void; ref: RefObject<EditorHandle | null>}) {
  const box = useRef<HTMLDivElement>(null), view = useRef<EditorView>(null), now = useRef({onChange, onRun, onSave});
  now.current = {onChange, onRun, onSave};
  useEffect(() => {
    const v = view.current = new EditorView({parent: box.current!, state: EditorState.create({doc: text, extensions: [
      Prec.highest(keymap.of([{key: 'Mod-Enter', run: () => { now.current.onRun(); return true; }}, {key: 'Mod-s', run: () => { now.current.onSave(); return true; }, preventDefault: true}])),
      basicSetup, keymap.of([...completionKeymap, indentWithTab]), indentUnit.of('    '), EditorState.tabSize.of(4), python(), pythonLanguage.data.of({autocomplete: suggest}), autocompletion({icons: false}), tooltips({parent: document.body, position: 'fixed'}), syntaxHighlighting(colours), look,
      EditorView.contentAttributes.of({'aria-label': 'Python code of the strategy', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off'}),
      EditorView.updateListener.of(u => { if (u.docChanged) now.current.onChange(u.state.doc.toString()); }),
    ]})});
    return () => { v.destroy(); view.current = null; };
  }, []);
  useImperativeHandle(ref, () => ({
    goTo(n) { const v = view.current; if (!v) return; const l = v.state.doc.line(Math.max(1, Math.min(n, v.state.doc.lines))); v.dispatch({selection: {anchor: l.from + /^\s*/.exec(l.text)![0].length}, effects: EditorView.scrollIntoView(l.from, {y: 'center'})}); v.focus(); },
    mark(p) {
      const v = view.current;
      if (!v) return;
      const l = p?.line ? v.state.doc.line(Math.max(1, Math.min(p.line, v.state.doc.lines))) : null;
      v.dispatch(setDiagnostics(v.state, l ? [{from: l.from + /^\s*/.exec(l.text)![0].length, to: l.to, severity: 'error', message: p!.text}] : []));
    },
  }), []);
  return <div ref={box} className="h-full min-h-0 max-lg:min-h-72" />;
}
