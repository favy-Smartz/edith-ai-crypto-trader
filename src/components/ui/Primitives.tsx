import type { ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  RefreshCw,
  ServerOff,
  ShieldAlert,
  XCircle,
} from 'lucide-react';

export function Panel({
  children,
  className = '',
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`bg-[#0D0C14] border border-[#241F36] rounded-xl p-5 ${className}`}
    >
      {children}
    </div>
  );
}

export function SectionHeader({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-[#F3F1FA]">
          {title}
        </h2>
        {subtitle && (
          <p className="text-sm text-[#9892B0] mt-0.5">{subtitle}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function MetricCell({
  label,
  value,
  subtext,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  subtext?: string;
  tone?: 'neutral' | 'emerald' | 'amber' | 'crimson' | 'violet';
}) {
  const valueTone = {
    neutral: 'text-[#F3F1FA]',
    emerald: 'text-emerald-400',
    amber: 'text-amber-400',
    crimson: 'text-rose-400',
    violet: 'text-violet-300',
  }[tone];

  return (
    <div className="bg-[#0D0C14] border border-[#241F36] rounded-xl p-4">
      <div className="text-xs font-medium text-[#9892B0]">{label}</div>
      <div
        className={`mt-1.5 text-xl font-semibold font-mono tabular-nums tracking-tight ${valueTone}`}
      >
        {value}
      </div>
      {subtext && (
        <div className="mt-1 text-xs text-[#736D8C] truncate">{subtext}</div>
      )}
    </div>
  );
}

export function StatusText({
  tone,
  label,
}: {
  tone: 'emerald' | 'amber' | 'crimson' | 'neutral' | 'violet';
  label: string;
}) {
  const styles = {
    emerald: 'text-emerald-400',
    amber: 'text-amber-400',
    crimson: 'text-rose-400',
    neutral: 'text-[#9892B0]',
    violet: 'text-violet-300',
  }[tone];

  const Icon =
    tone === 'emerald'
      ? CheckCircle2
      : tone === 'amber'
        ? Clock
        : tone === 'crimson'
          ? XCircle
          : tone === 'violet'
            ? ShieldAlert
            : AlertTriangle;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${styles}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="bg-rose-950/30 border border-rose-500/30 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
        <p className="text-sm text-rose-200">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-rose-100 bg-rose-900/40 hover:bg-rose-900/70 border border-rose-500/30 rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Retry
        </button>
      )}
    </div>
  );
}

export function DisconnectedEngineNotice({
  title,
  description,
  errorDetail,
  onNavigateMonitoring,
}: {
  title: string;
  description: string;
  errorDetail?: string | null;
  onNavigateMonitoring?: () => void;
}) {
  return (
    <div className="bg-[#0D0C14] border border-[#241F36] rounded-xl p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
      <div className="flex items-start gap-3.5">
        <div className="w-9 h-9 rounded-lg bg-[#171426] border border-[#2C2545] flex items-center justify-center shrink-0">
          <ServerOff className="w-4 h-4 text-violet-300" />
        </div>
        <div>
          <h3 className="text-sm font-semibold text-[#F3F1FA]">{title}</h3>
          <p className="text-sm text-[#9892B0] mt-1 max-w-2xl">{description}</p>
          {errorDetail && (
            <p className="text-xs font-mono text-[#736D8C] mt-2">
              Detail: {errorDetail}
            </p>
          )}
        </div>
      </div>
      {onNavigateMonitoring && (
        <button
          type="button"
          onClick={onNavigateMonitoring}
          className="px-4 py-2 text-xs font-medium text-[#F3F1FA] bg-[#181526] hover:bg-[#221D36] border border-[#2E2747] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          Inspect System Monitoring
        </button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 bg-[#13111E] border border-[#1E1A2E] rounded-lg animate-pulse"
        />
      ))}
    </div>
  );
}

export function formatUtc(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}
