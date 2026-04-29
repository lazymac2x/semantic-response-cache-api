import { Hono } from 'hono';
import { cors } from 'hono/cors';

const app = new Hono({ strict: false }).basePath('/semantic-response-cache');

// ─── Global Cache (in-memory) ──────────────────────────────────────────
const responseCache = new Map();
const cacheStats = {
  hits: 0,
  misses: 0,
  totalRequests: 0,
};

// ─── Utility Functions ─────────────────────────────────────────────────

function normalizeText(text) {
  return text
    .toLowerCase()
    .replace(/[^\w\s]/g, '')
    .trim()
    .split(/\s+/)
    .sort();
}

function calculateSemanticSimilarity(text1, text2) {
  if (!text1 || !text2) return 0;

  const tokens1 = normalizeText(text1);
  const tokens2 = normalizeText(text2);

  const set1 = new Set(tokens1);
  const set2 = new Set(tokens2);

  const intersection = [...set1].filter((t) => set2.has(t)).length;
  const union = new Set([...set1, ...set2]).size;

  if (union === 0) return 0;
  return intersection / union;
}

function generateCacheKey(query, threshold = 0.8) {
  return `query:${Buffer.from(query).toString('base64').slice(0, 32)}:${threshold}`;
}

function calculateTokens(text) {
  return Math.ceil(text.length / 4);
}

function calculateCost(inputTokens, outputTokens, model = 'gpt-4o') {
  const models = {
    'gpt-4o': { input: 5, output: 15 },
    'gpt-4-turbo': { input: 10, output: 30 },
    'gpt-3.5-turbo': { input: 0.5, output: 1.5 },
  };

  const pricing = models[model] || models['gpt-4o'];
  const inputCost = (inputTokens / 1000000) * pricing.input;
  const outputCost = (outputTokens / 1000000) * pricing.output;

  return {
    inputCost: parseFloat(inputCost.toFixed(6)),
    outputCost: parseFloat(outputCost.toFixed(6)),
    totalCost: parseFloat((inputCost + outputCost).toFixed(6)),
    savingsPotential: 0,
  };
}

// ─── CORS Middleware ──────────────────────────────────────────────────
app.use(
  '*',
  cors({
    origin: '*',
    allowHeaders: ['Content-Type', 'Authorization'],
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['Content-Length', 'X-Cache-Status'],
  })
);

// ─── Root & Info Endpoints ────────────────────────────────────────────

app.get('/', (c) => {
  return c.json(
    {
      name: 'Semantic Response Cache API',
      version: '1.0.0',
      display_name: 'Semantic Response Cache - LLM 비용 50% 절감',
      description: '의미론적으로 유사한 LLM 쿼리 응답을 자동 캐싱하여 API 비용 최적화',
      tier: 'S',
      price_usd: 29.99,
      runtime: 'cloudflare-workers',
      endpoints: {
        health: 'GET /semantic-response-cache/health',
        version: 'GET /semantic-response-cache/version',
        openapi: 'GET /semantic-response-cache/openapi.json',
        api: {
          semantic_similarity: 'POST /semantic-response-cache/api/v1/semantic-similarity-detector',
          cache_manager: 'POST /semantic-response-cache/api/v1/response-cache-manager',
          cost_calculator: 'POST /semantic-response-cache/api/v1/cost-calculator',
        },
        mcp: 'POST /semantic-response-cache/mcp',
      },
    },
    200,
    { 'X-Cache-Status': 'none' }
  );
});

app.get('/health', (c) => {
  return c.json(
    {
      status: 'ok',
      service: 'semantic-response-cache-worker',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
      uptime: process.uptime?.() || 0,
    },
    200,
    { 'cache-control': 'no-store' }
  );
});

app.get('/version', (c) => {
  return c.json({
    service: 'semantic-response-cache-worker',
    version: '1.0.0',
    route: '/semantic-response-cache',
    runtime: 'cloudflare-workers',
    schema: 'lazymac-standard-v1',
    endpoints_exposed: ['/', '/health', '/version', '/openapi.json', '/mcp', '/api/v1/*'],
    built_at: new Date().toISOString(),
    cache_stats: cacheStats,
  });
});

