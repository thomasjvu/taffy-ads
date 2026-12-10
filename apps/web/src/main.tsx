import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { loadSite } from './site'
import './styles.css'

const root = document.getElementById('root')!

async function start() {
  await loadSite()
  // Wallet setup reads the site settings when it is first imported.
  const [{ App }, { AuthProvider }] = await Promise.all([import('./App'), import('./auth')])
  createRoot(root).render(
    <StrictMode>
      <BrowserRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </BrowserRouter>
    </StrictMode>,
  )
}

start().catch((error) => {
  root.textContent = error instanceof Error ? error.message : 'Could not start'
})
