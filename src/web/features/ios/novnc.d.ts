declare module "@novnc/novnc" {
  export type RfbCredentials = {
    username?: string
    password?: string
    target?: string
  }

  export type RfbOptions = {
    credentials?: RfbCredentials
    shared?: boolean
    repeaterID?: string
    wsProtocols?: string[]
  }

  export type RfbEventMap = {
    connect: Event
    disconnect: CustomEvent<{ clean: boolean }>
    credentialsrequired: CustomEvent<{ types: string[] }>
    securityfailure: CustomEvent<{ status: number; reason?: string }>
    clipboard: CustomEvent<{ text: string }>
    desktopname: CustomEvent<{ name: string }>
  }

  export default class RFB {
    constructor(target: HTMLElement, url: string, options?: RfbOptions)
    scaleViewport: boolean
    resizeSession: boolean
    viewOnly: boolean
    clipViewport: boolean
    qualityLevel: number
    compressionLevel: number
    focus(): void
    disconnect(): void
    sendCredentials(credentials: RfbCredentials): void
    clipboardPasteFrom(text: string): void
    sendKey(keysym: number, code?: string | null, down?: boolean): void
    sendCtrlAltDel(): void
    addEventListener<K extends keyof RfbEventMap>(
      type: K,
      listener: (event: RfbEventMap[K]) => void
    ): void
    removeEventListener<K extends keyof RfbEventMap>(
      type: K,
      listener: (event: RfbEventMap[K]) => void
    ): void
  }
}
