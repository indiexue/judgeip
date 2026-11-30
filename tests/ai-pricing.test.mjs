import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_PLANS,
  FX_RATES_PER_USD,
  PRICING_UPDATED_AT,
  cheapestRegion,
  formatCny,
  formatDeltaPct,
  highestRegion,
  toCny,
  usBaseline,
} from '../src/lib/ai-pricing.ts';

test('ai-pricing computes CNY strictly from FX_RATES_PER_USD without hand-coded drift', () => {
  assert.match(PRICING_UPDATED_AT, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(AI_PLANS.length, 5);

  for (const plan of AI_PLANS) {
    assert.ok(plan.prices.length >= 10, `${plan.id} should cover >=10 regions`);
    // Ensure service name does not duplicate the tier keyword at the end
    assert.ok(!plan.service.endsWith('Plus') && !plan.service.endsWith('Pro'), `${plan.id} service should not duplicate tier`);

    const us = usBaseline(plan);
    assert.ok(us, `${plan.id} must have a US baseline row`);
    assert.equal(us.vsUsPct, 0, `${plan.id} US baseline vsUsPct must be 0`);

    // Prices must be sorted ascending by cnyApprox
    for (let i = 1; i < plan.prices.length; i++) {
      assert.ok(
        plan.prices[i].cnyApprox >= plan.prices[i - 1].cnyApprox,
        `${plan.id} prices not sorted ascending at index ${i}`,
      );
    }

    const min = cheapestRegion(plan);
    const max = highestRegion(plan);
    assert.ok(min && max);
    assert.equal(min.vsLowestPct, 0);
    assert.ok(max.cnyApprox > min.cnyApprox);

    for (const p of plan.prices) {
      assert.ok(FX_RATES_PER_USD[p.currency] > 0, `missing FX rate for ${p.currency}`);
      assert.equal(p.cnyApprox, toCny(p.localAmount, p.currency), `${plan.id}/${p.region} cnyApprox mismatch`);
    }
  }
});

test('ai-pricing cheapest regions match 2026-11-30 verified App Store IAP leaders', () => {
  const byId = Object.fromEntries(AI_PLANS.map((p) => [p.id, p]));
  assert.equal(cheapestRegion(byId['chatgpt-plus'])?.region, 'Philippines');
  assert.equal(cheapestRegion(byId['claude-pro'])?.region, 'Pakistan');
  assert.equal(cheapestRegion(byId['gemini-advanced'])?.region, 'Indonesia');
  assert.equal(cheapestRegion(byId['grok-super'])?.region, 'Türkiye');
  assert.equal(cheapestRegion(byId['perplexity-pro'])?.region, 'Canada');
});

test('formatters produce clean CNY and delta strings', () => {
  assert.equal(formatCny(104.34), '¥104.34');
  assert.equal(formatDeltaPct(-21.6), '-22%');
  assert.equal(formatDeltaPct(0), '0%');
  assert.equal(formatDeltaPct(30.9), '+31%');
});
