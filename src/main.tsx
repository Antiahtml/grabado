import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/abril-fatface/latin-400.css'
import '@fontsource/alfa-slab-one/latin-400.css'
import '@fontsource/anton/latin-400.css'
import '@fontsource/gochi-hand/latin-400.css'
import '@fontsource/libre-franklin/latin-400.css'
import '@fontsource/libre-franklin/latin-700.css'
import '@fontsource/rubik-mono-one/latin-400.css'
import '@fontsource/special-elite/latin-400.css'
import './estilos.css'
import { App } from './ui/App.tsx'

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