app.get('/openapi.json', (c) => {
  return c.json({
    openapi: '3.1.0',
    info: {
      title: 'Semantic Response Cache API',
      version: '1.0.0',
      description: '의미론적 유사성 기반 LLM 응답 캐싱 및 비용 최적화',
      contact: { name: 'lazymac', url: 'https://api.lazy-mac.com/' },
      license: { name: 'MIT' },
    },
    servers: [{ url: 'https://api.lazy-mac.com/semantic-response-cache' }],
    paths: {
      '/': { get: { summary: 'Service index', tags: ['info'] } },
      '/health': { get: { summary: 'Health check', tags: ['info'] } },
      '/version': { get: { summary: 'Version info', tags: ['info'] } },
      '/api/v1/semantic-similarity-detector': {
        post: {
          summary: 'Detect semantic similarity between texts',
          tags: ['semantic-analysis'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    text1: { type: 'string', description: 'First text' },
                    text2: { type: 'string', description: 'Second text' },
                    threshold: { type: 'number', minimum: 0, maximum: 1, default: 0.8 },
                  },
                  required: ['text1', 'text2'],
                },
              },
            },
          },
          responses: {
            200: { description: 'Similarity score (0-1)' },
            400: { description: 'Invalid input' },
          },
        },
      },
      '/api/v1/response-cache-manager': {
        post: {
          summary: 'Manage semantic response cache',
          tags: ['cache-management'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    action: {
                      type: 'string',
                      enum: ['get', 'set', 'delete', 'stats', 'clear'],
                    },
                    query: { type: 'string' },
                    response: { type: 'string' },
                    threshold: { type: 'number', default: 0.85 },
                  },
                  required: ['action'],
                },
              },
            },
          },
          responses: {
            200: { description: 'Cache operation result' },
            400: { description: 'Invalid action' },
          },
        },
      },
      '/api/v1/cost-calculator': {
        post: {
          summary: 'Calculate API costs and savings',
          tags: ['cost-analysis'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    inputTokens: { type: 'integer', description: 'Number of input tokens' },
                    outputTokens: { type: 'integer', description: 'Number of output tokens' },
                    model: {
                      type: 'string',
                      enum: ['gpt-4o', 'gpt-4-turbo', 'gpt-3.5-turbo'],
                      default: 'gpt-4o',
                    },
                    inputText: { type: 'string', description: 'Alternative: calculate from text' },
                    outputText: { type: 'string' },
                    cacheHitRate: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
                  },
                  required: [],
                },
              },
            },
          },
          responses: {
            200: { description: 'Cost breakdown and savings projection' },
            400: { description: 'Invalid parameters' },
          },
        },
      },
      '/mcp': {
        post: {
          summary: 'MCP JSON-RPC 2.0 endpoint',
          tags: ['mcp'],
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    jsonrpc: { type: 'string', default: '2.0' },
                    method: {
                      type: 'string',
                      enum: ['initialize', 'tools/list', 'tools/call'],
                    },
                    params: { type: 'object' },
                    id: { type: ['string', 'number'] },
                  },
                  required: ['jsonrpc', 'method', 'id'],
                },
              },
            },
          },
          responses: {
            200: { description: 'MCP response' },
            400: { description: 'Invalid request' },
          },
        },
      },
    },
  });
});

// ─── API v1 Routes ────────────────────────────────────────────────────

