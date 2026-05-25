/**
 * Unit tests for the CloudFront cache invalidation helper
 * (`src/lib/invalidation.ts`).
 *
 * The Invalidator is a thin wrapper around CloudFrontClient.send(). These
 * tests inject a stub client so we can assert exactly what command is issued
 * and verify the swallow-errors behaviour.
 *
 * Validates Requirements: 9.7, 9.8, 9.10
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateInvalidationCommand } from '@aws-sdk/client-cloudfront';
import { GetParameterCommand } from '@aws-sdk/client-ssm';

import {
  createCloudFrontInvalidator,
  getDefaultInvalidator,
  resetDefaultInvalidator,
  resolveDistributionId,
} from '../lib/invalidation';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface SendCall {
  command: CreateInvalidationCommand;
}

function makeStubClient(handler: (call: SendCall) => unknown = () => ({})) {
  const calls: SendCall[] = [];
  return {
    calls,
    send: vi.fn(async (command: CreateInvalidationCommand) => {
      const call: SendCall = { command };
      calls.push(call);
      return handler(call);
    }),
  };
}

const DISTRIBUTION_ID = 'EDISTRIBUTIONTEST';

// ---------------------------------------------------------------------------
// invalidatePostPaths — happy path
// ---------------------------------------------------------------------------

describe('invalidatePostPaths', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('issues a CreateInvalidationCommand with the three required paths', async () => {
    const stub = makeStubClient();
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    await invalidator.invalidatePostPaths('hello-world', 'post-uuid-1');

    expect(stub.send).toHaveBeenCalledTimes(1);
    expect(stub.calls[0]!.command).toBeInstanceOf(CreateInvalidationCommand);

    const input = stub.calls[0]!.command.input;
    expect(input.InvalidationBatch?.Paths?.Items).toEqual([
      '/blog/hello-world',
      '/blog',
      '/feed.xml',
    ]);
    expect(input.InvalidationBatch?.Paths?.Quantity).toBe(3);
  });

  it('uses the configured DistributionId', async () => {
    const stub = makeStubClient();
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    await invalidator.invalidatePostPaths('any-slug', 'any-id');

    const input = stub.calls[0]!.command.input;
    expect(input.DistributionId).toBe(DISTRIBUTION_ID);
  });

  it('sets a CallerReference derived from the post id', async () => {
    const stub = makeStubClient();
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    await invalidator.invalidatePostPaths('hello', 'post-uuid-42');

    const input = stub.calls[0]!.command.input;
    const callerRef = input.InvalidationBatch?.CallerReference;
    expect(callerRef).toBeDefined();
    expect(callerRef).toMatch(/^post-post-uuid-42-\d+$/);
  });

  it('produces unique CallerReferences across calls', async () => {
    const stub = makeStubClient();
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    // Advance the clock between calls so the millis-based suffix differs.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
    await invalidator.invalidatePostPaths('a', 'id-1');
    vi.setSystemTime(new Date('2024-01-01T00:00:00.500Z'));
    await invalidator.invalidatePostPaths('b', 'id-1');
    vi.useRealTimers();

    const ref1 = stub.calls[0]!.command.input.InvalidationBatch?.CallerReference;
    const ref2 = stub.calls[1]!.command.input.InvalidationBatch?.CallerReference;
    expect(ref1).not.toEqual(ref2);
  });

  it('encodes the slug into the /blog/<slug> path verbatim', async () => {
    const stub = makeStubClient();
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    await invalidator.invalidatePostPaths('a-very-long-slug-with-dashes', 'id');

    const input = stub.calls[0]!.command.input;
    expect(input.InvalidationBatch?.Paths?.Items?.[0]).toBe(
      '/blog/a-very-long-slug-with-dashes',
    );
  });
});

// ---------------------------------------------------------------------------
// invalidatePostPaths — error policy
// ---------------------------------------------------------------------------

describe('invalidatePostPaths — swallow errors', () => {
  // Pinning the type with `any` here avoids friction with vitest's MockInstance
  // generic — the test only needs `mock.calls` and `.mockRestore()`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let consoleErrorSpy: any;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it('does not rethrow when the CloudFront client throws', async () => {
    const stub = {
      send: vi.fn(async () => {
        throw new Error('CloudFront unavailable');
      }),
    };
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    // Must not throw — this is the contract that protects DynamoDB writes
    // from being undone by a CloudFront-side hiccup.
    await expect(
      invalidator.invalidatePostPaths('slug', 'id'),
    ).resolves.toBeUndefined();

    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
    const [msg, ctx] = consoleErrorSpy.mock.calls[0]!;
    expect(msg).toContain('CloudFront invalidation failed');
    expect(ctx).toMatchObject({
      slug: 'slug',
      id: 'id',
      distributionId: DISTRIBUTION_ID,
    });
  });

  it('does not rethrow when the client rejects with a non-Error value', async () => {
    const stub = {
      send: vi.fn(async () => {
        // Some AWS SDK errors are plain objects, not Error instances.
        throw 'string-rejection';
      }),
    };
    const invalidator = createCloudFrontInvalidator({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      client: stub as any,
      distributionId: DISTRIBUTION_ID,
    });

    await expect(
      invalidator.invalidatePostPaths('slug', 'id'),
    ).resolves.toBeUndefined();
    expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
  });
});

// ---------------------------------------------------------------------------
// getDefaultInvalidator
// ---------------------------------------------------------------------------

describe('getDefaultInvalidator', () => {
  const ORIGINAL_ENV = { ...process.env };

  afterEach(() => {
    resetDefaultInvalidator();
    process.env = { ...ORIGINAL_ENV };
  });

  it('throws when neither CLOUDFRONT_DISTRIBUTION_ID nor *_SSM_PARAM is set', () => {
    delete process.env.CLOUDFRONT_DISTRIBUTION_ID;
    delete process.env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM;
    expect(() => getDefaultInvalidator()).toThrow(
      /CLOUDFRONT_DISTRIBUTION_ID/,
    );
  });

  it('returns a singleton when CLOUDFRONT_DISTRIBUTION_ID is set', () => {
    process.env.CLOUDFRONT_DISTRIBUTION_ID = 'EXAMPLEDIST';
    delete process.env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM;
    const a = getDefaultInvalidator();
    const b = getDefaultInvalidator();
    expect(a).toBe(b);
  });

  it('returns a deferred invalidator when only *_SSM_PARAM is set', () => {
    delete process.env.CLOUDFRONT_DISTRIBUTION_ID;
    process.env.CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM =
      '/example/cloudfront/distribution-id';
    // Should not throw at construction time — the SSM lookup is deferred
    // until the first invalidatePostPaths() call so the synchronous return
    // contract for getDefaultInvalidator() is preserved.
    const inv = getDefaultInvalidator();
    expect(typeof inv.invalidatePostPaths).toBe('function');
  });
});

// ---------------------------------------------------------------------------
// resolveDistributionId — distribution-ID resolution precedence
// (audit finding 4.13)
// ---------------------------------------------------------------------------

describe('resolveDistributionId', () => {
  it('reads from SSM when *_SSM_PARAM is set', async () => {
    const ssm = {
      send: vi.fn(async (cmd: GetParameterCommand) => {
        expect(cmd).toBeInstanceOf(GetParameterCommand);
        expect(cmd.input.Name).toBe('/example/cloudfront/distribution-id');
        return { Parameter: { Value: 'EFROMSSM' } };
      }),
    };

    const id = await resolveDistributionId({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ssm: ssm as any,
      env: {
        CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM: '/example/cloudfront/distribution-id',
      },
    });
    expect(id).toBe('EFROMSSM');
    expect(ssm.send).toHaveBeenCalledTimes(1);
  });

  it('prefers SSM over the direct env var when both are set', async () => {
    const ssm = {
      send: vi.fn(async () => ({ Parameter: { Value: 'EFROMSSM' } })),
    };
    const id = await resolveDistributionId({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ssm: ssm as any,
      env: {
        CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM: '/example/cloudfront/distribution-id',
        CLOUDFRONT_DISTRIBUTION_ID: 'EFROMENV',
      },
    });
    expect(id).toBe('EFROMSSM');
  });

  it('falls back to CLOUDFRONT_DISTRIBUTION_ID when *_SSM_PARAM is unset', async () => {
    const ssm = {
      send: vi.fn(async () => {
        throw new Error('SSM should not be called when only the env var is set');
      }),
    };
    const id = await resolveDistributionId({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ssm: ssm as any,
      env: { CLOUDFRONT_DISTRIBUTION_ID: 'EFROMENV' },
    });
    expect(id).toBe('EFROMENV');
    expect(ssm.send).not.toHaveBeenCalled();
  });

  it('throws when SSM returns no value', async () => {
    const ssm = {
      send: vi.fn(async () => ({ Parameter: { Value: undefined } })),
    };
    await expect(
      resolveDistributionId({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ssm: ssm as any,
        env: { CLOUDFRONT_DISTRIBUTION_ID_SSM_PARAM: '/example/missing' },
      }),
    ).rejects.toThrow(/no value/);
  });

  it('throws when neither variable is set', async () => {
    const ssm = { send: vi.fn(async () => ({})) };
    await expect(
      resolveDistributionId({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        ssm: ssm as any,
        env: {},
      }),
    ).rejects.toThrow(/CLOUDFRONT_DISTRIBUTION_ID/);
  });
});
