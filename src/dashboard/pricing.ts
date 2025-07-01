/**
 * Anthropic Model Pricing
 *
 * Input token pricing per 1M tokens (USD).
 * Only input tokens matter since snipsnip only prunes the request — output is untouched.
 */

/** Input cost per 1M tokens in USD */
const MODEL_PRICING: Record<string, number> = {
  'claude-sonnet-4-5-20250929': 3.00,
  'claude-opus-4-6': 15.00,
  'claude-haiku-4-5-20251001': 0.80,
};

const FALLBACK_PRICE = 3.00; // Sonnet pricing as default

/**
 * Estimate the cost saved by pruning tokens for a given model.
 *
 * @param model - The model identifier from the API request
 * @param tokensSaved - Number of input tokens pruned
 * @returns Estimated cost saved in USD
 */
export function estimateCostSaved(model: string, tokensSaved: number): number {
  const pricePerMillion = MODEL_PRICING[model] ?? FALLBACK_PRICE;
  return (tokensSaved / 1_000_000) * pricePerMillion;
}