app.post('/api/v1/semantic-similarity-detector', async (c) => {
  try {
    const body = await c.req.json();
    const { text1, text2, threshold = 0.8 } = body;

    if (!text1 || !text2) {
      return c.json(
        {
          error: 'Missing required fields: text1, text2',
          code: 'INVALID_INPUT',
        },
        400
      );
    }

    if (typeof threshold !== 'number' || threshold < 0 || threshold > 1) {
      return c.json(
        {
          error: 'Threshold must be a number between 0 and 1',
          code: 'INVALID_THRESHOLD',
        },
        400
      );
    }

    const similarity = calculateSemanticSimilarity(text1, text2);
    const isSimilar = similarity >= threshold;

    return c.json(
      {
        similarity: parseFloat(similarity.toFixed(4)),
        threshold,
        isSimilar,
        text1Length: text1.length,
        text2Length: text2.length,
        analysis: {
          recommendation: isSimilar
            ? 'Queries are semantically similar - use cached response'
            : 'Queries are different - fetch new response',
          confidenceLevel: similarity >= 0.9 ? 'high' : similarity >= 0.7 ? 'medium' : 'low',
        },
      },
      200,
      { 'X-Cache-Status': 'computed' }
    );
  } catch (err) {
    return c.json(
      {
        error: err.message,
        code: 'INTERNAL_ERROR',
      },
      500
    );
  }
});

app.post('/api/v1/response-cache-manager', async (c) => {
  try {
    const body = await c.req.json();
    const { action, query, response, threshold = 0.85 } = body;

    if (!action) {
      return c.json(
        {
          error: 'Missing required field: action',
          code: 'INVALID_INPUT',
        },
        400
      );
    }

    switch (action) {
      case 'get': {
        if (!query) {
          return c.json(
            {
              error: 'action=get requires query parameter',
              code: 'MISSING_QUERY',
            },
            400
          );
        }

        let cacheHit = null;
        let similarity = 0;
        let hitKey = null;

        for (const [key, cached] of responseCache.entries()) {
          const sim = calculateSemanticSimilarity(query, cached.query);
          if (sim >= threshold && sim > similarity) {
            cacheHit = cached;
            similarity = sim;
            hitKey = key;
          }
        }

        cacheStats.totalRequests++;
        if (cacheHit) {
          cacheStats.hits++;
        } else {
          cacheStats.misses++;
        }

        return c.json(
          {
            found: !!cacheHit,
            similarity: parseFloat(similarity.toFixed(4)),
            data: cacheHit
              ? {
                  query: cacheHit.query,
                  response: cacheHit.response,
                  createdAt: cacheHit.createdAt,
                  ttl: Math.max(0, cacheHit.expiresAt - Date.now()),
                }
              : null,
            stats: cacheStats,
          },
          200,
          { 'X-Cache-Status': cacheHit ? 'hit' : 'miss' }
        );
      }

      case 'set': {
        if (!query || !response) {
          return c.json(
            {
              error: 'action=set requires query and response parameters',
              code: 'MISSING_PARAMS',
            },
            400
          );
        }

        const key = generateCacheKey(query, threshold);
        const ttl = 24 * 60 * 60 * 1000;
        const now = Date.now();

        responseCache.set(key, {
          query,
          response,
          createdAt: new Date().toISOString(),
          expiresAt: now + ttl,
          similarity: 1.0,
        });

        return c.json(
          {
            success: true,
            key,
            ttl,
            message: 'Response cached successfully',
            cacheSize: responseCache.size,
          },
          200,
          { 'X-Cache-Status': 'stored' }
        );
      }

      case 'delete': {
        if (!query) {
          return c.json(
            {
              error: 'action=delete requires query parameter',
              code: 'MISSING_QUERY',
            },
            400
          );
        }

        const key = generateCacheKey(query, threshold);
        const deleted = responseCache.delete(key);

        return c.json(
          {
            success: deleted,
            message: deleted ? 'Cache entry deleted' : 'Cache entry not found',
            cacheSize: responseCache.size,
          },
          deleted ? 200 : 404
        );
      }

      case 'stats': {
        const entries = [];
        for (const [key, cached] of responseCache.entries()) {
          entries.push({
            key,
            queryLength: cached.query.length,
            responseLength: cached.response.length,
            createdAt: cached.createdAt,
            age: Math.floor((Date.now() - new Date(cached.createdAt)) / 1000),
          });
        }

        return c.json(
          {
            cacheSize: responseCache.size,
            totalMemoryEstimate: entries.reduce((sum, e) => sum + e.queryLength + e.responseLength, 0),
            requestStats: cacheStats,
            cacheHitRate:
              cacheStats.totalRequests > 0
                ? parseFloat((cacheStats.hits / cacheStats.totalRequests).toFixed(4))
                : 0,
            entries: entries.slice(0, 100),
          },
          200
        );
      }

      case 'clear': {
        const before = responseCache.size;
        responseCache.clear();
        cacheStats.hits = 0;
        cacheStats.misses = 0;
        cacheStats.totalRequests = 0;

        return c.json(
          {
            success: true,
            entriesCleared: before,
            message: `Cache cleared (${before} entries removed)`,
          },
          200
        );
      }

      default: {
        return c.json(
          {
            error: `Invalid action: ${action}`,
            code: 'INVALID_ACTION',
            validActions: ['get', 'set', 'delete', 'stats', 'clear'],
          },
          400
        );
      }
    }
  } catch (err) {
    return c.json(
      {
        error: err.message,
        code: 'INTERNAL_ERROR',
      },
      500
    );
  }
});

