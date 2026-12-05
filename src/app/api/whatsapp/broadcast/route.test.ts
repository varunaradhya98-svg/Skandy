import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  configLookups: 0,
  sendTemplateMessage: vi.fn(),
}))

vi.mock('@/lib/auth/account', () => ({
  requireRole: async () => ({
    accountId: 'acc-1',
    userId: `user-${Math.random()}`, // fresh rate-limit bucket per test
    supabase: {
      from: () => ({
        select: () => ({
          eq: () => ({
            single: () => {
              h.configLookups++
              return Promise.resolve({ data: null, error: { message: 'none' } })
            },
          }),
        }),
      }),
    },
  }),
  toErrorResponse: (err: unknown) => {
    throw err
  },
}))
vi.mock('@/lib/whatsapp/meta-api', () => ({
  sendTemplateMessage: h.sendTemplateMessage,
}))

import { POST } from './route'

function broadcastRequest(count: number) {
  return new Request('http://localhost/api/whatsapp/broadcast', {
    method: 'POST',
    body: JSON.stringify({
      template_name: 'promo',
      template_language: 'en',
      recipients: Array.from({ length: count }, (_, i) => ({
        phone: `+1555000${String(i).padStart(4, '0')}`,
        params: [],
      })),
    }),
  })
}

beforeEach(() => {
  h.configLookups = 0
  h.sendTemplateMessage.mockReset()
})

describe('POST /api/whatsapp/broadcast: recipients per call are capped', () => {
  it('rejects a call carrying more than 50 recipients before sending anything', async () => {
    const res = await POST(broadcastRequest(51))

    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/50/)
    expect(h.configLookups).toBe(0)
    expect(h.sendTemplateMessage).not.toHaveBeenCalled()
  })

  it('accepts exactly 50 recipients and goes on to load the WhatsApp config', async () => {
    await POST(broadcastRequest(50))

    expect(h.configLookups).toBe(1)
  })

  it('applies the cap to the legacy phone_numbers shape too', async () => {
    const res = await POST(
      new Request('http://localhost/api/whatsapp/broadcast', {
        method: 'POST',
        body: JSON.stringify({
          template_name: 'promo',
          phone_numbers: Array.from({ length: 51 }, (_, i) => `+1555000${i}`),
        }),
      }),
    )

    expect(res.status).toBe(400)
    expect(h.configLookups).toBe(0)
  })
})
