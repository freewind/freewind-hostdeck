import {
  createDefaultKeymapConfig,
  createPlainTextPlugin,
  type EditorPluginOptions,
  type IdeaEditorFeatures,
  type KeymapConfig,
} from "@freewind-ui/components/idea-editor"
import {
  createPrettierFormatterPlugin,
  createTreeSitterLanguagePlugins,
} from "@freewind-ui/components/idea-editor-treesitter"
import { create } from "zustand"
import { persist } from "zustand/middleware"

type EditorKeymapState = {
  keymap: KeymapConfig
  setKeymap: (next: KeymapConfig) => void
  resetKeymap: () => void
}

/**
 * 全局编辑器快捷键配置：所有 IdeaEditor 实例共用同一份配置，持久化到 localStorage。
 */
export const useEditorKeymapStore = create<EditorKeymapState>()(
  persist(
    (set) => ({
      keymap: createDefaultKeymapConfig(),
      setKeymap: (keymap) => set({ keymap }),
      resetKeymap: () => set({ keymap: createDefaultKeymapConfig() }),
    }),
    {
      name: "hostdeck:editor-keymap",
    }
  )
)

/**
 * 光秃秃的 IdeaEditor 本体特性开关：隐藏工具栏、状态栏与各实例内的快捷键配置入口，
 * 保留查找、替换、语法高亮、行号、多光标、括号配对与快捷键等完整编辑能力。
 */
export const BARE_IDEA_EDITOR_FEATURES: IdeaEditorFeatures = {
  toolbar: false,
  statusBar: false,
  keymapConfig: false,
}

let cachedPlugins: EditorPluginOptions | null = null

/**
 * 懒初始化共享语言与格式化插件，避免重复创建 Tree-sitter 解析器。
 */
export const getSharedIdeaEditorPlugins = (): EditorPluginOptions => {
  if (cachedPlugins === null) {
    cachedPlugins = {
      languages: [
        createPlainTextPlugin(),
        ...createTreeSitterLanguagePlugins(),
      ],
      formatters: [createPrettierFormatterPlugin()],
    }
  }
  return cachedPlugins
}
