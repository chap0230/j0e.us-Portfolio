/**
 * Shared HTTP response helpers for the Lambda handlers.
 *
 *  - `jsonResponse(status, body, extraHeaders?)` builds a structured
 *    API Gateway v2 response with a JSON body and `Content-Type: application/json`.
 *
 *  - `handleError(err)` maps thrown errors to standardised `ApiError`
 *    responses. Per Requirement 15.5, this function NEVER includes stack
 *    traces, infrastructure identifiers, or implementation specifics in the
 *    response body; unhandled errors are logged server-side and surfaced as a
 *    generic 500 to the caller.
 *
 * Requirements: 15.5
 */

import type { APIGatewayProxyStructuredResultV2 } from 'aws-lambda';

import type { ApiError } from '../types/index';
import { NotFoundError, SlugConflictError, ValidationError } from './errors';

/**
 * Build a structured API Gateway v2 response with a JSON body. Any
 * additional headers supplied by the caller are merged on top of the default
 * `Content-Type: application/json` header.
 */
export function jsonResponse(
  status: number,
  body: unknown,
  extraHeaders: Record<string, string> = {},
): APIGatewayProxyStructuredResultV2 {
  return {
    statusCode: status,
    headers: {
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    body: JSON.stringify(body),
  };
}

/**
 * Map an unknown thrown value to a standard `ApiError` response.
 *
 * | Error class       | Status | code              |
 * |-------------------|--------|-------------------|
 * | ValidationError   | 400    | VALIDATION_ERROR  |
 * | NotFoundError     | 404    | NOT_FOUND         |
 * | SlugConflictError | 409    | SLUG_CONFLICT     |
 * | (anything else)   | 500    | INTERNAL_ERROR    |
 *
 * Unhandled errors are logged via `console.error` for operational visibility
 * but NEVER returned to the caller.
 */
export function handleError(err: unknown): APIGatewayProxyStructuredResultV2 {
  if (err instanceof ValidationError) {
    const body: ApiError = {
      error: { code: 'VALIDATION_ERROR', message: err.message },
    };
    // Surface field-level error map when the validator threw with one. This
    // gives the Admin UI everything it needs to render field-level error
    // indicators without a second round trip. Single-field failures (which
    // carry only `field`) are not promoted into `fieldErrors`; the field name
    // is already encoded in the message string.
    if (err.fieldErrors) {
      body.error.fieldErrors = err.fieldErrors;
    }
    return jsonResponse(400, body);
  }

  if (err instanceof NotFoundError) {
    const body: ApiError = {
      error: { code: 'NOT_FOUND', message: err.message },
    };
    return jsonResponse(404, body);
  }

  if (err instanceof SlugConflictError) {
    const body: ApiError = {
      error: { code: 'SLUG_CONFLICT', message: err.message },
    };
    return jsonResponse(409, body);
  }

  // Unexpected error — log for operations, return a generic 500.
  // eslint-disable-next-line no-console
  console.error('[handleError] unhandled error', err);
  const body: ApiError = {
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An internal error occurred',
    },
  };
  return jsonResponse(500, body);
}
