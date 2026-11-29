import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { useNotices } from '../app/notices'
import { server } from './server'

// A page's first render pays for loading MUI; under coverage on a busy machine that can pass the default 1s
configure({ asyncUtilTimeout: 3000 })

// Any request a test did not declare fails the test, instead of silently going nowhere
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }))
afterEach(() => {
  server.resetHandlers()
  useNotices.getState().dismiss()
  cleanup()
})
afterAll(() => server.close())
