import { GraphQLSchemaHost } from '@nestjs/graphql';
import { buildSchema, GraphQLError, parse, validate } from 'graphql';
import depthLimit from 'graphql-depth-limit';
import { describe, expect, it } from 'vitest';
import { ComplexityPlugin, MAX_COMPLEXITY } from './complexity.plugin.js';
import { MAX_DEPTH } from './graphql.module.js';

const schema = buildSchema(`
  type Node { id: ID! child: Node }
  type Query { node: Node ping: String }
`);

const nest = (depth: number) =>
  `{ node ${'{ child '.repeat(depth - 1)}{ id }${' }'.repeat(depth - 1)} }`;

describe('depth limit', () => {
  it('allows a query at exactly MAX_DEPTH and rejects one deeper', () => {
    const rules = [depthLimit(MAX_DEPTH)];
    expect(MAX_DEPTH).toBe(10);
    expect(validate(schema, parse(nest(MAX_DEPTH)), rules)).toEqual([]);
    const errors = validate(schema, parse(nest(MAX_DEPTH + 1)), rules);
    expect(errors).toHaveLength(1);
    expect(errors[0]!.message).toMatch(/exceeds maximum operation depth/);
  });
});

describe('ComplexityPlugin', () => {
  async function run(query: string) {
    const plugin = new ComplexityPlugin({
      schema,
    } as unknown as GraphQLSchemaHost);
    const listener = await plugin.requestDidStart();
    return listener.didResolveOperation!({
      request: { operationName: undefined, variables: {} },
      document: parse(query),
    } as never);
  }
  const pings = (n: number) =>
    `{ ${Array.from({ length: n }, (_, i) => `p${i}: ping`).join(' ')} }`;

  it('allows a query at exactly the maximum', async () => {
    expect(MAX_COMPLEXITY).toBe(1000);
    await expect(run(pings(MAX_COMPLEXITY))).resolves.toBeUndefined();
  });

  it('rejects above the maximum with a QUERY_TOO_COMPLEX error', async () => {
    const error = await run(pings(MAX_COMPLEXITY + 1)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(GraphQLError);
    expect((error as GraphQLError).extensions['code']).toBe(
      'QUERY_TOO_COMPLEX',
    );
    expect((error as GraphQLError).message).toContain('1001');
  });
});
