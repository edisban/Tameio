import { act, screen, within } from '@testing-library/react'
import { delay, http, HttpResponse } from 'msw'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../test/render'
import { server } from '../../test/server'
import { AssistantChat } from './AssistantChat'

const url = '*/api/v1/businesses/b1/assistant/messages'

const renderChat = () => renderWithProviders(<AssistantChat businessId="b1" businessName="Καφέ Το Στέκι" />)

async function openChat() {
  const rendered = renderChat()
  await rendered.user.click(screen.getByRole('button', { name: /Συνομιλία με τη Lucy/ }))
  return rendered
}

describe('AssistantChat', () => {
  beforeEach(() => sessionStorage.clear())

  it('opens from the round button at the corner, says who she is, and closes again', async () => {
    const { user } = renderChat()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Συνομιλία με τη Lucy, ψηφιακή βοηθό' }))

    const chat = screen.getByRole('dialog', { name: 'Συνομιλία με τη Lucy' })
    expect(within(chat).getByText(/Είμαι η Lucy, η ψηφιακή βοηθός της Tameio/)).toBeInTheDocument()
    expect(within(chat).getByText(/«Καφέ Το Στέκι»/)).toBeInTheDocument()

    await user.click(within(chat).getByRole('button', { name: 'Ελαχιστοποίηση' }))
    expect(await screen.findByRole('button', { name: /Συνομιλία με τη Lucy/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('sends the question and shows the answer with what it looked up and its source', async () => {
    let sent: unknown
    server.use(
      http.post(url, async ({ request }) => {
        sent = await request.json()
        return HttpResponse.json({
          reply: 'Το επιτόκιο είναι 7% τον χρόνο.',
          toolsUsed: ['search_bank_documents'],
          sources: [{ source: 'loans.md', section: 'Επιχειρηματικά δάνεια · Ποσά, διάρκεια και επιτόκιο' }],
        })
      }),
    )
    const { user } = await openChat()

    await user.type(screen.getByLabelText('Η ερώτησή σας'), 'Τι επιτόκιο έχετε;')
    await user.click(screen.getByRole('button', { name: 'Αποστολή' }))

    const chat = within(screen.getByRole('list', { name: 'Συνομιλία' }))
    expect(await chat.findByText('Το επιτόκιο είναι 7% τον χρόνο.')).toBeInTheDocument()
    expect(chat.getByText(/Κοίταξε: όροι τράπεζας/)).toBeInTheDocument()
    expect(chat.getByText(/Πηγή: Επιχειρηματικά δάνεια/)).toBeInTheDocument()
    // Her greeting is shown, never sent: the backend gets the conversation only
    expect(sent).toEqual({ messages: [{ role: 'user', content: 'Τι επιτόκιο έχετε;' }] })
  })

  it('shows that she is writing, then sends the earlier messages with the next question', async () => {
    const bodies: { messages: unknown[] }[] = []
    server.use(
      http.post(url, async ({ request }) => {
        bodies.push((await request.json()) as { messages: unknown[] })
        // Long enough to see her writing
        await delay(150)
        return HttpResponse.json({ reply: `Απάντηση ${bodies.length}`, toolsUsed: [], sources: [] })
      }),
    )
    const { user } = await openChat()

    await user.click(screen.getByText('Πόσα χρήματα έχω στον λογαριασμό;'))
    expect(screen.getByRole('status', { name: 'Η Lucy γράφει' })).toBeInTheDocument()
    expect(await screen.findByText('Απάντηση 1')).toBeInTheDocument()
    await user.type(screen.getByLabelText('Η ερώτησή σας'), 'Και πέρυσι;')
    await user.click(screen.getByRole('button', { name: 'Αποστολή' }))

    expect(await screen.findByText('Απάντηση 2')).toBeInTheDocument()
    expect(bodies[1]?.messages).toEqual([
      { role: 'user', content: 'Πόσα χρήματα έχω στον λογαριασμό;' },
      { role: 'assistant', content: 'Απάντηση 1' },
      { role: 'user', content: 'Και πέρυσι;' },
    ])
  })

  it('shows her answer as plain text, without the marks of Markdown emphasis', async () => {
    server.use(
      http.post(url, () =>
        HttpResponse.json({ reply: 'Δείτε την καρτέλα **Δάνεια**.', toolsUsed: ['cash_flow_by_month'], sources: [] }),
      ),
    )
    const { user } = await openChat()

    await user.click(screen.getByText('Τι επιτόκιο έχουν τα δάνεια;'))

    expect(await screen.findByText('Δείτε την καρτέλα Δάνεια.')).toBeInTheDocument()
    expect(screen.getByText(/Κοίταξε: έσοδα και έξοδα ανά μήνα/)).toBeInTheDocument()
  })

  it('says so when she cannot answer', async () => {
    server.use(http.post(url, () => HttpResponse.json({ code: 'ASSISTANT_UNAVAILABLE' }, { status: 503 })))
    const { user } = await openChat()

    await user.click(screen.getByText('Τι επιτόκιο έχουν τα δάνεια;'))

    expect(await screen.findByText(/δεν μπορεί να απαντήσει αυτή τη στιγμή/)).toBeInTheDocument()
  })

  describe('the greeting', () => {
    beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }))
    afterEach(() => vi.useRealTimers())

    it('appears a moment after the page and, once closed, stays closed for the visit', async () => {
      const { user, unmount } = renderChat()
      expect(screen.queryByText('Γεια σας! Είμαι η Lucy 👋')).not.toBeInTheDocument()

      act(() => vi.advanceTimersByTime(1600))
      expect(screen.getByText('Γεια σας! Είμαι η Lucy 👋')).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Κλείσιμο χαιρετισμού' }))
      unmount()

      renderChat()
      act(() => vi.advanceTimersByTime(1600))
      expect(screen.queryByText('Γεια σας! Είμαι η Lucy 👋')).not.toBeInTheDocument()
    })
  })
})
