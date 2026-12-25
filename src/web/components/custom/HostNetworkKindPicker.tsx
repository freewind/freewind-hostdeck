import { Label } from "@freewind-ui/primitives/label"
import { RadioGroup, RadioGroupItem } from "@freewind-ui/primitives/radio-group"
import {
  HOST_NETWORK_KIND_LABELS,
  HOST_NETWORK_KINDS,
  type HostNetworkKind,
} from "@shared/hosts"
import { useId } from "react"

type Props = {
  id?: string
  value: HostNetworkKind | null
  disabled?: boolean
  onChange: (next: HostNetworkKind | null) => void
}

const UNSET_VALUE = ""

/** 主机网络类型单选（未设置 / 局域网 / VPS）。 */
export const HostNetworkKindPicker = ({
  id,
  value,
  disabled = false,
  onChange,
}: Props) => {
  const autoId = useId()
  const baseId = id ?? autoId
  const options: { value: string; label: string }[] = [
    { value: UNSET_VALUE, label: "未设置" },
    ...HOST_NETWORK_KINDS.map((kind) => ({
      value: kind,
      label: HOST_NETWORK_KIND_LABELS[kind],
    })),
  ]

  return (
    <RadioGroup
      id={id}
      value={value ?? UNSET_VALUE}
      disabled={disabled}
      onValueChange={(next) => {
        if (next === "lan" || next === "vps") onChange(next)
        else onChange(null)
      }}
      className="flex-row flex-wrap items-center gap-3"
    >
      {options.map((option) => {
        const itemId = `${baseId}-${option.value || "unset"}`
        return (
          <div key={itemId} className="flex items-center gap-1.5">
            <RadioGroupItem id={itemId} value={option.value} />
            <Label
              htmlFor={itemId}
              className="cursor-pointer text-xs font-normal"
            >
              {option.label}
            </Label>
          </div>
        )
      })}
    </RadioGroup>
  )
}
