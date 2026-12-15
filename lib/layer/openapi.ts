/** Public description of the read API. No account data. */
export const layerOpenApi = {
  openapi: '3.1.0',
  info: {
    title: 'Aevron layer',
    version: '1.0.0',
    description:
      'Read and save captures for the token\'s owner, and read active connections, the thinker model, and linguistic patterns. Explorer and synthesis are not on this API. Saving a capture starts Aevron\'s normal connection pipeline. The two models are inferences and are not writable.',
  },
  components: {
    securitySchemes: {
      bearer: { type: 'http', scheme: 'bearer' },
    },
  },
  security: [{ bearer: [] }],
  paths: {
    '/api/layer/v1/search': {
      get: {
        operationId: 'searchLayer',
        parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'Captures, connections, and the two models' } },
      },
    },
    '/api/layer/v1/captures': {
      post: {
        operationId: 'saveCapture',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['text'],
                properties: { text: { type: 'string' } },
              },
            },
          },
        },
        responses: { '201': { description: 'The new capture id and text' } },
      },
    },
    '/api/layer/v1/captures/{id}': {
      get: {
        operationId: 'readCapture',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'One capture and its connections' } },
      },
    },
    '/api/layer/v1/captures/{id}/neighborhood': {
      get: {
        operationId: 'readNeighborhood',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: { '200': { description: 'One capture, one hop, and the connections' } },
      },
    },
    '/api/layer/v1/profile': {
      get: {
        operationId: 'readProfile',
        responses: { '200': { description: 'Thinker model and linguistic pattern' } },
      },
    },
  },
} as const
