import ChatBubbleRoundedIcon from '@mui/icons-material/ChatBubbleRounded'
import CloseRoundedIcon from '@mui/icons-material/CloseRounded'
import RemoveRoundedIcon from '@mui/icons-material/RemoveRounded'
import SendRoundedIcon from '@mui/icons-material/SendRounded'
import { Alert, Box, ButtonBase, Chip, Fade, IconButton, InputBase, Paper, Stack, Typography } from '@mui/material'
import { keyframes } from '@mui/material/styles'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { type AssistantReply, type ChatMessage, useAsk } from './api'
import { ASSISTANT_NAME, LucyAvatar } from './LucyAvatar'

/** At most this many messages go to the backend, which refuses longer conversations. */
const KEPT = 20

const EXAMPLES = ['Πόσα χρήματα έχω στον λογαριασμό;', 'Πόσο ξόδεψα τους τελευταίους 3 μήνες;', 'Τι επιτόκιο έχουν τα δάνεια;']

const TOOL_LABELS: Record<string, string> = {
  account_overview: 'λογαριασμός',
  cash_flow_by_month: 'έσοδα και έξοδα ανά μήνα',
  search_movements: 'κινήσεις',
  expense_book: 'βιβλίο εξόδων',
  documents_overview: 'παραστατικά',
  loan_status: 'δάνεια',
  search_bank_documents: 'όροι τράπεζας',
}

/** The chat shows plain text; a model that still writes **bold** or # headings should not show the marks. */
const plain = (text: string) => text.replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s+/gm, '')

/** Once someone closes the greeting, it stays closed for the rest of the visit. */
const GREETING_CLOSED = 'tameio.assistant.greeting-closed'

const quiet = '@media (prefers-reduced-motion: reduce)'
const bounce = keyframes`0%, 60%, 100% { transform: translateY(0); opacity: .45; } 30% { transform: translateY(-4px); opacity: 1; }`
const ring = keyframes`0% { transform: scale(1); opacity: .55; } 100% { transform: scale(1.6); opacity: 0; }`

type Turn = ChatMessage & { details?: Pick<AssistantReply, 'toolsUsed' | 'sources'> }

const time = new Intl.DateTimeFormat('el-GR', { hour: '2-digit', minute: '2-digit' })

/** Three dots that rise in turn while Lucy writes, as in any messenger. */
function Typing() {
  return (
    <Stack direction="row" spacing={0.5} sx={{ px: 1.5, py: 1.25 }} aria-label={`Η ${ASSISTANT_NAME} γράφει`} role="status">
      {[0, 1, 2].map(i => (
        <Box
          key={i}
          sx={{
            width: 7,
            height: 7,
            borderRadius: '50%',
            bgcolor: 'text.secondary',
            animation: `${bounce} 1.2s ${i * 0.15}s infinite ease-in-out`,
            [quiet]: { animation: 'none', opacity: 0.6 },
          }}
        />
      ))}
    </Stack>
  )
}

function Bubble({ turn }: { turn: Turn }) {
  const mine = turn.role === 'user'
  const details = turn.details
  return (
    <Stack component="li" direction="row" spacing={1} sx={{ justifyContent: mine ? 'flex-end' : 'flex-start', alignItems: 'flex-end' }}>
      {!mine && <LucyAvatar size={28} />}
      <Box
        sx={{
          maxWidth: '80%',
          px: 1.5,
          py: 1,
          borderRadius: 3,
          borderBottomRightRadius: mine ? 4 : undefined,
          borderBottomLeftRadius: mine ? undefined : 4,
          bgcolor: mine ? 'primary.main' : 'background.paper',
          color: mine ? 'primary.contrastText' : 'text.primary',
          boxShadow: mine ? 'none' : '0 1px 2px rgba(16, 24, 40, 0.08)',
          border: mine ? 'none' : 1,
          borderColor: 'divider',
        }}
      >
        <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap' }}>
          {mine ? turn.content : plain(turn.content)}
        </Typography>
        {details && (details.toolsUsed.length > 0 || details.sources.length > 0) && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
            {details.toolsUsed.length > 0 && `Κοίταξε: ${[...new Set(details.toolsUsed)].map(t => TOOL_LABELS[t] ?? t).join(', ')}`}
            {details.sources.length > 0 && ` · Πηγή: ${details.sources.map(s => s.section).join('; ')}`}
          </Typography>
        )}
      </Box>
    </Stack>
  )
}

/**
 * Lucy, the assistant, as banks show theirs: a face in a round button at the bottom right of every business page,
 * a short greeting that says she is a digital assistant, and a chat window that opens over the page. The
 * conversation lives here only; each question sends the last messages, and an answer shows what she looked up and
 * which documents she drew on.
 */
