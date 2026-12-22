import { use } from "react"

export const iconLibraries = [
  "lucide",
  "tabler",
  "hugeicons",
  "phosphor",
  "remixicon",
] as const

export type IconLibraryName = (typeof iconLibraries)[number]

type IconEntry = React.ComponentType<React.ComponentProps<"svg">>

async function loadLucide() {
  return (await import("./__lucide__")) as Record<string, unknown>
}

const cache = new Map<string, Promise<IconEntry | null>>()

type IconLoaderProps = { name: string } & React.ComponentProps<"svg">

export function createIconLoader(_libraryName: IconLibraryName) {
  return function IconLoader({ name, strokeWidth = 2, ...props }: IconLoaderProps) {
    if (!cache.has(name)) {
      cache.set(
        name,
        loadLucide().then((mod) => (mod[name] as IconEntry | undefined) ?? null),
      )
    }

    const Icon = use(cache.get(name) as Promise<IconEntry | null>)
    if (!Icon) return null
    return <Icon strokeWidth={strokeWidth} {...props} />
  }
}
