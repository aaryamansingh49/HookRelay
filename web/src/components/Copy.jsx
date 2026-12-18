import { Check, Copy } from 'lucide-react';
import { useCopy } from '../lib/useCopy.js';

export function CopyButton({ text, label = 'Copy', showLabel = false, className = '' }) {
  const [copied, copy] = useCopy();
  return (
    <button
      type="button"
      className={`btn ${showLabel ? 'btn-sm' : 'btn-ghost btn-icon btn-sm'} ${className}`}
      onClick={(e) => { e.stopPropagation(); copy(text); }}
      aria-label={copied ? 'Copied' : label}
      title={copied ? 'Copied' : label}
    >
      {copied ? <Check aria-hidden style={{ color: 'var(--st-success)' }} /> : <Copy aria-hidden />}
      {showLabel ? (copied ? 'Copied' : label) : null}
    </button>
  );
}

export function CopyField({ value, label }) {
  return (
    <div className="copy-field">
      <code title={value}>{value}</code>
      <CopyButton text={value} label={label || 'Copy to clipboard'} />
    </div>
  );
}
