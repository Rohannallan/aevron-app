/**
 * Shared calculation engine — a fixed whitelist of pure, deterministic
 * arithmetic functions. Two access modes:
 *
 * 1. Live Anthropic `calculate` tool (lib/calc/tool.ts) — Explorer stream
 *    loop and output-agent generation via completeWithCalculateTool.
 * 2. Direct TypeScript import — server code (verification gate, finance
 *    calcs) calls CALC_OPERATIONS[op].run(args) with zero model round-trip.
 *
 * Zero dependencies on the explorer/agents layer (no circular-import risk
 * with explorer-verification-gate.ts).
 *
 * Explicitly excluded: no currency/exchange-rate conversion (rates drift
 * and require a live source), no statistics/regression/forecasting (this
 * is arithmetic, not analysis).
 */

export type CalcOperationName =
  | 'add'
  | 'subtract'
  | 'multiply'
  | 'divide'
  | 'power'
  | 'percentage_change'
  | 'ratio'
  | 'compound_growth'
  | 'convert_unit'
  | 'date_diff'
  | 'date_add'

export type CalcArgs = Record<string, unknown>
export type CalcResult = number | string

export class CalcError extends Error {}

function num(args: CalcArgs, key: string): number {
  const v = args[key]
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new CalcError(`"${key}" must be a finite number, got ${JSON.stringify(v)}`)
  }
  return v
}

function str(args: CalcArgs, key: string): string {
  const v = args[key]
  if (typeof v !== 'string' || v.length === 0) {
    throw new CalcError(`"${key}" must be a non-empty string, got ${JSON.stringify(v)}`)
  }
  return v
}

// ─── Unit conversion ────────────────────────────────────────────────────────
// Each dimension table maps a unit name to how many base-units one unit of
// it equals. Dimensions never mix (e.g. km <-> kg is rejected).
const LENGTH_TO_METERS: Record<string, number> = { m: 1, km: 1000, mi: 1609.344, ft: 0.3048 }
const MASS_TO_KG: Record<string, number> = { kg: 1, lb: 0.45359237 }
const TIME_TO_HOURS: Record<string, number> = { hours: 1, days: 24 }
const UNIT_DIMENSIONS: Array<Record<string, number>> = [LENGTH_TO_METERS, MASS_TO_KG, TIME_TO_HOURS]

function convertUnit(args: CalcArgs): number {
  const value = num(args, 'value')
  const fromUnit = str(args, 'from_unit')
  const toUnit = str(args, 'to_unit')
  const dimension = UNIT_DIMENSIONS.find((d) => fromUnit in d && toUnit in d)
  if (!dimension) {
    throw new CalcError(
      `"${fromUnit}" and "${toUnit}" are not both in a supported dimension (length: m/km/mi/ft, mass: kg/lb, time: hours/days)`
    )
  }
  return (value * dimension[fromUnit]) / dimension[toUnit]
}

// ─── Date math ───────────────────────────────────────────────────────────────

function parseIsoDate(value: string, key: string): Date {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) {
    throw new CalcError(`"${key}" is not a valid ISO 8601 date: "${value}"`)
  }
  return d
}

function dateDiff(args: CalcArgs): number {
  const d1 = parseIsoDate(str(args, 'date1'), 'date1')
  const d2 = parseIsoDate(str(args, 'date2'), 'date2')
  const msPerDay = 24 * 60 * 60 * 1000
  return Math.round((d2.getTime() - d1.getTime()) / msPerDay)
}

function dateAdd(args: CalcArgs): string {
  const d = parseIsoDate(str(args, 'date'), 'date')
  const days = num(args, 'days')
  const result = new Date(d.getTime() + days * 24 * 60 * 60 * 1000)
  return result.toISOString().slice(0, 10)
}

// ─── Registry ────────────────────────────────────────────────────────────────

export const CALC_OPERATIONS: Record<
  CalcOperationName,
  { description: string; run: (args: CalcArgs) => CalcResult }
> = {
  add: {
    description: '{a, b} -> a + b',
    run: (args) => num(args, 'a') + num(args, 'b'),
  },
  subtract: {
    description: '{a, b} -> a - b',
    run: (args) => num(args, 'a') - num(args, 'b'),
  },
  multiply: {
    description: '{a, b} -> a * b',
    run: (args) => num(args, 'a') * num(args, 'b'),
  },
  divide: {
    description: '{a, b} -> a / b',
    run: (args) => {
      const b = num(args, 'b')
      if (b === 0) throw new CalcError('divide: "b" cannot be zero')
      return num(args, 'a') / b
    },
  },
  power: {
    description: '{base, exponent} -> base ^ exponent',
    run: (args) => Math.pow(num(args, 'base'), num(args, 'exponent')),
  },
  percentage_change: {
    description: '{from, to} -> ((to - from) / from) * 100',
    run: (args) => {
      const from = num(args, 'from')
      if (from === 0) throw new CalcError('percentage_change: "from" cannot be zero')
      return ((num(args, 'to') - from) / from) * 100
    },
  },
  ratio: {
    description: '{a, b} -> a / b',
    run: (args) => {
      const b = num(args, 'b')
      if (b === 0) throw new CalcError('ratio: "b" cannot be zero')
      return num(args, 'a') / b
    },
  },
  compound_growth: {
    description:
      '{principal, rate, periods} -> principal * (1 + rate) ^ periods (rate as decimal, e.g. 0.05 for 5%)',
    run: (args) => num(args, 'principal') * Math.pow(1 + num(args, 'rate'), num(args, 'periods')),
  },
  convert_unit: {
    description:
      '{value, from_unit, to_unit} -> converted value (length: m/km/mi/ft, mass: kg/lb, time: hours/days)',
    run: convertUnit,
  },
  date_diff: {
    description: '{date1, date2} -> integer days from date1 to date2 (ISO 8601 dates)',
    run: dateDiff,
  },
  date_add: {
    description: '{date, days} -> ISO date string, date + days',
    run: dateAdd,
  },
}
