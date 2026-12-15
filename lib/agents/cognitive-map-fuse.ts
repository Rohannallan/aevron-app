/**
 * Hard-fuse linguistic overlap axes into cognitive_map.
 * Used by thinker-model-synthesiser (Edge copy must stay in sync).
 *
 * Fuse gate is 0.5 — thin-data linguistic (capped at 0.4) does not overwrite the map.
 * Map wins only when it disagrees AND has strictly higher confidence than linguistic.
 */

export const LINGUISTIC_FUSE_GATE = 0.5

export type FuseConfidenceField<T extends string = string> = {
  value: T
  confidence: number
}

export type FuseLinguisticAxes = {
  reasoning_pattern?: FuseConfidenceField
  reasoning_direction?: FuseConfidenceField
  epistemic_stance?: FuseConfidenceField
}

export type FuseCognitiveAxes = {
  thinking_style: FuseConfidenceField
  reasoning_direction: FuseConfidenceField
  epistemic_stance: FuseConfidenceField
}

function fuseAxis(
  mapField: FuseConfidenceField,
  lingField: FuseConfidenceField | undefined
): FuseConfidenceField {
  if (
    lingField == null ||
    typeof lingField.confidence !== 'number' ||
    lingField.confidence < LINGUISTIC_FUSE_GATE ||
    typeof lingField.value !== 'string' ||
    !lingField.value.trim()
  ) {
    return mapField
  }

  // Stronger contradicting map evidence wins.
  if (
    mapField.confidence > lingField.confidence &&
    mapField.value !== lingField.value
  ) {
    return mapField
  }

  return {
    value: lingField.value,
    confidence: Math.max(mapField.confidence, lingField.confidence),
  }
}

/**
 * Apply linguistic → map hard fuse on the three overlap axes.
 * Returns a new object; does not mutate inputs.
 */
export function hardFuseLinguisticIntoCognitiveAxes<T extends FuseCognitiveAxes>(
  map: T,
  linguistic: FuseLinguisticAxes | null | undefined
): T {
  if (linguistic == null) return map

  return {
    ...map,
    thinking_style: fuseAxis(map.thinking_style, linguistic.reasoning_pattern),
    reasoning_direction: fuseAxis(map.reasoning_direction, linguistic.reasoning_direction),
    epistemic_stance: fuseAxis(map.epistemic_stance, linguistic.epistemic_stance),
  }
}