app.post('/api/v1/cost-calculator', async (c) => {
  try {
    const body = await c.req.json();
    const { inputTokens, outputTokens, model = 'gpt-4o', inputText, outputText, cacheHitRate = 0.5 } = body;

    let inTokens = inputTokens;
    let outTokens = outputTokens;

    if (inputText) {
      inTokens = calculateTokens(inputText);
    }
    if (outputText) {
      outTokens = calculateTokens(outputText);
    }

    if (!inTokens || !outTokens || inTokens < 0 || outTokens < 0) {
      return c.json(
        {
          error: 'Invalid token counts: must provide positive inputTokens and outputTokens',
          code: 'INVALID_TOKENS',
        },
        400
      );
    }

    if (cacheHitRate < 0 || cacheHitRate > 1) {
      return c.json(
        {
          error: 'cacheHitRate must be between 0 and 1',
          code: 'INVALID_RATE',
        },
        400
      );
    }

    const cost = calculateCost(inTokens, outTokens, model);
    const cachedCost = calculateCost(0, outTokens * (1 - cacheHitRate), model);
    const savings = cost.totalCost - cachedCost.totalCost;
    const savingsPercent = cost.totalCost > 0 ? (savings / cost.totalCost) * 100 : 0;

    return c.json(
      {
        input: {
          tokens: inTokens,
          cost: cost.inputCost,
        },
        output: {
          tokens: outTokens,
          cost: cost.outputCost,
        },
        model,
        totalCost: cost.totalCost,
        projections: {
          cacheHitRate: parseFloat((cacheHitRate * 100).toFixed(2)) + '%',
          costWithCaching: parseFloat(cachedCost.totalCost.toFixed(6)),
          estimatedSavings: parseFloat(savings.toFixed(6)),
          savingsPercentage: parseFloat(savingsPercent.toFixed(2)) + '%',
        },
        pricing: {
          model,
          inputPrice: '$/1M tokens',
          outputPrice: '$/1M tokens',
        },
        recommendation: {
          isBeneficial: savingsPercent > 10,
          message:
            savingsPercent > 10
              ? `Semantic caching can save ${parseFloat(savingsPercent.toFixed(1))}% on API costs`
              : 'Consider caching if you have repetitive queries',
        },
      },
      200,
      { 'X-Cache-Status': 'calculated' }
    );
  } catch (err) {
    return c.json(
      {
        error: err.message,
        code: 'INTERNAL_ERROR',
      },
      500
    );
  }
});

// ─── MCP Endpoint (JSON-RPC 2.0) ──────────────────────────────────────

const MCP_SERVER_INFO = {
  name: 'semantic-response-cache-api',
  version: '1.0.0',
  description: 'Semantic Response Cache - LLM 비용 50% 절감',
};

