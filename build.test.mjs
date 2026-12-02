import assert from 'node:assert/strict';
import path from 'node:path';
import { describe, test } from 'node:test';
import { buildManifest, metricSchema } from './build.mjs';

const probe = { type: 'probe', histogram_name: 'Brave.Test.Probe' };

const valid = (config) => {
  const result = metricSchema.safeParse(config);
  assert.ok(result.success, result.success ? '' : JSON.stringify(result.error.issues));
};

const invalid = (config) => {
  assert.equal(metricSchema.safeParse(config).success, false);
};

describe('metricSchema top-level fields', () => {
  test('accepts an empty config', () => valid({}));

  test('accepts every boolean field', () => {
    valid({
      ephemeral: true,
      nebula: true,
      disable_country_strip: true,
      record_activation_date: true,
      priority: true,
    });
  });

  test('rejects non-boolean values for boolean fields', () => {
    for (const field of ['ephemeral', 'nebula', 'disable_country_strip', 'record_activation_date', 'priority']) {
      invalid({ [field]: 'true' });
    }
  });

  test('rejects unknown top-level fields', () => invalid({ unknown_field: true }));

  test('rejects the removed constellation_only field', () => invalid({ constellation_only: true }));

  test('accepts activation_metric_name', () => valid({ activation_metric_name: 'Brave.Other.Metric' }));
});

describe('cadence', () => {
  test('accepts valid cadences', () => {
    for (const cadence of ['typical', 'express', 'slow']) {
      valid({ cadence });
    }
  });

  test('rejects an invalid cadence', () => invalid({ cadence: 'daily' }));

  test('requires cadence when definition is present', () => invalid({ definition: probe }));

  test('accepts definition with cadence', () => valid({ cadence: 'typical', definition: probe }));
});

describe('attributes', () => {
  const allAttributes = [
    'answer_index',
    'version',
    'yoi',
    'channel',
    'platform',
    'country_code',
    'woi',
    'general_platform',
    'region',
    'subregion',
    'ref',
    'dtoi',
    'dtoa',
    'locale_country_code',
    'woa',
    'is_browser_default',
    'custom_attribute',
  ];

  test('accepts every known attribute in attributes and append_attributes', () => {
    for (const attribute of allAttributes) {
      const config = attribute === 'custom_attribute' ? { custom_attributes: ['a'] } : {};
      valid({ ...config, attributes: [attribute] });
      valid({ ...config, append_attributes: [attribute] });
    }
  });

  test('rejects unknown attributes', () => {
    invalid({ attributes: ['bogus'] });
    invalid({ append_attributes: ['bogus'] });
  });

  test('rejects defining both attributes and append_attributes', () => {
    invalid({ attributes: ['platform'], append_attributes: ['ref'] });
  });

  test('allows up to 8 attributes', () => {
    valid({ attributes: allAttributes.slice(0, 8) });
    invalid({ attributes: allAttributes.slice(0, 9) });
  });

  test('allows up to 2 append_attributes', () => {
    valid({ append_attributes: ['ref', 'region'] });
    invalid({ append_attributes: ['ref', 'region', 'subregion'] });
  });
});

describe('custom_attributes', () => {
  const withKeys = (keys) => ({
    attributes: keys.map(() => 'custom_attribute'),
    custom_attributes: keys,
  });

  test('accepts up to 4 string keys', () => valid(withKeys(['a', 'b', 'c', 'd'])));

  test('rejects more than 4 keys', () => invalid(withKeys(['a', 'b', 'c', 'd', 'e'])));

  test('rejects non-string keys', () => invalid(withKeys(['a', 1])));

  test('rejects empty keys', () => invalid(withKeys([''])));

  test('rejects a non-list value', () => {
    invalid({ attributes: ['custom_attribute'], custom_attributes: 'a' });
  });

  test('rejects custom_attribute without custom_attributes', () => {
    invalid({ attributes: ['custom_attribute'] });
    invalid({ append_attributes: ['custom_attribute'] });
  });

  test('rejects more custom_attribute entries than keys', () => {
    invalid({
      attributes: ['custom_attribute', 'custom_attribute'],
      custom_attributes: ['a'],
    });
    invalid({
      append_attributes: ['custom_attribute', 'custom_attribute'],
      custom_attributes: ['a'],
    });
  });

  test('rejects more keys than custom_attribute entries', () => {
    invalid({ attributes: ['platform'], custom_attributes: ['a'] });
    invalid({
      attributes: ['custom_attribute'],
      custom_attributes: ['a', 'b'],
    });
    invalid({ custom_attributes: ['a'] });
  });

  test('accepts custom_attribute in append_attributes with a matching key', () => {
    valid({ append_attributes: ['custom_attribute'], custom_attributes: ['a'] });
  });
});

