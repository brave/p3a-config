import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import yaml from 'js-yaml';
import { z } from 'zod/v4';

// Valid cadence values
const validCadences = ['typical', 'express', 'slow'];

const customAttribute = 'custom_attribute';

// Valid attribute values
const validAttributes = [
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
  customAttribute
];

// Maximum list lengths; exceeding them fails the build
const maxAttributes = 8;
const maxAppendAttributes = 2;
const maxCustomAttributes = 4;

const intermediateDefinitionSchema = z.lazy(() => z.discriminatedUnion('type', [
  timePeriodEventsIntermediateSchema,
  prefIntermediateSchema,
  probeIntermediateSchema,
  bucketIntermediateSchema,
  valueMapIntermediateSchema,
  percentageIntermediateSchema,
]));

// Schema for time_period_events intermediate
const timePeriodEventsIntermediateSchema = z.object({
  type: z.literal('time_period_events'),
  storage_key: z.string().min(1),
  period_days: z.number().positive(),
  replace_today: z.boolean().optional(),
  report_highest: z.boolean().optional(),
  add_histogram_value: z.boolean().optional(),
  sources: z.array(intermediateDefinitionSchema).optional(),
}).strict();

// Schema for pref intermediate
const prefIntermediateSchema = z.object({
  type: z.literal('pref'),
  pref_name: z.string().min(1),
  use_profile_prefs: z.boolean(),
}).strict();

// Schema for probe intermediate
const probeIntermediateSchema = z.object({
  type: z.literal('probe'),
  histogram_name: z.string().min(1),
  filter: z.array(z.number()).optional(),
}).strict();

// Schema for bucket intermediate
const bucketIntermediateSchema = z.object({
  type: z.literal('bucket'),
  source: intermediateDefinitionSchema,
  buckets: z.array(z.number()).min(1),
}).strict();

// Schema for value_map intermediate
const valueMapIntermediateSchema = z.object({
  type: z.literal('value_map'),
  source: intermediateDefinitionSchema,
  map: z.record(z.string(), z.any()).refine(
    (obj) => Object.keys(obj).length > 0,
    { error: "map must not be empty" }
  ),
}).strict();

// Schema for percentage intermediate
const percentageIntermediateSchema = z.object({
  type: z.literal('percentage'),
  numerator: intermediateDefinitionSchema,
  denominator: intermediateDefinitionSchema,
  multiplier: z.number().optional(),
}).strict();

// Schema for the complete metric configuration
export const metricSchema = z.object({
  ephemeral: z.boolean().optional(),
  nebula: z.boolean().optional(),
  disable_country_strip: z.boolean().optional(),
  attributes: z.array(z.enum(validAttributes)).max(maxAttributes).optional(),
  append_attributes: z.array(z.enum(validAttributes)).max(maxAppendAttributes).optional(),
  record_activation_date: z.boolean().optional(),
  activation_metric_name: z.string().optional(),
  cadence: z.enum(validCadences).optional(),
  priority: z.boolean().optional(),
  custom_attributes: z.array(z.string().min(1)).max(maxCustomAttributes).optional(),
  definition: intermediateDefinitionSchema.and(z.object({
    min_version: z.string().optional(),
  }).strict()).optional(),
}).strict().refine(
  (data) => !(data.definition && !data.cadence),
  {
    error: "cadence must be defined if definition is present",
    path: ["cadence"],
  }
).refine(
  (data) => !(data.attributes && data.append_attributes),
  {
    error: "attributes and append_attributes cannot both be defined",
    path: ["append_attributes"],
  }
).refine(
  (data) => {
    const used = (data.attributes ?? data.append_attributes ?? [])
      .filter(attribute => attribute === customAttribute).length;
    return used === (data.custom_attributes?.length ?? 0);
  },
  {
    error: "the number of custom_attribute entries must equal the number of custom_attributes keys",
    path: ["custom_attributes"],
  }
);

export function buildManifest(metricsDir) {
  const metricFiles = fs.readdirSync(metricsDir).filter(file => file.endsWith('.yaml')).sort();
  const metrics = {};
  const errors = [];

  for (const file of metricFiles) {
    const fileContent = fs.readFileSync(path.join(metricsDir, file), 'utf8');

    try {
      const metricData = yaml.load(fileContent);
      const metricName = path.basename(file, '.yaml');

      const result = metricSchema.safeParse(metricData);
      if (!result.success) {
        const messages = result.error && result.error.issues
          ? result.error.issues.map(issue => `${issue.message} at ${issue.path.join('.')}`)
          : [String(result.error)];
        errors.push({ file, messages });
        continue;
      }

      metrics[metricName] = metricData;
    } catch (error) {
      errors.push({ file, messages: [String(error)] });
    }
  }

  return { manifest: { metrics }, errors };
}

function main() {
  const { manifest, errors } = buildManifest(
    path.join(import.meta.dirname, 'metrics'));

  if (errors.length > 0) {
    for (const { file, messages } of errors) {
      console.error(`Validation errors in ${file}:`);
      messages.forEach(message => console.error(`  - ${message}`));
    }
    console.error('Build failed due to validation errors');
    process.exit(1);
  }

  const distDir = path.join(import.meta.dirname, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  fs.writeFileSync(path.join(distDir, 'p3a_manifest.json'), JSON.stringify(manifest));

  console.log(`Generated p3a_manifest.json with ${Object.keys(manifest.metrics).length} metrics`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
