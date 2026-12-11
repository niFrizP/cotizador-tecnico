import React from 'react'
import ReactDOM from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import OAuthConsentView from './components/views/OAuthConsentView.jsx'

// /oauth/consent: autorizar a Claude, ChatGPT u otro cliente MCP.
const isOAuthConsent = window.location.pathname.replace(/\/+$/, '') === '/oauth/consent'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {isOAuthConsent ? <OAuthConsentView /> : <App />}
  </React.StrictMode>,
)
