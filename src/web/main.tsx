import React from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import '../../design/v2-por-do-sol/tokens.css';
import '../../design/tokens/tooru.css';
import './temas.css';
import './styles.css';
import './cliente.css';
import './instalar'; // escuta o convite de instalação do navegador desde o início

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
if ('serviceWorker' in navigator && import.meta.env.PROD) void navigator.serviceWorker.register('/sw.js');
