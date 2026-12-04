import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/cinzel/600.css'   // the wordmark only
import '@fontsource-variable/archivo/wdth.css'
import '@fontsource-variable/jetbrains-mono'   // every figure: tabular, as in the app
import './landing.css'
import { Landing } from './Landing'
import { initBotId } from 'botid/client/core'

// Vercel BotID: an invisible check that a real browser is sending the founding sign-up (no puzzle for people)
initBotId({ protect: [{ path: '/api/early-signup', method: 'POST' }] })

createRoot(document.getElementById('root')!).render(<StrictMode><Landing /></StrictMode>)
