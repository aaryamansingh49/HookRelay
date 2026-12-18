import { Fragment, useMemo } from 'react';

// Tokenizes pretty-printed JSON into React spans (no innerHTML, so payloads can't inject markup).
const TOKEN = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false)\b|\bnull\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;

export function highlightJson(text) {
  const out = [];
  let last = 0; let m; let i = 0;
  while ((m = TOKEN.exec(text))) {
    if (m.index > last) out.push(<Fragment key={i++}>{text.slice(last, m.index)}</Fragment>);
    const tok = m[0];
    let cls = 'j-num';
    if (tok.startsWith('"')) cls = m[2] ? 'j-key' : 'j-str';
    else if (tok === 'true' || tok === 'false') cls = 'j-bool';
    else if (tok === 'null') cls = 'j-null';
    out.push(<span key={i++} className={cls}>{tok}</span>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(<Fragment key={i++}>{text.slice(last)}</Fragment>);
  return out;
}

export function JsonView({ value, raw }) {
  const text = useMemo(() => {
    if (value !== undefined && value !== null) return JSON.stringify(value, null, 2);
    return raw ?? '';
  }, [value, raw]);
  const isJson = value !== undefined && value !== null;
  return <pre tabIndex={0} aria-label="Payload">{isJson ? highlightJson(text) : text || <span className="subtle">(empty body)</span>}</pre>;
}

/** Try to pretty print a string that may be JSON. */
export function prettyMaybeJson(s) {
  if (!s) return { value: null, raw: s };
  try { return { value: JSON.parse(s), raw: s }; } catch { return { value: null, raw: s }; }
}