export function AssistantChat({ businessId, businessName }: { businessId: string; businessName: string }) {
  const ask = useAsk(businessId)
  const [open, setOpen] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [question, setQuestion] = useState('')
  const [greeting, setGreeting] = useState(false)
  const [openedAt] = useState(() => new Date())
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)

  // The greeting comes a moment after the page, once, and not again after it is closed
  useEffect(() => {
    if (sessionStorage.getItem(GREETING_CLOSED)) return
    const timer = setTimeout(() => setGreeting(true), 1500)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: 'end' })
  }, [turns, ask.isPending, open])

  function show() {
    setOpen(true)
    closeGreeting()
    setTimeout(() => input.current?.focus(), 50)
  }

  function closeGreeting() {
    setGreeting(false)
    sessionStorage.setItem(GREETING_CLOSED, '1')
  }

  function send(text: string) {
    const content = text.trim()
    if (!content || ask.isPending) return
    const conversation = [...turns, { role: 'user' as const, content }]
    setTurns(conversation)
    setQuestion('')
    ask.mutate(
      conversation.slice(-KEPT).map(({ role, content }) => ({ role, content })),
      {
        onSuccess: answer =>
          setTurns(current => [
            ...current,
            { role: 'assistant', content: answer.reply, details: { toolsUsed: answer.toolsUsed, sources: answer.sources } },
          ]),
      },
    )
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    send(question)
  }

  return (
    <>
      {/* The window */}
      <Fade in={open} unmountOnExit>
        <Paper
          role="dialog"
          aria-label={`Συνομιλία με τη ${ASSISTANT_NAME}`}
          elevation={12}
          sx={{
            position: 'fixed',
            zIndex: theme => theme.zIndex.modal,
            right: { xs: 0, sm: 24 },
            bottom: { xs: 0, sm: 100 },
            width: { xs: '100%', sm: 390 },
            height: { xs: '100%', sm: 'min(620px, calc(100vh - 130px))' },
            borderRadius: { xs: 0, sm: 4 },
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            bgcolor: 'background.default',
          }}
        >
          <Stack
            direction="row"
            spacing={1.5}
            sx={{ alignItems: 'center', px: 2, py: 1.5, bgcolor: 'secondary.main', color: 'secondary.contrastText' }}
          >
            <Box sx={{ position: 'relative' }}>
              <LucyAvatar size={42} />
              <Box sx={{ position: 'absolute', right: 0, bottom: 1, width: 11, height: 11, borderRadius: '50%', bgcolor: '#3ccf7a', border: '2px solid', borderColor: 'secondary.main' }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography sx={{ fontWeight: 700, lineHeight: 1.2 }}>{ASSISTANT_NAME}</Typography>
              <Typography variant="caption" sx={{ opacity: 0.8 }}>
                Ψηφιακή βοηθός · απαντά αμέσως
              </Typography>
            </Box>
            <IconButton size="small" onClick={() => setOpen(false)} aria-label="Ελαχιστοποίηση" sx={{ color: 'inherit' }}>
              <RemoveRoundedIcon />
            </IconButton>
            <IconButton
              size="small"
              onClick={() => {
                setOpen(false)
                setTurns([])
              }}
              aria-label="Τέλος συνομιλίας"
              sx={{ color: 'inherit' }}
            >
              <CloseRoundedIcon />
            </IconButton>
          </Stack>

          <Box sx={{ flex: 1, overflowY: 'auto', px: 2, py: 2 }}>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ textAlign: 'center', mb: 1.5 }}>
              Σήμερα, {time.format(openedAt)} · {businessName}
            </Typography>
            <Stack spacing={1.25} component="ol" aria-label="Συνομιλία" sx={{ listStyle: 'none', p: 0, m: 0 }}>
              <Bubble
                turn={{
                  role: 'assistant',
                  content: `Γεια σας! Είμαι η ${ASSISTANT_NAME}, η ψηφιακή βοηθός της Tameio. Απαντώ για τον λογαριασμό, τα έξοδα και τα δάνεια της επιχείρησης «${businessName}», και για τους όρους της τράπεζας.`,
                }}
              />
              {turns.map((turn, i) => (
                <Bubble key={i} turn={turn} />
              ))}
              {ask.isPending && (
                <Stack component="li" direction="row" spacing={1} sx={{ alignItems: 'flex-end' }}>
                  <LucyAvatar size={28} />
                  <Box sx={{ bgcolor: 'background.paper', border: 1, borderColor: 'divider', borderRadius: 3, borderBottomLeftRadius: 4 }}>
                    <Typing />
                  </Box>
                </Stack>
              )}
            </Stack>
            {turns.length === 0 && (
              <Stack spacing={1} sx={{ mt: 2, alignItems: 'flex-end' }} aria-label="Προτεινόμενες ερωτήσεις">
                {EXAMPLES.map(example => (
                  <Chip key={example} label={example} color="primary" variant="outlined" onClick={() => send(example)} sx={{ bgcolor: 'background.paper' }} />
                ))}
              </Stack>
            )}
            {ask.isError && (
              <Alert severity="warning" sx={{ mt: 2 }}>
                Η {ASSISTANT_NAME} δεν μπορεί να απαντήσει αυτή τη στιγμή. Δοκιμάστε ξανά σε λίγο.
              </Alert>
            )}
            <div ref={end} />
          </Box>

          <Box component="form" onSubmit={submit} sx={{ borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper', px: 1.5, pt: 1, pb: 1 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <InputBase
                inputRef={input}
                value={question}
                onChange={e => setQuestion(e.target.value)}
                placeholder="Γράψτε την ερώτησή σας…"
                fullWidth
                inputProps={{ maxLength: 2000, 'aria-label': 'Η ερώτησή σας' }}
                sx={{ px: 1.5, py: 1, borderRadius: 999, bgcolor: 'background.default' }}
              />
              <IconButton type="submit" color="primary" aria-label="Αποστολή" disabled={!question.trim() || ask.isPending} sx={{ bgcolor: 'primary.light' }}>
                <SendRoundedIcon fontSize="small" />
              </IconButton>
            </Stack>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.75, px: 0.5, lineHeight: 1.35 }}>
              Απαντά τεχνητή νοημοσύνη και μπορεί να κάνει λάθη. Μόνο διαβάζει: δεν κινεί χρήματα ούτε εγκρίνει δάνεια.
            </Typography>
          </Box>
        </Paper>
      </Fade>

      {/* The greeting, above the button */}
      <Fade in={greeting && !open} unmountOnExit>
        <Paper
          elevation={6}
          role="status"
          sx={{ position: 'fixed', zIndex: theme => theme.zIndex.speedDial, right: 24, bottom: 100, maxWidth: 280, p: 1.75, pr: 4.5, borderRadius: 3, borderBottomRightRadius: 4 }}
        >
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            Γεια σας! Είμαι η {ASSISTANT_NAME} 👋
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Η ψηφιακή βοηθός σας. Ρωτήστε με για υπόλοιπο, έξοδα ή δάνεια.
          </Typography>
          <IconButton size="small" onClick={closeGreeting} aria-label="Κλείσιμο χαιρετισμού" sx={{ position: 'absolute', top: 4, right: 4 }}>
            <CloseRoundedIcon fontSize="small" />
          </IconButton>
        </Paper>
      </Fade>

      {/* The button: her face, a green "online" dot, and "Chat" written beside it on wider screens */}
      <ButtonBase
        onClick={() => (open ? setOpen(false) : show())}
        aria-label={open ? `Κλείσιμο συνομιλίας με τη ${ASSISTANT_NAME}` : `Συνομιλία με τη ${ASSISTANT_NAME}, ψηφιακή βοηθό`}
        aria-expanded={open}
        sx={{
          position: 'fixed',
          zIndex: theme => theme.zIndex.speedDial,
          right: 24,
          bottom: 24,
          display: { xs: open ? 'none' : 'flex', sm: 'flex' },
          alignItems: 'center',
          gap: 1.25,
          pl: 0.75,
          pr: { xs: 0.75, sm: 2.25 },
          py: 0.75,
          borderRadius: 999,
          bgcolor: 'primary.main',
          color: 'primary.contrastText',
          boxShadow: '0 10px 24px rgba(36, 83, 166, 0.35)',
          transition: 'transform 160ms ease, box-shadow 160ms ease',
          '&:hover': { transform: 'translateY(-2px)', boxShadow: '0 14px 28px rgba(36, 83, 166, 0.42)' },
          '&:focus-visible': { outline: '3px solid', outlineColor: 'primary.light', outlineOffset: 3 },
          [quiet]: { transition: 'none', '&:hover': { transform: 'none' } },
        }}
      >
        <Box sx={{ position: 'relative' }}>
          {!open && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: '2px solid',
                borderColor: 'primary.contrastText',
                animation: `${ring} 2.4s ease-out 3`,
                [quiet]: { animation: 'none', display: 'none' },
              }}
            />
          )}
          {open ? (
            <Box sx={{ width: 48, height: 48, display: 'grid', placeItems: 'center' }}>
              <CloseRoundedIcon />
            </Box>
          ) : (
            <LucyAvatar size={48} />
          )}
          <Box sx={{ position: 'absolute', right: 1, bottom: 2, width: 12, height: 12, borderRadius: '50%', bgcolor: '#3ccf7a', border: '2px solid', borderColor: 'primary.main' }} />
        </Box>
        <Box sx={{ display: { xs: 'none', sm: 'block' }, textAlign: 'left' }}>
          <Typography sx={{ fontWeight: 700, lineHeight: 1.1, display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <ChatBubbleRoundedIcon sx={{ fontSize: 16 }} /> Chat
          </Typography>
          <Typography variant="caption" sx={{ opacity: 0.85 }}>
            με τη {ASSISTANT_NAME}
          </Typography>
        </Box>
      </ButtonBase>
    </>
  )
}