const MCP_TOOLS = [
  {
    name: 'semantic_similarity_detector',
    description: '의미론적으로 유사한 텍스트를 감지하고 유사도 점수를 반환합니다 (0-1)',
    inputSchema: {
      type: 'object',
      properties: {
        text1: { type: 'string', description: '첫 번째 텍스트' },
        text2: { type: 'string', description: '두 번째 텍스트' },
        threshold: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          default: 0.8,
          description: '유사도 임계값',
        },
      },
      required: ['text1', 'text2'],
    },
  },
  {
    name: 'response_cache_manager',
    description: 'LLM 응답 캐시를 관리합니다 (get, set, delete, stats, clear)',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'set', 'delete', 'stats', 'clear'],
          description: '캐시 작업',
        },
        query: { type: 'string', description: '쿼리 텍스트' },
        response: { type: 'string', description: '응답 텍스트' },
        threshold: { type: 'number', default: 0.85, description: '유사도 임계값' },
      },
      required: ['action'],
    },
  },
  {
    name: 'cost_calculator',
    description: 'LLM API 비용을 계산하고 캐싱을 통한 절감액을 추정합니다',
    inputSchema: {
      type: 'object',
      properties: {
        inputTokens: { type: 'integer', description: '입력 토큰 수' },
        outputTokens: { type: 'integer', description: '출력 토큰 수' },
        model: {
          type: 'string',
          enum: ['gpt-4o', 'gpt-4-turbo', 'gpt-3.5-turbo'],
          default: 'gpt-4o',
          description: 'LLM 모델',
        },
        inputText: { type: 'string', description: '입력 텍스트 (토큰 자동 계산)' },
        outputText: { type: 'string', description: '출력 텍스트 (토큰 자동 계산)' },
        cacheHitRate: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          default: 0.5,
          description: '예상 캐시 히트율',
        },
      },
      required: [],
    },
  },
];

async function handleMcpToolCall(toolName, args) {
  switch (toolName) {
    case 'semantic_similarity_detector': {
      const { text1, text2, threshold = 0.8 } = args;
      if (!text1 || !text2) {
        throw new Error('text1 and text2 are required');
      }
      const similarity = calculateSemanticSimilarity(text1, text2);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              similarity: parseFloat(similarity.toFixed(4)),
              threshold,
              isSimilar: similarity >= threshold,
              recommendation: similarity >= threshold ? 'Use cached response' : 'Fetch new response',
            }),
          },
        ],
      };
    }

    case 'response_cache_manager': {
      const { action, query, response, threshold = 0.85 } = args;
      if (!action) throw new Error('action is required');

      switch (action) {
        case 'get': {
          if (!query) throw new Error('query is required for get action');
          let cacheHit = null;
          let similarity = 0;

          for (const cached of responseCache.values()) {
            const sim = calculateSemanticSimilarity(query, cached.query);
            if (sim >= threshold && sim > similarity) {
              cacheHit = cached;
              similarity = sim;
            }
          }

          cacheStats.totalRequests++;
          if (cacheHit) cacheStats.hits++;
          else cacheStats.misses++;

          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  found: !!cacheHit,
                  similarity: parseFloat(similarity.toFixed(4)),
                  response: cacheHit?.response || null,
                  hitRate: cacheStats.totalRequests > 0 ? (cacheStats.hits / cacheStats.totalRequests).toFixed(2) : 0,
                }),
              },
            ],
          };
        }

        case 'set': {
          if (!query || !response) throw new Error('query and response are required for set action');
          const key = generateCacheKey(query, threshold);
          responseCache.set(key, {
            query,
            response,
            createdAt: new Date().toISOString(),
            expiresAt: Date.now() + 24 * 60 * 60 * 1000,
          });
          return {
            content: [{ type: 'text', text: JSON.stringify({ success: true, cacheSize: responseCache.size }) }],
          };
        }

        case 'delete': {
          if (!query) throw new Error('query is required for delete action');
          const key = generateCacheKey(query, threshold);
          const deleted = responseCache.delete(key);
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ success: deleted, cacheSize: responseCache.size }),
              },
            ],
          };
        }

        case 'stats': {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  cacheSize: responseCache.size,
                  hits: cacheStats.hits,
                  misses: cacheStats.misses,
                  hitRate:
                    cacheStats.totalRequests > 0
                      ? (cacheStats.hits / cacheStats.totalRequests).toFixed(4)
                      : 0,
                }),
              },
            ],
          };
        }

        case 'clear': {
          const before = responseCache.size;
          responseCache.clear();
          cacheStats.hits = 0;
          cacheStats.misses = 0;
          cacheStats.totalRequests = 0;
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  success: true,
                  entriesCleared: before,
                }),
              },
            ],
          };
        }

        default:
          throw new Error(`Unknown action: ${action}`);
      }
    }

    case 'cost_calculator': {
      const { inputTokens, outputTokens, model = 'gpt-4o', inputText, outputText, cacheHitRate = 0.5 } = args;

      let inTokens = inputTokens || (inputText ? calculateTokens(inputText) : 0);
      let outTokens = outputTokens || (outputText ? calculateTokens(outputText) : 0);

      if (!inTokens || !outTokens) {
        throw new Error('inputTokens/inputText and outputTokens/outputText are required');
      }

      const cost = calculateCost(inTokens, outTokens, model);
      const cachedCost = calculateCost(0, outTokens * (1 - cacheHitRate), model);
      const savings = cost.totalCost - cachedCost.totalCost;
      const savingsPercent = cost.totalCost > 0 ? (savings / cost.totalCost) * 100 : 0;

      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              totalCost: parseFloat(cost.totalCost.toFixed(6)),
              costWithCaching: parseFloat(cachedCost.totalCost.toFixed(6)),
              estimatedSavings: parseFloat(savings.toFixed(6)),
              savingsPercentage: parseFloat(savingsPercent.toFixed(2)),
              model,
            }),
          },
        ],
      };
    }

    default:
      throw new Error(`Unknown tool: ${toolName}`);
  }
}

