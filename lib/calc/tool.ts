/**
 * Shared `calculate` client tool — Access mode 1 of lib/calc/engine.ts.
 *
 * Explorer holds this natively in its stream/buffered tool loop.
 * Output agents (Analyst, Validator, Advisor, Explainer, Executor,
 * Developer, Signal, Synthesiser, Meridian) go through
 * completeWithCalculateTool so they cannot inline-arithmetic.
 *
 * Currency conversion is not an operation here — a live rate is a
 * retrieved fact, then a plain multiply.
 */
import { getAnthropic } from '@/lib/anthropic/client'
import type Anthropic from '@anthropic-ai/sdk'
import {
  CALC_OPERATIONS,
  type CalcArgs,
  type CalcOperationName,
} from '@/lib/calc/engine'

export const CALC_MANDATORY_INSTRUCTION =
  'MANDATORY CALCULATION: any arithmetic in this turn (percentage change, growth, ratio, compound growth, unit conversion, date math) must go through the calculate tool — do not compute inline, do not state a computed number without a matching calculate tool call.'

export const MAX_CALCULATE_TOOL_ITERATIONS = 5

export type CalculateToolResult = { content: string; is_error: boolean }

export const CALCULATE_TOOL = {
  name: 'calculate' as const,
  description:
    'Perform an exact arithmetic calculation. Use this whenever you state a computed number — percentage change, growth, ratio, compound growth, unit conversion, or date math — instead of computing inline. Operations: add {a,b}, subtract {a,b}, multiply {a,b}, divide {a,b}, power {base,exponent}, percentage_change {from,to} -> ((to-from)/from)*100, ratio {a,b} -> a/b, compound_growth {principal,rate,periods} -> principal*(1+rate)^periods (rate as decimal, e.g. 0.05 for 5%), convert_unit {value,from_unit,to_unit} (length: m/km/mi/ft, mass: kg/lb, time: hours/days), date_diff {date1,date2} (ISO 8601 dates, returns integer days from date1 to date2), date_add {date,days} (ISO 8601 date, returns ISO date string). For "today" / deadlines, use the calendar date from WORLD CLOCK as the ISO date — do not guess the current date.',
  input_schema: {
    type: 'object' as const,
    properties: {
      operation: {
        type: 'string' as const,
        enum: Object.keys(CALC_OPERATIONS),
        description: 'Which calculation to perform.',
      },
      args: {
        type: 'object' as const,
        description:
          'Arguments for the chosen operation — see the tool description for the exact keys each operation expects.',
      },
    },
    required: ['operation', 'args'],
  },
}

/**
 * Executes a `calculate` tool_use's parsed input against CALC_OPERATIONS.
 * On failure the model sees the error and can retry with corrected args.
 */
export function executeCalculateTool(input: unknown): CalculateToolResult {
  if (typeof input !== 'object' || input === null) {
    return {
      content: 'Invalid tool input: expected an object with "operation" and "args".',
      is_error: true,
    }
  }
  const { operation, args } = input as { operation?: unknown; args?: unknown }
  if (typeof operation !== 'string' || !(operation in CALC_OPERATIONS)) {
    return {
      content: `Unknown operation "${String(operation)}". Valid operations: ${Object.keys(CALC_OPERATIONS).join(', ')}.`,
      is_error: true,
    }
  }
  if (typeof args !== 'object' || args === null) {
    return { content: 'Missing or invalid "args" object.', is_error: true }
  }
  try {
    const result = CALC_OPERATIONS[operation as CalcOperationName].run(args as CalcArgs)
    return { content: String(result), is_error: false }
  } catch (err) {
    return { content: err instanceof Error ? err.message : String(err), is_error: true }
  }
}

function mergeCalculateTool(
  tools: Anthropic.MessageCreateParamsNonStreaming['tools']
): NonNullable<Anthropic.MessageCreateParamsNonStreaming['tools']> {
  const existing = tools ?? []
  if (existing.some((t) => 'name' in t && t.name === 'calculate')) return existing
  return [...existing, CALCULATE_TOOL]
}

function appendCalcInstruction(
  system: Anthropic.MessageCreateParamsNonStreaming['system']
): Anthropic.MessageCreateParamsNonStreaming['system'] {
  const block = { type: 'text' as const, text: CALC_MANDATORY_INSTRUCTION }
  if (system == null) return [block]
  if (typeof system === 'string') {
    if (system.includes('MANDATORY CALCULATION')) return system
    return [{ type: 'text' as const, text: system }, block]
  }
  if (system.some((s) => 'text' in s && s.text.includes('MANDATORY CALCULATION'))) {
    return system
  }
  return [...system, block]
}

/**
 * Non-streaming messages.create with the calculate client-tool loop.
 * Use this for every output-agent generation call (not search, not
 * classification). Explorer keeps its own stream loop and imports
 * CALCULATE_TOOL / executeCalculateTool from here.
 */
export async function completeWithCalculateTool(
  params: Anthropic.MessageCreateParamsNonStreaming,
  logLabel = 'agent'
): Promise<Anthropic.Message> {
  const client = getAnthropic()
  const tools = mergeCalculateTool(params.tools)
  const system = appendCalcInstruction(params.system)
  let messages: Anthropic.MessageParam[] = [...params.messages]

  for (let i = 0; i < MAX_CALCULATE_TOOL_ITERATIONS; i++) {
    const msg = await client.messages.create({
      ...params,
      stream: false,
      system,
      tools,
      messages,
    })

    if (msg.stop_reason !== 'tool_use') {
      if (i > 0) {
        console.log(
          `[calc] done label=${logLabel} iterations=${i + 1} stop=${msg.stop_reason}`
        )
      }
      return msg
    }

    const uses = msg.content.filter(
      (b): b is Anthropic.ToolUseBlock =>
        b.type === 'tool_use' && b.name === 'calculate'
    )
    if (uses.length === 0) {
      console.warn(`[calc] tool_use without calculate label=${logLabel} — stopping`)
      return msg
    }

    const ops = uses.map((u) => {
      const input = u.input as { operation?: unknown }
      return typeof input.operation === 'string' ? input.operation : '?'
    })
    console.log(
      `[calc] tool_use label=${logLabel} iteration=${i + 1} ops=${ops.join(',')}`
    )

    const results: Anthropic.ToolResultBlockParam[] = uses.map((u) => {
      const result = executeCalculateTool(u.input)
      return {
        type: 'tool_result',
        tool_use_id: u.id,
        content: result.content,
        is_error: result.is_error,
      }
    })

    messages = [
      ...messages,
      { role: 'assistant', content: msg.content },
      { role: 'user', content: results },
    ]
  }

  console.warn(`[calc] max iterations label=${logLabel} — forcing final text`)
  return client.messages.create({
    ...params,
    stream: false,
    system,
    tools,
    messages: [
      ...messages,
      {
        role: 'user',
        content:
          'Do not call tools. Produce the final response now using the calculation results already returned.',
      },
    ],
    tool_choice: { type: 'none' },
  })
}
