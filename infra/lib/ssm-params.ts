/**
 * Shared SSM Parameter Store names used to break cross-stack circular
 * dependencies.  Keeping these in a tiny standalone module means ApiStack
 * can reference the same constant FrontendStack writes to without importing
 * the entire FrontendStack construct (and dragging in CDK CloudFront types).
 *
 * Audit finding: 4.13
 */

/**
 * Build the parameter name used by FrontendStack to publish the live
 * CloudFront distribution ID.  ApiStack's WriteHandler reads this at cold
 * start to issue targeted cache invalidations on publish/unpublish.
 *
 * Parameterised by `namePrefix` (from `site-config`) so two installations
 * in the same account can coexist without overwriting each other's
 * parameter values.
 *
 * The value is a plain `String` parameter (not `SecureString`) — distribution
 * IDs are non-sensitive identifiers that already appear in CloudFront's
 * public invalidation logs.
 */
export function distributionIdSsmParamName(namePrefix: string): string {
  return `/${namePrefix}/cloudfront/distribution-id`;
}
