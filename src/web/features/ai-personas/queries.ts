import type { AiPersonaCreate, AiPersonaUpdate } from "@shared/api-contract"
import {
  createAiPersona,
  deleteAiPersona,
  fetchAiPersonas,
  updateAiPersona,
} from "@shared/client-api"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

export const aiPersonasKeys = {
  all: ["ai-personas"] as const,
  list: () => ["ai-personas", "list"] as const,
}

export const useAiPersonasQuery = (enabled = true) =>
  useQuery({
    queryKey: aiPersonasKeys.list(),
    queryFn: fetchAiPersonas,
    enabled,
  })

const invalidateConsumers = (qc: ReturnType<typeof useQueryClient>) => {
  void qc.invalidateQueries({ queryKey: aiPersonasKeys.all })
  void qc.invalidateQueries({ queryKey: ["ai-group"] })
  void qc.invalidateQueries({ queryKey: ["napcat"] })
}

export const useCreateAiPersona = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: AiPersonaCreate) => createAiPersona(input),
    onSuccess: () => invalidateConsumers(qc),
  })
}

export const useUpdateAiPersona = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (params: { personaId: string; input: AiPersonaUpdate }) =>
      updateAiPersona(params.personaId, params.input),
    onSuccess: () => invalidateConsumers(qc),
  })
}

export const useDeleteAiPersona = () => {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (personaId: string) => deleteAiPersona(personaId),
    onSuccess: () => invalidateConsumers(qc),
  })
}
