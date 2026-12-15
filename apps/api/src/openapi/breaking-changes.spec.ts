import { findBreakingChanges } from './breaking-changes';

const base = () => ({
  paths: {
    '/v1/clients': {
      get: {
        parameters: [{ name: 'limit', in: 'query', required: false }],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { properties: { id: {}, name: {}, phone: {} } },
              },
            },
          },
        },
      },
      post: {
        requestBody: { content: { 'application/json': { schema: { properties: { name: {} }, required: ['name'] } } } },
        responses: { '201': {} },
      },
    },
  },
});

describe('findBreakingChanges', () => {
  it('accepts additive changes', () => {
    const after: any = base();
    after.paths['/v1/clients'].get.parameters.push({ name: 'q', in: 'query', required: false });
    after.paths['/v1/clients'].get.responses['200'].content['application/json'].schema.properties.extra = {};
    after.paths['/v1/clients'].post.requestBody.content['application/json'].schema.properties.note = {};
    after.paths['/v1/new'] = { get: { responses: { '200': {} } } };
    expect(findBreakingChanges(base(), after)).toEqual([]);
  });

  it('flags removed operations, parameters, responses and properties', () => {
    const after: any = base();
    delete after.paths['/v1/clients'].post;
    after.paths['/v1/clients'].get.parameters = [];
    delete after.paths['/v1/clients'].get.responses['200'].content['application/json'].schema.properties.phone;
    const found = findBreakingChanges(base(), after);
    expect(found).toEqual(
      expect.arrayContaining([
        'POST /v1/clients: operation removed',
        'GET /v1/clients: parameter query:limit removed',
        'GET /v1/clients: response 200 property "phone" removed',
      ]),
    );
  });

  it('flags newly required inputs', () => {
    const after: any = base();
    after.paths['/v1/clients'].get.parameters.push({ name: 'ds', in: 'query', required: true });
    after.paths['/v1/clients'].post.requestBody.content['application/json'].schema.required.push('address');
    const found = findBreakingChanges(base(), after);
    expect(found).toEqual(
      expect.arrayContaining([
        'GET /v1/clients: new required parameter query:ds',
        'POST /v1/clients: request property "address" is now required',
      ]),
    );
  });
});
