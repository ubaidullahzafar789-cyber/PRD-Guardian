import { AlertCircle, AlertTriangle, Info, ShieldAlert } from 'lucide-react';
import type { IssueSeverity } from '../../shared/types.ts';

interface SeverityIndicatorProps {
  severity: IssueSeverity;
  compact?: boolean;
}

const SEVERITY_CONFIG: Record<
  IssueSeverity,
  {
    textClass: string;
    surfaceClass: string;
    icon: typeof ShieldAlert;
  }
> = {
  Critical: {
    textClass: 'text-red-600 dark:text-red-400',
    surfaceClass: 'bg-red-500/10 border border-red-500/25',
    icon: ShieldAlert,
  },
  High: {
    textClass: 'text-orange-600 dark:text-orange-400',
    surfaceClass: 'bg-orange-500/10 border border-orange-500/25',
    icon: AlertTriangle,
  },
  Medium: {
    textClass: 'text-amber-600 dark:text-amber-400',
    surfaceClass: 'bg-amber-500/10 border border-amber-500/25',
    icon: AlertCircle,
  },
  Low: {
    textClass: 'text-sky-600 dark:text-sky-400',
    surfaceClass: 'bg-sky-500/10 border border-sky-500/25',
    icon: Info,
  },
};

export function SeverityIndicator({ severity, compact = false }: SeverityIndicatorProps) {
  const cfg = SEVERITY_CONFIG[severity];
  const Icon = cfg.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md font-medium whitespace-nowrap shrink-0 ${cfg.surfaceClass} ${cfg.textClass} ${
        compact ? 'px-2 py-0.5 text-xs' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{severity}</span>
    </span>
  );
}

export function getSeverityWeight(severity: IssueSeverity): number {
  switch (severity) {
    case 'Critical':
      return 4;
    case 'High':
      return 3;
    case 'Medium':
      return 2;
    case 'Low':
      return 1;
  }
}
