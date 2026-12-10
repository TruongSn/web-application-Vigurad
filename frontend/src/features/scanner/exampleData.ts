import type { AnalysisResult, EngineInfo } from '../../lib/api/client'

// Test and demo backends declare themselves; without these markers the web cannot tell them apart.
// `.invalid` is a reserved top-level domain, so no real LLM endpoint can carry it.
export const isExampleResult = (provenance: AnalysisResult['provenance']) => provenance?.endpoint_host?.endsWith('.invalid') === true
export const isExampleEngine = (engine?: EngineInfo) => engine?.capabilities.includes('example_data') === true