app.post('/mcp', async (c) => {
  try {
    const body = await c.req.json();
    const { jsonrpc = '2.0', method, id, params } = body;

    if (!id) {
      return c.json(
        {
          jsonrpc,
          error: { code: -32600, message: 'Missing id field' },
        },
        400
      );
    }

    switch (method) {
      case 'initialize':
        return c.json({
          jsonrpc,
          id,
          result: {
            protocolVersion: '2024-11-05',
            capabilities: { tools: { listChanged: false } },
            serverInfo: MCP_SERVER_INFO,
          },
        });

      case 'tools/list':
        return c.json({
          jsonrpc,
          id,
          result: { tools: MCP_TOOLS },
        });

      case 'tools/call': {
        try {
          if (!params?.name) {
            return c.json({
              jsonrpc,
              id,
              error: { code: -32602, message: 'Missing tool name' },
            });
          }
          const result = await handleMcpToolCall(params.name, params.arguments || {});
          return c.json({ jsonrpc, id, result });
        } catch (err) {
          return c.json({
            jsonrpc,
            id,
            error: { code: -32603, message: err.message },
          });
        }
      }

      default:
        return c.json({
          jsonrpc,
          id,
          error: { code: -32601, message: `Method not found: ${method}` },
        });
    }
  } catch (err) {
    return c.json(
      {
        jsonrpc: '2.0',
        error: { code: -32700, message: 'Parse error' },
      },
      400
    );
  }
});

// ─── 404 Handler ──────────────────────────────────────────────────────

app.all('*', (c) => {
  return c.json(
    {
      error: 'Not found',
      code: 'ENDPOINT_NOT_FOUND',
      path: c.req.path,
      availableEndpoints: [
        'GET /',
        'GET /health',
        'GET /version',
        'GET /openapi.json',
        'POST /api/v1/semantic-similarity-detector',
        'POST /api/v1/response-cache-manager',
        'POST /api/v1/cost-calculator',
        'POST /mcp',
      ],
    },
    404
  );
});

export default app;
