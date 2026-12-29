const { z }: typeof import('zod') = require('zod');

const messages = {
  INVALID: [400, 'Invalid building list data'],
  NOT_FOUND: [404, 'Building list resource not found'],
  STALE: [409, 'Building list resource has changed'],
  DUPLICATE: [409, 'Duplicate building list resource'],
  NONEMPTY: [409, 'The category still contains lists'],
  BUILDING_NOT_FOUND: [404, 'Building not found'],
  PHOTO_LIMIT: [409, 'Photo limit reached'],
  PHOTO_SIZE: [413, 'Image exceeds the file or pixel limit'],
  PHOTO_FORMAT: [415, 'Unsupported or invalid image']
} as const;

class BuildingListError extends Error {
  status: number;
  code: string;

  constructor(key: keyof typeof messages) {
    const [status, message] = messages[key];
    super(message);
    this.status = status;
    this.code = 'ERR_LIST_' + key;
  }
}

function parse<T>(schema: import('zod').ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new BuildingListError('INVALID');
  return result.data;
}

const text = (limit: number) =>
  z
    .string()
    .trim()
    .max(limit)
    .refine((value) => !value.includes('\0'));
const title = text(180).min(1);
const description = text(5000).default('');
const id = z.uuid();
const version = z.int().positive().max(2147483647);
const caption = text(320);

const schemas = {
  id,
  version,
  contentRevision: z.string().regex(/^[a-f0-9]{64}$/),
  queryVersion: z
    .string()
    .regex(/^[1-9]\d*$/)
    .transform(Number)
    .pipe(version),
  caption,
  photo: z.strictObject({ version, caption }),
  category: z.strictObject({ title, description }),
  list: z.strictObject({
    title,
    description,
    categoryId: id.nullable().default(null),
    edition: text(48).default(''),
    period: text(64).default(''),
    published: z.boolean().default(false)
  }),
  entry: z.strictObject({
    listId: id,
    osmType: z.enum(['way', 'relation']),
    osmId: z.int().positive(),
    title: text(180).default(''),
    description,
    status: z.enum(['participant', 'nominee', 'winner']).default('participant'),
    rank: z.int().min(1).max(9999).nullable().default(null),
    nomination: text(180).default('')
  })
};

module.exports = { BuildingListError, schemas, parse };