describe('definitions', () => {
  const withDefinition = (definition) => ({ cadence: 'typical', definition });

  test('accepts min_version on the root definition', () => {
    valid(withDefinition({ ...probe, min_version: '1.60.0' }));
  });

  test('accepts a probe with a filter', () => {
    valid(withDefinition({ ...probe, filter: [1, 2, 3] }));
  });

  test('accepts a pref', () => {
    valid(withDefinition({ type: 'pref', pref_name: 'a.b', use_profile_prefs: true }));
  });

  test('rejects a pref without use_profile_prefs', () => {
    invalid(withDefinition({ type: 'pref', pref_name: 'a.b' }));
  });

  test('rejects an unknown definition type', () => {
    invalid(withDefinition({ type: 'nope' }));
  });

  test('rejects unknown fields in a definition', () => {
    invalid(withDefinition({ ...probe, extra: 1 }));
  });

  test('accepts time_period_events with nested sources', () => {
    valid(withDefinition({
      type: 'time_period_events',
      storage_key: 'key',
      period_days: 7,
      replace_today: true,
      report_highest: false,
      add_histogram_value: true,
      sources: [probe],
    }));
  });

  test('rejects time_period_events with a non-positive period', () => {
    invalid(withDefinition({ type: 'time_period_events', storage_key: 'key', period_days: 0 }));
  });

  test('accepts a bucket of time_period_events', () => {
    valid(withDefinition({
      type: 'bucket',
      buckets: [1, 5, 10],
      source: { type: 'time_period_events', storage_key: 'key', period_days: 7 },
    }));
  });

  test('rejects a bucket without buckets', () => {
    invalid(withDefinition({ type: 'bucket', buckets: [], source: probe }));
  });

  test('accepts a value_map', () => {
    valid(withDefinition({ type: 'value_map', map: { enabled: 1 }, source: probe }));
  });

  test('rejects an empty value_map', () => {
    invalid(withDefinition({ type: 'value_map', map: {}, source: probe }));
  });

  test('accepts a percentage', () => {
    valid(withDefinition({
      type: 'percentage',
      multiplier: 100,
      numerator: probe,
      denominator: probe,
    }));
  });

  test('rejects a percentage without a denominator', () => {
    invalid(withDefinition({ type: 'percentage', numerator: probe }));
  });
});

describe('buildManifest', () => {
  const fixtures = path.join(import.meta.dirname, 'test', 'fixtures');

  test('builds a manifest keyed by filename without extension', () => {
    const { manifest, errors } = buildManifest(path.join(fixtures, 'valid'));
    assert.deepEqual(errors, []);
    assert.deepEqual(manifest, {
      metrics: {
        'Test.Minimal': { ephemeral: true },
        'Test.Full': {
          ephemeral: false,
          nebula: true,
          disable_country_strip: true,
          priority: true,
          record_activation_date: true,
          activation_metric_name: 'Test.Minimal',
          attributes: ['answer_index', 'platform', 'custom_attribute'],
          custom_attributes: ['fixture_key'],
          cadence: 'express',
          definition: {
            type: 'bucket',
            min_version: '1.60.0',
            buckets: [1, 3],
            source: {
              type: 'time_period_events',
              storage_key: 'fixture',
              period_days: 7,
              sources: [{ type: 'probe', histogram_name: 'Test.Probe' }],
            },
          },
        },
      },
    });
  });

  test('reports errors per file and omits invalid metrics', () => {
    const { manifest, errors } = buildManifest(path.join(fixtures, 'invalid'));
    assert.deepEqual(
      errors.map(error => error.file).sort(),
      [
        'Test.BadCadence.yaml',
        'Test.BrokenYaml.yaml',
        'Test.UnmatchedCustomAttribute.yaml',
      ]);
    assert.deepEqual(manifest, { metrics: { 'Test.StillValid': { cadence: 'slow' } } });
  });
});
