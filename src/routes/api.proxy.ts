import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/api/proxy')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const { handlePhpApiProxy } = await import('@/server/php-proxy')
        return handlePhpApiProxy(request)
      },
      POST: async ({ request }) => {
        const { handlePhpApiProxy } = await import('@/server/php-proxy')
        return handlePhpApiProxy(request)
      },
      HEAD: async ({ request }) => {
        const { handlePhpApiProxy } = await import('@/server/php-proxy')
        return handlePhpApiProxy(request)
      },
      ANY: () =>
        new Response(
          JSON.stringify({ success: false, message: 'Method not allowed.' }),
          {
            status: 405,
            headers: {
              'content-type': 'application/json; charset=utf-8',
              allow: 'GET, POST, HEAD',
              'cache-control': 'no-store, private',
            },
          },
        ),
    },
  },
})
