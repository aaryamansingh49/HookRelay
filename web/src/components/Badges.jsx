import { CheckCircle2, RotateCw, XOctagon, Clock, PauseCircle, MinusCircle, ShieldCheck, ShieldAlert, ShieldQuestion, Copy as CopyIcon } from 'lucide-react';

export const STATUS = {
  success: { label: 'Delivered', icon: CheckCircle2, color: 'var(--st-success)' },
  failed: { label: 'Retrying', icon: RotateCw, color: 'var(--st-failed)' },
  dead: { label: 'Dead letter', icon: XOctagon, color: 'var(--st-dead)' },
  pending: { label: 'Queued', icon: Clock, color: 'var(--st-pending)' },
  held: { label: 'On hold', icon: PauseCircle, color: 'var(--st-held)' },
  skipped: { label: 'Not forwarded', icon: MinusCircle, color: 'var(--st-skipped)' },
};

export function StatusBadge({ status, isDuplicate }) {
  if (isDuplicate) {
    return <span className="badge badge-skipped" title="Same idempotency key already received — not forwarded again"><CopyIcon aria-hidden />Duplicate</span>;
  }
  const s = STATUS[status] || STATUS.pending;
  const Icon = s.icon;
  return <span className={`badge badge-${status}`}><Icon aria-hidden />{s.label}</span>;
}

export function SignatureBadge({ valid, compact = false }) {
  if (valid === true) return <span className="badge badge-success" title="Signature verified"><ShieldCheck aria-hidden />{compact ? <span className="sr-only">Signature </span> : null}Verified</span>;
  if (valid === false) return <span className="badge badge-dead" title="Signature invalid"><ShieldAlert aria-hidden />{compact ? <span className="sr-only">Signature </span> : null}Invalid</span>;
  if (compact) return null;
  return <span className="badge badge-neutral" title="No secret configured"><ShieldQuestion aria-hidden />Not checked</span>;
}

export function CodePill({ code }) {
  const cls = !code ? 'code-err' : code < 300 ? 'code-2xx' : code < 500 ? 'code-4xx' : 'code-5xx';
  return <span className={`code-pill ${cls}`}>{code ?? 'ERR'}</span>;
}
