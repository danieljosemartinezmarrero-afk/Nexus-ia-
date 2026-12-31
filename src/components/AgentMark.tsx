import type { AgentProfile } from '../shared/types';

interface AgentMarkProps {
  agent: Pick<AgentProfile, 'monogram' | 'accentHex' | 'name'>;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<AgentMarkProps['size']>, string> = {
  xs: 'w-6 h-6 text-[10px] rounded-md',
  sm: 'w-7 h-7 text-[11px] rounded-md',
  md: 'w-9 h-9 text-xs rounded-lg',
  lg: 'w-11 h-11 text-sm rounded-xl',
};

export function AgentMark({ agent, size = 'sm' }: AgentMarkProps) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex shrink-0 items-center justify-center font-semibold tracking-tight text-white select-none ${SIZE_CLASSES[size]}`}
      style={{ backgroundColor: agent.accentHex }}
    >
      {agent.monogram}
    </span>
  );
}
