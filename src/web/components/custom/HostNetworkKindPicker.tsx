import { Button } from "@freewind-ui/primitives/button"
import {
  HOST_NETWORK_KIND_LABELS,
  HOST_NETWORK_KINDS,
  type HostNetworkKind,
} from "@shared/hosts"

type Props = {
  id?: string
  value: HostNetworkKind | null
  disabled?: boolean
  onChange: (next: HostNetworkKind | null) => void
}

/** 主机网络类型切换（局域网 / VPS），再次点击当前选中项可清除。 */
export const HostNetworkKindPicker = ({
  id,
  value,
  disabled = false,
  onChange,
}: Props) => (
  <div id={id} className="inline-flex items-center gap-1">
    {HOST_NETWORK_KINDS.map((kind) => {
      const active = value === kind
      return (
        <Button
          key={kind}
          type="button"
          size="sm"
          variant={active ? "secondary" : "outline"}
          disabled={disabled}
          aria-pressed={active}
          onClick={() => onChange(active ? null : kind)}
        >
          {HOST_NETWORK_KIND_LABELS[kind]}
        </Button>
      )
    })}
  </div>
)
