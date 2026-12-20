// Online logistic preference model. Its inputs are counts, never lecture text.
const axes = ['illustration', 'practice', 'example', 'detail']
const actions = {
  diagrams: { illustration: 1 },
  simpler: { illustration: 0, detail: 0, practice: 0 },
  examples: { example: 1 },
  recall: { practice: 1 },
  expand: { detail: 1 },
}
export const feedbackOptions = {
  diagrams: 'More diagrams',
  simpler: 'Less clutter',
  examples: 'Examples first',
  recall: 'More practice',
  expand: 'Show all details',
}
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
export function loadWeights(data) {
  const clean = {}
  for (const axis of axes) {
    const row = data?.[axis]
    clean[axis] = Array.from({ length: 8 }, (_, i) => (Number.isFinite(row?.[i]) ? clamp(row[i], -4, 4) : 0))
  }
  return clean
}
const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0)
export function learn(weights, features, action) {
  const updated = loadWeights(weights)
  if (!Object.hasOwn(actions, action)) return updated
  for (const [axis, target] of Object.entries(actions[action])) {
    const row = updated[axis]
    const estimate = 1 / (1 + Math.exp(-dot(row, features)))
    const step = (2.8 * (target - estimate)) / Math.max(1, dot(features, features))
    updated[axis] = row.map((value, i) => clamp(0.98 * value + step * features[i], -4, 4))
  }
  return updated
}

export function composition(facts, weights) {
  const count = (...labels) => facts.filter((f) => labels.includes(f.kind)).length
  const sequence = count('Derivation', 'Proof', 'Procedure', 'Mechanism', 'Chronology')
  const causal = count('Causes & effects', 'Reaction')
  const examples = count('Examples')
  const math = count('Equations & data', 'Notation')
  const density = Math.min(1, facts.reduce((a, f) => a + f.s.length, 0) / 510)
  const features = [
    0.75,
    density,
    sequence / facts.length,
    causal / facts.length,
    examples / facts.length,
    math / facts.length,
    count('Definitions') / facts.length,
    count('Supporting details', 'Slide text') / facts.length,
  ]
  const model = loadWeights(weights)
  const score = (axis) => dot(model[axis], features)
  const visual = score('illustration')
  const practice = score('practice')
  const detail = score('detail')
  const order = new Map()
  // Source order breaks ties. Keep the steps in a proof or experiment together.
  facts.forEach((f, i) => {
    let value = 1 - i / facts.length + 0.08 * f.score
    if (f.kind === 'Assumptions') value += 2
    if (f.kind === 'Examples') value += 3 * score('example')
    if (f.kind === 'Notation' && math > 1) value += 1
    if (f.kind === 'Exceptions & cautions') value -= 1
    order.set(f.kind, Math.max(order.get(f.kind) ?? -Infinity, value))
  })
  return {
    features,
    order,
    visual,
    detail,
    flowCount: clamp(Math.round(1 + visual + 0.34 * Math.max(causal - 1, 0)), 0, 3),
    recallCount: clamp(Math.round(2 + 1.45 * practice + Math.max(0, density - 0.4)), 0, 5),
    columns: math >= 2 && visual >= -0.5,
    fold: detail < -0.5 || (density > 0.83 && detail <= 0),
    focus:
      sequence >= 2
        ? 'Ordered explanation'
        : math >= 2
          ? 'Equations and units'
          : causal
            ? 'Cause and effect'
            : examples
              ? 'Example-led review'
              : 'Concept review',
  }
}
