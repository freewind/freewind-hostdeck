import type {
  GeminiExportFormat,
  GeminiSaveFileBody,
  GeminiSessionSource,
} from "@shared/api-contract"
import {
  exportGeminiSession,
  fetchGeminiFile,
  fetchGeminiOverview,
  fetchGeminiSessions,
  saveGeminiFile,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const geminiKeys = {
  all: ["gemini"] as const,
  overview: () => [...geminiKeys.all, "overview"] as const,
  file: (path: string) => [...geminiKeys.all, "file", path] as const,
  sessions: (source: GeminiSessionSource, q: string) =>
    [...geminiKeys.all, "sessions", source, q] as const,
}

export const useGeminiOverview = () =>
  useQuery({
    queryKey: geminiKeys.overview(),
    queryFn: fetchGeminiOverview,
  })

export const useGeminiFile = (path: string | null) =>
  useQuery({
    queryKey: geminiKeys.file(path ?? ""),
    queryFn: () => fetchGeminiFile(path ?? ""),
    enabled: Boolean(path),
  })

export const useSaveGeminiFile = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: GeminiSaveFileBody) => saveGeminiFile(body),
    onSuccess: (saved) => {
      queryClient.setQueryData(geminiKeys.file(saved.relativePath), saved)
      void queryClient.invalidateQueries({ queryKey: geminiKeys.overview() })
    },
  })
}

export const useGeminiSessions = (source: GeminiSessionSource, q: string) =>
  useQuery({
    queryKey: geminiKeys.sessions(source, q),
    queryFn: () => fetchGeminiSessions(source, q),
  })

export const useExportGeminiSession = () =>
  useMutation({
    mutationFn: (input: {
      source: GeminiSessionSource
      id: string
      format: GeminiExportFormat
    }) => exportGeminiSession(input.source, input.id, input.format),
  })
