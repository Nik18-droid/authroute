import { ExternalLink } from 'lucide-react';
import type { EvidenceRef } from '../shared/types';
import {
  formatShortDate,
  formatVerificationMethod,
  getSafeHref,
} from '../lib/safeUrl';

interface EvidenceLineProps {
  evidence?: EvidenceRef;
  fallbackLabel?: string;
}

export function EvidenceLine({ evidence, fallbackLabel }: EvidenceLineProps) {
  if (!evidence) {
    if (!fallbackLabel) return null;
    return (
      <div className="mt-1.5 text-xs text-amber-800">
        <span>Unverified</span>
        <span aria-hidden="true"> · </span>
        <span>{fallbackLabel}</span>
      </div>
    );
  }

  const safeHref = getSafeHref(evidence.sourceUrl);
  const methodLabel = formatVerificationMethod(evidence.verificationMethod);
  const methodColor =
    evidence.verificationMethod === 'tested'
      ? 'text-emerald-700 font-semibold'
      : evidence.verificationMethod === 'documented'
        ? 'text-slate-700 font-medium'
        : 'text-amber-800 font-medium';

  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
      <span className={methodColor}>{methodLabel}</span>
      <span aria-hidden="true">·</span>
      <span className="font-mono tabular-nums">
        Checked {formatShortDate(evidence.dateChecked)}
      </span>
      <span aria-hidden="true">·</span>
      {safeHref ? (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800 hover:underline break-all"
        >
          <span>{evidence.sourceTitle || evidence.sourceUrl}</span>
          <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
        </a>
      ) : (
        <span>{evidence.sourceTitle}</span>
      )}
      {evidence.excerpt && (
        <blockquote className="mt-1 w-full border-l-2 border-slate-300 pl-2 text-slate-700 italic">
          &ldquo;{evidence.excerpt}&rdquo;
        </blockquote>
      )}
    </div>
  );
}
