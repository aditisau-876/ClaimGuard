export const claimGuardOpenApi = {
  openapi: "3.1.0",

  info: {
    title: "ClaimGuard API",
    version: "0.1.0",
    description:
      "API for Stellar claimable-balance inspection, safe transaction building, and live Horizon preflight checks.",
    contact: {
      name: "ClaimGuard",
    },
  },

  servers: [
    {
      url: "http://127.0.0.1:4330",
      description: "Local ClaimGuard API",
    },
  ],

  tags: [
    {
      name: "Health",
      description: "API availability and health.",
    },
    {
      name: "Inspector",
      description: "Static Stellar transaction analysis.",
    },
    {
      name: "Builder",
      description: "Unsigned claimable-balance transaction construction.",
    },
    {
      name: "Live Checks",
      description: "Live Horizon preflight checks.",
    },
  ],

  paths: {
    "/health": {
      get: {
        tags: ["Health"],
        summary: "Check API health",
        operationId: "getHealth",
        responses: {
          "200": {
            description: "API is running.",
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["status", "service", "version"],
                  properties: {
                    status: {
                      type: "string",
                      const: "ok",
                    },
                    service: {
                      type: "string",
                      const: "claimguard-api",
                    },
                    version: {
                      type: "string",
                    },
                  },
                },
              },
            },
          },
        },
      },
    },

    "/api/inspector/analyze": {
      post: {
        tags: ["Inspector"],
        summary: "Analyze a Stellar transaction",
        operationId: "analyzeTransaction",
        description:
          "Decodes transaction XDR, extracts supported claimable-balance operations, runs ClaimGuard static analysis, and returns JSON and Markdown reports.",

        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/TransactionAnalysisRequest",
              },
              example: {
                network: "testnet",
                xdr: "BASE64_ENCODED_STELLAR_TRANSACTION_XDR",
              },
            },
          },
        },

        responses: {
          "200": {
            description: "Transaction analysis completed.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/InspectorSuccessResponse",
                },
              },
            },
          },

          "400": {
            $ref: "#/components/responses/BadRequest",
          },

          "413": {
            $ref: "#/components/responses/PayloadTooLarge",
          },

          "415": {
            $ref: "#/components/responses/UnsupportedMediaType",
          },

          "422": {
            description: "Transaction XDR could not be decoded.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/ErrorResponse",
                },
              },
            },
          },

          "429": {
            $ref: "#/components/responses/RateLimited",
          },

          "500": {
            $ref: "#/components/responses/InternalError",
          },
        },
      },
    },

    "/api/builder/build": {
      post: {
        tags: ["Builder"],
        summary: "Build an unsigned claimable-balance transaction",
        operationId: "buildClaimableBalance",
        description:
          "Constructs an unsigned Stellar claimable-balance transaction, analyzes the generated transaction, and returns its XDR and safety findings. ClaimGuard does not sign or submit the transaction.",

        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/BuilderRequest",
              },
              example: {
                network: "testnet",
                sourceAccount: "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
                sequenceNumber: "1",
                amount: "10",
                asset: {
                  code: "XLM",
                },
                claimants: [
                  {
                    destination: "GXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX",
                    predicate: {
                      kind: "unconditional",
                    },
                  },
                ],
                timeoutSeconds: 300,
              },
            },
          },
        },

        responses: {
          "200": {
            description: "Unsigned transaction built successfully.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/BuilderSuccessResponse",
                },
              },
            },
          },

          "400": {
            $ref: "#/components/responses/BadRequest",
          },

          "413": {
            $ref: "#/components/responses/PayloadTooLarge",
          },

          "415": {
            $ref: "#/components/responses/UnsupportedMediaType",
          },

          "422": {
            description: "Builder validation failed.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/ErrorResponse",
                },
              },
            },
          },

          "429": {
            $ref: "#/components/responses/RateLimited",
          },

          "500": {
            $ref: "#/components/responses/InternalError",
          },
        },
      },
    },

    "/api/live-checks": {
      post: {
        tags: ["Live Checks"],
        summary: "Run live Stellar Horizon checks",
        operationId: "runLiveChecks",
        description:
          "Decodes a transaction, extracts supported claimable-balance operations, and checks relevant account, trustline, issuer, and reserve information using Horizon. Results represent a snapshot and do not guarantee future transaction success.",

        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                $ref: "#/components/schemas/TransactionAnalysisRequest",
              },
              example: {
                network: "testnet",
                xdr: "BASE64_ENCODED_STELLAR_TRANSACTION_XDR",
              },
            },
          },
        },

        responses: {
          "200": {
            description: "Live checks completed.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/LiveChecksSuccessResponse",
                },
              },
            },
          },

          "400": {
            $ref: "#/components/responses/BadRequest",
          },

          "413": {
            $ref: "#/components/responses/PayloadTooLarge",
          },

          "415": {
            $ref: "#/components/responses/UnsupportedMediaType",
          },

          "422": {
            description:
              "Transaction is invalid or contains no supported claimable-balance operations.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/ErrorResponse",
                },
              },
            },
          },

          "429": {
            $ref: "#/components/responses/RateLimited",
          },

          "502": {
            description: "Live Horizon check failed.",
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/ErrorResponse",
                },
              },
            },
          },

          "500": {
            $ref: "#/components/responses/InternalError",
          },
        },
      },
    },
  },

  components: {
    schemas: {
      Network: {
        type: "string",
        enum: ["mainnet", "testnet"],
      },

      TransactionAnalysisRequest: {
        type: "object",
        additionalProperties: false,
        required: ["network", "xdr"],
        properties: {
          network: {
            $ref: "#/components/schemas/Network",
          },
          xdr: {
            type: "string",
            minLength: 1,
            description: "Base64-encoded Stellar transaction XDR.",
          },
        },
      },

      Predicate: {
        oneOf: [
          {
            type: "object",
            additionalProperties: false,
            required: ["kind"],
            properties: {
              kind: {
                const: "unconditional",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["kind", "timestamp"],
            properties: {
              kind: {
                const: "beforeAbsolute",
              },
              timestamp: {
                type: ["string", "integer"],
                pattern: "^\\d+$",
                description: "Non-negative Unix timestamp.",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["kind", "seconds"],
            properties: {
              kind: {
                const: "beforeRelative",
              },
              seconds: {
                type: ["string", "integer"],
                pattern: "^\\d+$",
                description: "Non-negative duration in seconds.",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["kind", "predicate"],
            properties: {
              kind: {
                const: "not",
              },
              predicate: {
                $ref: "#/components/schemas/Predicate",
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["kind", "predicates"],
            properties: {
              kind: {
                const: "and",
              },
              predicates: {
                type: "array",
                minItems: 2,
                items: {
                  $ref: "#/components/schemas/Predicate",
                },
              },
            },
          },
          {
            type: "object",
            additionalProperties: false,
            required: ["kind", "predicates"],
            properties: {
              kind: {
                const: "or",
              },
              predicates: {
                type: "array",
                minItems: 2,
                items: {
                  $ref: "#/components/schemas/Predicate",
                },
              },
            },
          },
        ],
      },

      BuilderClaimant: {
        type: "object",
        additionalProperties: false,
        required: ["destination", "predicate"],
        properties: {
          destination: {
            type: "string",
            minLength: 1,
          },
          predicate: {
            $ref: "#/components/schemas/Predicate",
          },
        },
      },

      BuilderRequest: {
        type: "object",
        additionalProperties: false,
        required: [
          "network",
          "sourceAccount",
          "sequenceNumber",
          "amount",
          "asset",
          "claimants",
        ],
        properties: {
          network: {
            $ref: "#/components/schemas/Network",
          },
          sourceAccount: {
            type: "string",
            minLength: 1,
          },
          sequenceNumber: {
            type: "string",
            minLength: 1,
          },
          amount: {
            type: "string",
            minLength: 1,
          },
          asset: {
            type: "object",
            additionalProperties: false,
            required: ["code"],
            properties: {
              code: {
                type: "string",
                minLength: 1,
              },
              issuer: {
                type: "string",
                minLength: 1,
              },
            },
          },
          claimants: {
            type: "array",
            minItems: 1,
            items: {
              $ref: "#/components/schemas/BuilderClaimant",
            },
          },
          fee: {
            type: "string",
          },
          timeoutSeconds: {
            type: "integer",
            minimum: 0,
          },
        },
      },

      ErrorResponse: {
        type: "object",
        required: ["success", "error"],
        properties: {
          success: {
            const: false,
          },
          error: {
            type: "object",
            required: ["code", "message"],
            properties: {
              code: {
                type: "string",
              },
              message: {
                type: "string",
              },
            },
          },
        },
      },

      InspectorSuccessResponse: {
        type: "object",
        required: [
          "success",
          "transaction",
          "parsed",
          "analysis",
          "reports",
          "limitations",
        ],
        properties: {
          success: {
            const: true,
          },
          transaction: {
            type: "object",
            description: "Decoded transaction metadata.",
          },
          parsed: {
            type: "object",
            description: "Claimable-balance parsing results.",
          },
          analysis: {
            type: "object",
            description: "ClaimGuard static analysis result.",
          },
          reports: {
            type: "object",
            required: ["json", "markdown"],
            properties: {
              json: {},
              markdown: {
                type: "string",
              },
            },
          },
          limitations: {
            type: "array",
            items: {
              type: "string",
            },
          },
        },
      },

      BuilderSuccessResponse: {
        type: "object",
        required: [
          "success",
          "network",
          "sourceAccount",
          "sequenceNumber",
          "operationCount",
          "transactionXdr",
          "reviewRequired",
          "blockingFindings",
          "warningFindings",
          "analysis",
          "reports",
          "signingNotice",
        ],
        properties: {
          success: {
            const: true,
          },
          network: {
            $ref: "#/components/schemas/Network",
          },
          sourceAccount: {
            type: "string",
          },
          sequenceNumber: {
            type: "string",
          },
          operationCount: {
            type: "integer",
          },
          transactionXdr: {
            type: "string",
          },
          reviewRequired: {
            type: "boolean",
          },
          blockingFindings: {
            type: "array",
          },
          warningFindings: {
            type: "array",
          },
          generatedAt: {
            type: "string",
          },
          analysis: {
            type: "object",
          },
          reports: {
            type: "object",
            required: ["json", "markdown"],
            properties: {
              json: {},
              markdown: {
                type: "string",
              },
            },
          },
          signingNotice: {
            type: "string",
          },
        },
      },

      LiveChecksSuccessResponse: {
        type: "object",
        required: [
          "success",
          "network",
          "checkedAt",
          "transaction",
          "parsed",
          "liveChecks",
          "limitations",
        ],
        properties: {
          success: {
            const: true,
          },
          network: {
            $ref: "#/components/schemas/Network",
          },
          checkedAt: {
            type: "string",
          },
          transaction: {
            type: "object",
          },
          parsed: {
            type: "object",
          },
          liveChecks: {
            type: "object",
            description:
              "Horizon check results. The exact result structure is defined by the Horizon package.",
          },
          limitations: {
            type: "array",
            items: {
              type: "string",
            },
          },
        },
      },
    },

    responses: {
      BadRequest: {
        description: "Invalid request.",
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/ErrorResponse",
            },
          },
        },
      },

      PayloadTooLarge: {
        description: "Request body exceeds the size limit.",
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/ErrorResponse",
            },
          },
        },
      },

      UnsupportedMediaType: {
        description: "Request must use application/json.",
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/ErrorResponse",
            },
          },
        },
      },

      RateLimited: {
        description: "Request rate limit exceeded.",
        headers: {
          "Retry-After": {
            schema: {
              type: "integer",
            },
            description: "Seconds to wait before retrying.",
          },
          "X-RateLimit-Limit": {
            schema: {
              type: "integer",
            },
          },
          "X-RateLimit-Remaining": {
            schema: {
              type: "integer",
            },
          },
          "X-RateLimit-Reset": {
            schema: {
              type: "integer",
            },
          },
        },
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/ErrorResponse",
            },
          },
        },
      },

      InternalError: {
        description: "Unexpected internal API error.",
        content: {
          "application/json": {
            schema: {
              $ref: "#/components/schemas/ErrorResponse",
            },
          },
        },
      },
    },
  },
} as const;