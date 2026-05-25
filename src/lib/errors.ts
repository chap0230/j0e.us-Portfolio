/**
 * Typed error classes used by the Lambda handlers.
 *
 * The shared error handler in `handle-error.ts` maps these classes to their
 * corresponding HTTP status codes and `ApiError` response bodies.
 *
 * Per Requirement 15.5, the messages on these errors are surfaced verbatim
 * in HTTP responses; callers MUST NOT include stack traces, infrastructure
 * identifiers, or other internal details in the message strings.
 *
 * Requirements: 15.5
 */

/**
 * 400 — request failed validation (missing required field, value out of range,
 * malformed input, etc.).
 *
 * The constructor accepts either a single `field` name (for one-off failures
 * such as a malformed query parameter) or a `fieldErrors` record mapping field
 * name → human-readable message (for entity validators that surface multiple
 * field-level problems in one response). Both forms are mutually exclusive;
 * exactly one is set on a given instance.
 */
export class ValidationError extends Error {
  public readonly field: string | undefined;
  public readonly fieldErrors: Record<string, string> | undefined;

  constructor(
    message: string,
    fieldOrErrors?: string | Record<string, string>,
  ) {
    super(message);
    this.name = 'ValidationError';
    if (typeof fieldOrErrors === 'string') {
      this.field = fieldOrErrors;
    } else if (fieldOrErrors !== undefined && fieldOrErrors !== null) {
      this.fieldErrors = fieldOrErrors;
    }
  }
}

/**
 * 404 — requested resource does not exist (or is not visible to the caller,
 * e.g. an unpublished post requested through the public read API).
 */
export class NotFoundError extends Error {
  constructor(message: string = 'Not found') {
    super(message);
    this.name = 'NotFoundError';
  }
}

/**
 * 409 — attempt to publish a post whose slug is already in use by a different
 * post. Surfaced by the repository layer when DynamoDB rejects the conditional
 * `PutItem` on the `SLUG#<slug>` lookup record (see Requirement 9.13).
 */
export class SlugConflictError extends Error {
  public readonly slug: string | undefined;

  constructor(message: string = 'Slug already in use', slug?: string) {
    super(message);
    this.name = 'SlugConflictError';
    this.slug = slug;
  }
}

/**
 * 500 — fallback error class for a `TransactWriteItems` cancellation that
 * tripped one or more conditional checks but does not map to a single,
 * known scenario (e.g. {@link SlugConflictError}).
 *
 * Audit reference: 1.12 — the repository historically inspected only a
 * single transact-item index when classifying a `TransactionCanceledException`,
 * which would mask concurrent multi-condition failures. This class carries
 * the full set of failed indices so future write paths that introduce
 * additional conditional checks can surface them without having to rewrite
 * the error-classification logic. Currently unused at runtime — kept as a
 * forward-looking hook so the helper that produces the index list has a
 * concrete consumer in this module.
 */
export class MultiConditionalCheckError extends Error {
  public readonly failedIndices: readonly number[];

  constructor(message: string, failedIndices: readonly number[]) {
    super(message);
    this.name = 'MultiConditionalCheckError';
    this.failedIndices = failedIndices;
  }
}
