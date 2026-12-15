import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { readLayer } from '@/lib/layer/read'
import { saveLayerCapture } from '@/lib/layer/write'
import { LayerInputError, LayerNotFoundError } from '@/lib/layer/types'

const INSTRUCTIONS = `Aevron is a context layer for one person. Any host may call it with that person's access key.
aevron_search, aevron_capture, and aevron_neighborhood return captures and the connections Aevron already stored.
aevron_profile, and every read, also returns the thinker model and linguistic pattern.
Those two models are inferences. Use them to calibrate. Do not quote them as something the person wrote.
aevron_save files a new capture. Aevron connects it afterwards. Do not overwrite the thinker model.
This server does not open Explorer and does not return synthesis.`

function toolText(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value) }] }
}

function toolFailure(error: unknown) {
  const message =
    error instanceof LayerNotFoundError
      ? error.message
      : error instanceof LayerInputError
        ? error.message
        : 'Could not read Aevron.'
  return { content: [{ type: 'text' as const, text: message }], isError: true as const }
}

/** Tools close over the already-resolved user. They cannot choose another account. */
export function createLayerMcpServer(supabase: SupabaseClient, userId: string) {
  const server = new McpServer({ name: 'aevron', version: '1.0.0' }, { instructions: INSTRUCTIONS })

  server.registerTool(
    'aevron_search',
    {
      description:
        'Search this person\'s captures and the active connections around the hits. Includes the thinker model and linguistic pattern.',
      inputSchema: { query: z.string().describe('What the person is talking about') },
    },
    async ({ query }) => {
      try {
        return toolText(await readLayer(supabase, userId, { kind: 'search', query }))
      } catch (error) {
        return toolFailure(error)
      }
    }
  )

  server.registerTool(
    'aevron_capture',
    {
      description:
        'Read one capture and its active connections. The other end of each connection is included as text.',
      inputSchema: { capture_id: z.string().describe('Capture id') },
    },
    async ({ capture_id }) => {
      try {
        return toolText(
          await readLayer(supabase, userId, {
            kind: 'neighborhood',
            captureId: capture_id,
            includeEndpoints: false,
          })
        )
      } catch (error) {
        return toolFailure(error)
      }
    }
  )

  server.registerTool(
    'aevron_neighborhood',
    {
      description: 'Read one capture, the captures one hop away, and the active connections between them.',
      inputSchema: { capture_id: z.string().describe('Capture id') },
    },
    async ({ capture_id }) => {
      try {
        return toolText(
          await readLayer(supabase, userId, {
            kind: 'neighborhood',
            captureId: capture_id,
            includeEndpoints: true,
          })
        )
      } catch (error) {
        return toolFailure(error)
      }
    }
  )

  server.registerTool(
    'aevron_save',
    {
      description:
        'Save a note into this person\'s captures. Aevron connects it in the background. Returns the new capture id and text.',
      inputSchema: { text: z.string().describe('The note to save') },
    },
    async ({ text }) => {
      try {
        return toolText(await saveLayerCapture(supabase, userId, text))
      } catch (error) {
        return toolFailure(error)
      }
    }
  )

  server.registerTool(
    'aevron_profile',
    {
      description:
        'The thinker model and linguistic pattern only. Inferences about how this person thinks and phrases. Not a quote.',
    },
    async () => {
      try {
        return toolText(await readLayer(supabase, userId, { kind: 'profile' }))
      } catch (error) {
        return toolFailure(error)
      }
    }
  )

  return server
}
